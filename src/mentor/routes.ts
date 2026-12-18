import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { mentorReady, type AppConfig } from "../config.js";
import { cleanMentorName } from "../domain/privacy.js";
import type { TicketStore } from "../domain/store.js";
import { isTicketCode } from "../domain/ticketCode.js";
import type { Clock, Ticket } from "../domain/types.js";
import {
  COOKIE_NAME,
  LoginLimiter,
  clearCookie,
  issueToken,
  passcodeMatches,
  readCookie,
  sessionCookie,
  tokenValid,
} from "./auth.js";

const here = dirname(fileURLToPath(import.meta.url));
// Works from src/ (tsx) and dist/ (compiled): public/ sits next to both at the project root.
const PUBLIC_DIR = join(here, "..", "..", "public");

function page(body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>MentorLine · Mentor queue</title><link rel="stylesheet" href="/mentor/assets/mentor.css"></head><body>${body}
<script src="/mentor/assets/mentor.js" defer></script></body></html>`;
}

const LOGIN_PAGE = page(`<form class="login" id="login-form">
<h1>MentorLine mentors</h1>
<label for="passcode">Mentor passcode</label>
<input id="passcode" type="password" autocomplete="current-password" required>
<button class="primary" type="submit">Sign in</button>
<p class="error" id="login-error" role="alert"></p>
</form>`);

const QUEUE_PAGE = page(`<header><h1>MentorLine · Help queue</h1><span id="status" class="status">connecting…</span>
<span class="spacer"></span>
<input id="mentor-name" placeholder="Your name" maxlength="40" aria-label="Your name">
<button id="logout">Sign out</button></header>
<main>
<div class="summary" id="summary" aria-live="polite"><span><b id="n-waiting">0</b> waiting</span><span class="hi"><b id="n-high">0</b> high urgency</span><span><b id="n-claimed">0</b> claimed</span><span>longest wait <b id="oldest">–</b></span></div>
<p class="note" id="sim-note" hidden>Development mode: tickets marked SIMULATED come from the local transcript simulator, not from phone calls. Production never shows them.</p>
<table><thead><tr><th>Code</th><th>Table</th><th>Issue</th><th>Urgency</th><th>Source</th><th>Age</th><th>Status</th><th></th></tr></thead>
<tbody id="tickets"></tbody></table>
<p class="empty" id="empty">No open help requests. Requests from phone calls appear here as soon as the caller confirms.</p>
</main>`);

export function publicTicket(t: Ticket) {
  return {
    code: t.code,
    tableNo: t.tableNo,
    issue: t.issue,
    urgency: t.urgency,
    status: t.status,
    source: t.source,
    mentor: t.mentor,
    createdAt: t.createdAt,
    claimedAt: t.claimedAt,
    resolvedAt: t.resolvedAt,
  };
}

export function registerMentorRoutes(app: FastifyInstance, deps: { config: AppConfig; store: TicketStore; clock: Clock }): void {
  const { config, store, clock } = deps;
  const limiter = new LoginLimiter();
  // A second, global cap so rotating client addresses cannot be used to keep guessing.
  const globalLimiter = new LoginLimiter(30, 60_000);
  /** Production never shows simulator tickets; development shows them only with SHOW_SIMULATED_TICKETS=true. */
  const visible = (t: Ticket) => t.source === "phone" || config.showSimulatedTickets;
  const secureCookie = Boolean(config.publicBaseUrl?.startsWith("https://"));
  const css = readFileSync(join(PUBLIC_DIR, "mentor.css"), "utf8");
  const js = readFileSync(join(PUBLIC_DIR, "mentor.js"), "utf8");

  const unavailable = (reply: FastifyReply) => reply.code(503).type("text/plain").send("Mentor view is not configured. See .env.example.");
  const authed = (req: FastifyRequest) => tokenValid(readCookie(req.headers.cookie, COOKIE_NAME), config.sessionSecret!, clock());
  /** State-changing requests must carry a custom header, which a cross-site form cannot send. */
  const csrfOk = (req: FastifyRequest) => req.headers["x-mentorline-csrf"] === "1";

  app.get("/mentor/assets/mentor.css", async (_req, reply) => reply.type("text/css; charset=utf-8").send(css));
  app.get("/mentor/assets/mentor.js", async (_req, reply) => reply.type("text/javascript; charset=utf-8").send(js));

  app.get("/mentor", async (req, reply) => {
    if (!mentorReady(config)) return unavailable(reply);
    return reply.type("text/html; charset=utf-8").send(authed(req) ? QUEUE_PAGE : LOGIN_PAGE);
  });

  app.post("/mentor/login", async (req, reply) => {
    if (!mentorReady(config)) return unavailable(reply);
    if (!csrfOk(req)) return reply.code(403).send({ error: "missing header" });
    const now = clock().getTime();
    if (!globalLimiter.allow("all", now) || !limiter.allow(req.ip, now)) return reply.code(429).send({ error: "too many attempts" });
    const passcode = (req.body as { passcode?: unknown } | undefined)?.passcode;
    if (!passcodeMatches(passcode, config.mentorPasscode!)) return reply.code(401).send({ error: "wrong passcode" });
    reply.header("set-cookie", sessionCookie(issueToken(config.sessionSecret!, clock()), secureCookie));
    return { ok: true };
  });

  app.post("/mentor/logout", async (req, reply) => {
    if (!csrfOk(req)) return reply.code(403).send({ error: "missing header" });
    reply.header("set-cookie", clearCookie(secureCookie));
    return { ok: true };
  });

  // Everything under /mentor/api needs a valid session.
  app.addHook("onRequest", async (req, reply) => {
    if (!req.url.startsWith("/mentor/api/")) return;
    if (!mentorReady(config)) return unavailable(reply);
    if (!authed(req)) return reply.code(401).send({ error: "sign in first" });
    reply.header("cache-control", "no-store");
  });

  app.get("/mentor/api/tickets", async () => ({
    tickets: store.list(config.showSimulatedTickets ? {} : { source: "phone" }).map(publicTicket),
  }));

  app.get("/mentor/api/stream", (req, reply) => {
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
      "x-content-type-options": "nosniff",
      // Stops reverse proxies from buffering the event stream.
      "x-accel-buffering": "no",
    });
    res.write(": connected\n\n");
    const onChange = (t: Ticket) => visible(t) && res.write(`event: ticket\ndata: ${JSON.stringify(publicTicket(t))}\n\n`);
    store.on("change", onChange);
    const heartbeat = setInterval(() => res.write(": ping\n\n"), 25000);
    req.raw.on("close", () => {
      clearInterval(heartbeat);
      store.off("change", onChange);
    });
  });

  for (const action of ["claim", "resolve"] as const) {
    app.post<{ Params: { code: string } }>(`/mentor/api/tickets/:code/${action}`, async (req, reply) => {
      if (!csrfOk(req)) return reply.code(403).send({ error: "missing header" });
      const code = req.params.code.toUpperCase();
      if (!isTicketCode(code)) return reply.code(400).send({ error: "bad ticket code" });
      const mentor = cleanMentorName((req.body as { mentor?: unknown } | undefined)?.mentor);
      if (!mentor) return reply.code(400).send({ error: "type your name first" });
      const existing = store.get(code);
      if (!existing || !visible(existing)) return reply.code(404).send({ error: "no such ticket" });
      const res = action === "claim" ? store.claim(code, mentor) : store.resolve(code, mentor);
      if (res.ok) return { ticket: publicTicket(res.ticket) };
      if (res.reason === "not_found") return reply.code(404).send({ error: "no such ticket" });
      const status = res.ticket?.status ?? "changed";
      return reply.code(409).send({
        error: action === "claim" ? `Already ${status}${res.ticket?.mentor ? ` by ${res.ticket.mentor}` : ""}.` : `Ticket is ${status}.`,
        ticket: res.ticket ? publicTicket(res.ticket) : undefined,
      });
    });
  }
}
