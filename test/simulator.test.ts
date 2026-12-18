import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SimulatedCall, runScript } from "../src/sim/harness.js";
import { memoryStore } from "./helpers.js";
import type { Nlu } from "../src/nlu/types.js";

const DIR = "sim/transcripts";

describe("transcript scripts (sim/transcripts)", () => {
  for (const file of readdirSync(DIR).filter((f) => f.endsWith(".txt")).sort()) {
    it(file, async () => {
      const store = memoryStore();
      const call = await runScript(readFileSync(join(DIR, file), "utf8"), { store });
      // Every simulated ticket is labelled as simulated.
      for (const t of store.list({ includeClosed: true })) expect(t.source).toBe("simulated");
      expect(call.format()).toContain("[SIMULATED CALL");
    });
  }
});

describe("call rules", () => {
  it("opens with an AI disclosure", () => {
    const call = new SimulatedCall({ store: memoryStore() });
    expect(call.session.greeting()).toMatch(/AI assistant/);
  });

  it("never creates a ticket before the read-back is confirmed", async () => {
    const store = memoryStore();
    const call = new SimulatedCall({ store });
    await call.caller("table 5");
    await call.caller("our API key isn't loading from env");
    expect(store.list()).toHaveLength(0);
    await call.caller("high");
    expect(call.session.phase).toBe("confirming");
    expect(store.list()).toHaveLength(0);
    await call.caller("no");
    expect(store.list()).toHaveLength(0);
    await call.caller("yes");
    expect(store.list()).toHaveLength(1);
  });

  it("creates exactly one ticket per call, even if the caller confirms twice", async () => {
    const store = memoryStore();
    const call = new SimulatedCall({ store, callKey: "sim-dup" });
    await call.caller("table 8, our websocket closes immediately, urgent");
    await call.caller("yes");
    await call.caller("yes");
    expect(store.list({ includeClosed: true })).toHaveLength(1);
    // A second session for the same call key (duplicate setup / reconnect) gets the same ticket back.
    const again = new SimulatedCall({ store, callKey: "sim-dup" });
    await again.caller("table 8, our websocket closes immediately, urgent");
    await again.caller("yes");
    expect(store.list({ includeClosed: true })).toHaveLength(1);
    expect(again.lastReply?.say).toContain(store.list()[0]!.code.slice(1).split("").join(" "));
  });

  it("asks before duplicating an open request for the same table", async () => {
    const store = memoryStore();
    const first = new SimulatedCall({ store });
    await first.caller("table 11, our login page crashes, urgent");
    await first.caller("yes");
    const second = new SimulatedCall({ store });
    await second.caller("table eleven, the login page is still crashing, urgent");
    const r = await second.caller("yes");
    expect(r.say).toMatch(/already has an open request/);
    const keep = await second.caller("keep that one");
    expect(keep.end).toBe(true);
    expect(store.list()).toHaveLength(1);

    const third = new SimulatedCall({ store });
    await third.caller("table 11, we also need help with our database schema, low priority");
    await third.caller("yes");
    await third.caller("create a new one, it's a different problem");
    expect(store.list()).toHaveLength(2);
  });

  it("rejects table numbers outside the venue range", async () => {
    const call = new SimulatedCall({ store: memoryStore(), maxTableNumber: 50 });
    const r = await call.caller("table 999");
    expect(r.say).toMatch(/go from 1 to 50/);
    expect(call.session.slots.tableNo).toBeNull();
  });

  it("suggests the keypad after three unclear turns", async () => {
    const call = new SimulatedCall({ store: memoryStore() });
    await call.caller("um");
    await call.caller("hmm");
    const r = await call.caller("uh");
    expect(r.say).toMatch(/keypad/);
  });

  it("ends politely after too many turns", async () => {
    const call = new SimulatedCall({ store: memoryStore(), maxTurns: 4 });
    for (let i = 0; i < 4; i++) await call.caller("um");
    const r = await call.caller("um");
    expect(r).toMatchObject({ end: true, endReason: "turn_limit" });
  });

  it("enforces the hard time limit inside the session too", async () => {
    const call = new SimulatedCall({ store: memoryStore(), maxSeconds: 60 });
    call.clock.advance(70);
    const r = await call.caller("table 4");
    expect(r).toMatchObject({ end: true, endReason: "time_limit" });
  });

  it("keeps the caller talking if the understanding step throws", async () => {
    const broken: Nlu = { interpret: async () => { throw new Error("boom"); } };
    const call = new SimulatedCall({ store: memoryStore(), nlu: broken });
    const r = await call.caller("table 4");
    expect(r.end).toBe(false);
    expect(r.say).toMatch(/didn't catch/);
  });

  it("ends with an apology if the database fails while saving", async () => {
    const store = memoryStore();
    const call = new SimulatedCall({ store });
    await call.caller("table 6, our tests fail on CI, urgent");
    store.createFromCall = () => { throw new Error("disk full"); };
    const r = await call.caller("yes");
    expect(r).toMatchObject({ end: true, endReason: "error" });
    expect(r.say).toMatch(/help desk/);
  });

  it("stores only the scrubbed issue: no transcript, no phone number", async () => {
    const store = memoryStore();
    const call = new SimulatedCall({ store });
    await call.caller("Hi this is Sam, table 2, the problem is our SMS code never arrives at 555 010 4477, urgent");
    await call.caller("yes");
    const t = store.list()[0]!;
    expect(t.issue).not.toMatch(/4477|Sam/);
    expect(store.columnNames().join(",")).not.toMatch(/transcript|utterance|from|phone_number|audio|call_sid/i);
  });
});
