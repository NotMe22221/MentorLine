import twilio from "twilio";
import WebSocket from "ws";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { systemClock } from "../src/domain/types.js";
import { LocalNlu } from "../src/nlu/localNlu.js";
import { GREETING } from "../src/call/speech.js";
import { TEST_AUTH_TOKEN, TEST_BASE, memoryStore, testConfig } from "./helpers.js";

// These tests play the part of Twilio locally, with signatures made from a FAKE
// auth token. They prove our code follows the documented protocol; they do not
// prove a real Twilio account accepts it (see docs/REAL_CALL_TEST_CHECKLIST.md).

const sign = (url: string, params: Record<string, string> = {}) => twilio.getExpectedTwilioSignature(TEST_AUTH_TOKEN, url, params);
const form = (p: Record<string, string>) => new URLSearchParams(p).toString();
const closers: Array<() => Promise<unknown>> = [];
afterEach(async () => {
  while (closers.length) await closers.pop()!();
});

async function makeApp(overrides = {}) {
  const store = memoryStore();
  const { app, registry } = await buildApp({ config: testConfig(overrides), store, nlu: new LocalNlu(), clock: systemClock, logger: false, endDelayMs: () => 20 });
  closers.push(() => app.close());
  return { app, store, registry };
}

describe("POST /twilio/voice", () => {
  const params = { CallSid: "CA_fake_0001", AccountSid: "AC_fake", From: "+15550100001", To: "+15550100002" };

  it("rejects requests without a valid signature", async () => {
    const { app } = await makeApp();
    const none = await app.inject({ method: "POST", url: "/twilio/voice", payload: form(params), headers: { "content-type": "application/x-www-form-urlencoded" } });
    expect(none.statusCode).toBe(403);
    const forged = await app.inject({
      method: "POST", url: "/twilio/voice", payload: form(params),
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": sign(`${TEST_BASE}/twilio/voice`, { ...params, From: "+15550109999" }) },
    });
    expect(forged.statusCode).toBe(403);
  });

  it("returns ConversationRelay TwiML for a signed request", async () => {
    const { app } = await makeApp();
    const res = await app.inject({
      method: "POST", url: "/twilio/voice", payload: form(params),
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": sign(`${TEST_BASE}/twilio/voice`, params) },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toMatch(/xml/);
    expect(res.body).toContain('<Connect action="https://mentorline.test/twilio/connect-action">');
    expect(res.body).toContain('<ConversationRelay url="wss://mentorline.test/twilio/relay"');
    expect(res.body).toContain('interruptible="any"');
    expect(res.body).toContain('dtmfDetection="true"');
    expect(res.body).toContain("an automated AI assistant");
    expect(res.body).not.toContain("+1555");
  });

  it("answers 503 (and never skips validation) when Twilio is not configured", async () => {
    const { app } = await makeApp({ twilioAuthToken: null });
    const res = await app.inject({ method: "POST", url: "/twilio/voice", payload: form(params), headers: { "content-type": "application/x-www-form-urlencoded" } });
    expect(res.statusCode).toBe(503);
  });
});

describe("POST /twilio/connect-action", () => {
  it("records a session end once and ignores duplicate callbacks", async () => {
    const { app, store } = await makeApp();
    const p = { CallSid: "CA_fake_0002", SessionId: "VX_fake", SessionStatus: "ended", SessionDuration: "25", CallStatus: "in-progress" };
    const send = () => app.inject({
      method: "POST", url: "/twilio/connect-action", payload: form(p),
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": sign(`${TEST_BASE}/twilio/connect-action`, p) },
    });
    expect((await send()).body).toContain("<Hangup/>");
    expect((await send()).statusCode).toBe(200);
    expect(store.countCallEnds()).toBe(1);
  });

  it("apologises with <Say> when the session failed", async () => {
    const { app } = await makeApp();
    const p = { CallSid: "CA_fake_0003", SessionId: "VX_fake3", SessionStatus: "failed", ErrorCode: "39001" };
    const res = await app.inject({
      method: "POST", url: "/twilio/connect-action", payload: form(p),
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": sign(`${TEST_BASE}/twilio/connect-action`, p) },
    });
    expect(res.body).toContain("<Say>");
  });
});

// --- WebSocket ---------------------------------------------------------------------

async function listen(overrides = {}) {
  const ctx = await makeApp(overrides);
  await ctx.app.listen({ port: 0, host: "127.0.0.1" });
  const port = (ctx.app.server.address() as AddressInfo).port;
  return { ...ctx, url: `ws://127.0.0.1:${port}/twilio/relay` };
}

class FakeTwilio {
  readonly received: any[] = [];
  private waiters: Array<() => void> = [];
  constructor(readonly ws: WebSocket) {
    ws.on("message", (d) => {
      this.received.push(JSON.parse(d.toString()));
      this.waiters.splice(0).forEach((w) => w());
    });
  }
  static connect(url: string, signature?: string): Promise<FakeTwilio> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { headers: signature ? { "x-twilio-signature": signature } : {} });
      ws.once("open", () => resolve(new FakeTwilio(ws)));
      ws.once("unexpected-response", (_req, res) => reject(new Error(`HTTP ${res.statusCode}`)));
      ws.once("error", reject);
    });
  }
  send(msg: object) {
    this.ws.send(JSON.stringify(msg));
  }
  async next(type: string, timeoutMs = 3000): Promise<any> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const i = this.received.findIndex((m) => m.type === type);
      if (i >= 0) return this.received.splice(i, 1)[0];
      if (Date.now() > deadline) throw new Error(`no ${type} message`);
      await new Promise<void>((r) => { this.waiters.push(r); setTimeout(r, 50); });
    }
  }
  async say(voicePrompt: string) {
    this.send({ type: "prompt", voicePrompt, lang: "en-US", last: true });
    return (await this.next("text")).token as string;
  }
}

const setup = (callSid: string) => ({
  type: "setup", sessionId: "VX_fake", accountSid: "AC_fake", callSid,
  from: "+15550100001", to: "+15550100002", direction: "inbound", callType: "PSTN", customParameters: {},
});

describe("ConversationRelay WebSocket", () => {
  it("refuses an unsigned or wrongly signed handshake before upgrading", async () => {
    const { url } = await listen();
    await expect(FakeTwilio.connect(url)).rejects.toThrow(/403/);
    await expect(FakeTwilio.connect(url, sign("wss://attacker.test/twilio/relay"))).rejects.toThrow(/403/);
  });

  it("accepts the signature computed on the wss:// or the https:// URL", async () => {
    const { url } = await listen();
    for (const signedUrl of [`wss://mentorline.test/twilio/relay`, `${TEST_BASE}/twilio/relay`]) {
      const t = await FakeTwilio.connect(url, sign(signedUrl));
      t.ws.close();
    }
  });

  it("runs a full call: correction, read-back, confirmation, one REAL ticket, end", async () => {
    const { url, store } = await listen();
    const t = await FakeTwilio.connect(url, sign("wss://mentorline.test/twilio/relay"));
    t.send(setup("CA_fake_call_1"));
    let said = await t.say("We're at table twelve, our webhook keeps returning 403, our demo is in 20 minutes");
    expect(said).toMatch(/table 12/i);
    t.send({ type: "interrupt", utteranceUntilInterrupt: "Here's what I", durationUntilInterruptMs: 900 });
    said = await t.say("No wait, not twelve, it's table twenty one");
    expect(said).toMatch(/updated.*table 21/i);
    expect(store.list()).toHaveLength(0);
    said = await t.say("yes that's right");
    expect(said).toMatch(/ticket code is/);
    const [ticket] = store.list();
    expect(ticket).toMatchObject({ tableNo: 21, urgency: "high", source: "phone", status: "open" });
    said = await t.say("that's all, thanks");
    expect(said).toMatch(/Goodbye/);
    const end = await t.next("end");
    expect(JSON.parse(end.handoffData)).toEqual({ reason: "goodbye", ticketCode: ticket!.code });
    t.ws.close();
  });

  it("never sends the greeting itself (Twilio speaks welcomeGreeting) and ignores partial prompts", async () => {
    const { url } = await listen();
    const t = await FakeTwilio.connect(url, sign("wss://mentorline.test/twilio/relay"));
    t.send(setup("CA_fake_call_2"));
    t.send({ type: "prompt", voicePrompt: "table", last: false });
    t.send({ type: "dtmf", digit: "4" });
    t.send({ type: "dtmf", digit: "#" });
    const said = (await t.next("text")).token;
    expect(said).not.toContain(GREETING);
    expect(said).toMatch(/What do you need help with/);
    t.ws.close();
  });

  it("drops an unconfirmed request when the line drops, and ignores junk frames", async () => {
    const { url, store, registry } = await listen();
    const t = await FakeTwilio.connect(url, sign("wss://mentorline.test/twilio/relay"));
    t.send(setup("CA_fake_call_3"));
    t.ws.send("not json");
    t.send({ type: "mystery" });
    await t.say("table 3, our React build is broken, no rush");
    t.ws.close();
    await new Promise((r) => setTimeout(r, 100));
    expect(store.list()).toHaveLength(0);
    expect(registry.size).toBe(0);
  });

  it("keeps state across a duplicate setup for the same call", async () => {
    const { url, store } = await listen();
    const a = await FakeTwilio.connect(url, sign("wss://mentorline.test/twilio/relay"));
    a.send(setup("CA_fake_call_4"));
    await a.say("table 9, our OAuth callback fails, urgent");
    const b = await FakeTwilio.connect(url, sign("wss://mentorline.test/twilio/relay"));
    b.send(setup("CA_fake_call_4"));
    const said = await b.say("yes");
    expect(said).toMatch(/ticket code/);
    expect(store.list()).toHaveLength(1);
    b.ws.close();
  });

  it("ends the call at the time limit", async () => {
    const { url, store } = await listen({ callMaxSeconds: 1, callWarnSeconds: 0 });
    const t = await FakeTwilio.connect(url, sign("wss://mentorline.test/twilio/relay"));
    t.send(setup("CA_fake_call_5"));
    const said = (await t.next("text", 3000)).token;
    expect(said).toMatch(/time limit/);
    expect(JSON.parse((await t.next("end")).handoffData).reason).toBe("time_limit");
    expect(store.list()).toHaveLength(0);
    t.ws.close();
  });
});
