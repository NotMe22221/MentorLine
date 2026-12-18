import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { systemClock } from "../src/domain/types.js";
import { LocalNlu } from "../src/nlu/localNlu.js";
import { TEST_PASSCODE, memoryStore, testConfig } from "./helpers.js";

const closers: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

async function makeApp(overrides = {}) {
  const store = memoryStore();
  const { app } = await buildApp({ config: testConfig(overrides), store, nlu: new LocalNlu(), clock: systemClock, logger: false });
  closers.push(() => app.close());
  return { app, store };
}

const H = { "x-mentorline-csrf": "1", "content-type": "application/json" };

async function login(app: Awaited<ReturnType<typeof makeApp>>["app"]) {
  const res = await app.inject({ method: "POST", url: "/mentor/login", headers: H, payload: { passcode: TEST_PASSCODE } });
  expect(res.statusCode).toBe(200);
  const cookie = String(res.headers["set-cookie"]);
  expect(cookie).toMatch(/HttpOnly/);
  expect(cookie).toMatch(/SameSite=Strict/);
  expect(cookie).toMatch(/Secure/);
  return cookie.split(";")[0]!;
}

describe("mentor view", () => {
  it("shows a login page and protects the API", async () => {
    const { app } = await makeApp();
    const page = await app.inject({ url: "/mentor" });
    expect(page.body).toContain("Mentor passcode");
    expect(page.headers["content-security-policy"]).toContain("script-src 'self'");
    expect(page.headers["x-frame-options"]).toBe("DENY");
    expect((await app.inject({ url: "/mentor/api/tickets" })).statusCode).toBe(401);
    expect((await app.inject({ url: "/mentor/api/tickets", headers: { cookie: "ml_mentor=9999999999.forged" } })).statusCode).toBe(401);
  });

  it("rejects a wrong passcode, a missing CSRF header, and rate-limits guessing", async () => {
    const { app } = await makeApp();
    expect((await app.inject({ method: "POST", url: "/mentor/login", headers: { "content-type": "application/json" }, payload: { passcode: TEST_PASSCODE } })).statusCode).toBe(403);
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await app.inject({ method: "POST", url: "/mentor/login", headers: H, payload: { passcode: "wrong-guess-0000" } })).statusCode);
    expect(codes.slice(0, 4)).toEqual([401, 401, 401, 401]);
    expect(codes.at(-1)).toBe(429);
  });

  it("lists tickets with their source and lets a mentor claim then resolve", async () => {
    const { app, store } = await makeApp();
    const real = store.createFromCall({ callKey: "a", tableNo: 4, issue: "Webhook 403", urgency: "high", source: "phone" }).ticket;
    const sim = store.createFromCall({ callKey: "b", tableNo: 7, issue: "Simulator test", urgency: "low", source: "simulated" }).ticket;
    const cookie = await login(app);

    const list = await app.inject({ url: "/mentor/api/tickets", headers: { cookie } });
    expect(list.headers["cache-control"]).toBe("no-store");
    const tickets = list.json().tickets;
    // Simulator tickets are hidden unless explicitly enabled for development.
    expect(tickets.map((t: any) => t.source)).toEqual(["phone"]);
    expect(Object.keys(tickets[0])).not.toContain("callKey");
    const hiddenClaim = await app.inject({ method: "POST", url: `/mentor/api/tickets/${sim.code}/claim`, headers: { ...H, cookie }, payload: { mentor: "Ada" } });
    expect(hiddenClaim.statusCode).toBe(404);

    const noCsrf = await app.inject({ method: "POST", url: `/mentor/api/tickets/${real.code}/claim`, headers: { cookie, "content-type": "application/json" }, payload: { mentor: "Ada" } });
    expect(noCsrf.statusCode).toBe(403);
    const noName = await app.inject({ method: "POST", url: `/mentor/api/tickets/${real.code}/claim`, headers: { ...H, cookie }, payload: {} });
    expect(noName.statusCode).toBe(400);
    const claim = await app.inject({ method: "POST", url: `/mentor/api/tickets/${real.code}/claim`, headers: { ...H, cookie }, payload: { mentor: "Ada" } });
    expect(claim.json().ticket).toMatchObject({ status: "claimed", mentor: "Ada" });
    const again = await app.inject({ method: "POST", url: `/mentor/api/tickets/${real.code}/claim`, headers: { ...H, cookie }, payload: { mentor: "Grace" } });
    expect(again.statusCode).toBe(409);
    expect(again.json().error).toMatch(/Ada/);
    const resolve = await app.inject({ method: "POST", url: `/mentor/api/tickets/${real.code}/resolve`, headers: { ...H, cookie }, payload: { mentor: "Ada" } });
    expect(resolve.json().ticket.status).toBe("resolved");
    const bad = await app.inject({ method: "POST", url: `/mentor/api/tickets/not-a-code/claim`, headers: { ...H, cookie }, payload: { mentor: "Ada" } });
    expect(bad.statusCode).toBe(400);
  });

  it("starts with an empty queue on a fresh database", async () => {
    const { app } = await makeApp();
    const cookie = await login(app);
    expect((await app.inject({ url: "/mentor/api/tickets", headers: { cookie } })).json().tickets).toEqual([]);
  });

  it("shows simulator tickets only when enabled for development", async () => {
    const { app, store } = await makeApp({ showSimulatedTickets: true });
    store.createFromCall({ callKey: "b", tableNo: 7, issue: "Simulator test", urgency: "low", source: "simulated" });
    const cookie = await login(app);
    const tickets = (await app.inject({ url: "/mentor/api/tickets", headers: { cookie } })).json().tickets;
    expect(tickets.map((t: any) => t.source)).toEqual(["simulated"]);
  });

  it("serves the queue page with labels for simulated tickets once signed in", async () => {
    const { app } = await makeApp();
    const cookie = await login(app);
    const page = await app.inject({ url: "/mentor", headers: { cookie } });
    expect(page.body).toContain("Help queue");
    expect(page.body).toContain("SIMULATED");
    expect(page.body).not.toMatch(/<script>(?!<)/); // no inline script
    expect((await app.inject({ url: "/mentor/assets/mentor.js" })).body).toContain("textContent");
  });

  it("answers 503 when the passcode or secret is not configured", async () => {
    const { app } = await makeApp({ mentorPasscode: null });
    expect((await app.inject({ url: "/mentor" })).statusCode).toBe(503);
    expect((await app.inject({ url: "/mentor/api/tickets" })).statusCode).toBe(503);
  });
});
