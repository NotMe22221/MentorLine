import { randomUUID } from "node:crypto";
import { CallSession, type Reply, type SessionEvent } from "../call/session.js";
import { SIMULATED_BANNER } from "../call/speech.js";
import type { TicketStore } from "../domain/store.js";
import type { Clock } from "../domain/types.js";
import { LocalNlu } from "../nlu/localNlu.js";
import type { Nlu } from "../nlu/types.js";

/**
 * Local transcript simulator. Drives the same CallSession a real call uses,
 * but every ticket it creates is stored with source = "simulated", and every
 * printed line is tagged so a simulated session is never mistaken for a call.
 *
 * Script format (one step per line, "#" starts a comment):
 *   caller: <what the caller says>
 *   !interrupt [chars heard]   caller talks over the last reply
 *   !dtmf 2 1 #                keypad presses
 *   !advance <seconds>         move the fake clock forward
 *   !timeout                   the hard call time limit fires
 *   !drop                      the line drops (WebSocket closes)
 *   expect: <text>             the last reply must contain this text (case-insensitive)
 *   expect-ticket: none | <n>  how many tickets this call has created (0 or 1)
 */

export interface TranscriptLine {
  speaker: "agent" | "caller" | "event";
  text: string;
}

export class ManualClock {
  private t: number;
  constructor(start = Date.parse("2027-01-16T15:00:00Z")) {
    this.t = start;
  }
  now: Clock = () => new Date(this.t);
  advance(seconds: number): void {
    this.t += seconds * 1000;
  }
}

export interface SimulatedCallOptions {
  store: TicketStore;
  nlu?: Nlu;
  clock?: ManualClock;
  maxSeconds?: number;
  warnSeconds?: number;
  maxTurns?: number;
  maxTableNumber?: number;
  callKey?: string;
}

export class SimulatedCall {
  readonly transcript: TranscriptLine[] = [];
  readonly events: SessionEvent[] = [];
  readonly session: CallSession;
  readonly clock: ManualClock;
  lastReply: Reply | null = null;
  dropped = false;

  constructor(private readonly o: SimulatedCallOptions) {
    this.clock = o.clock ?? new ManualClock();
    this.session = new CallSession({
      source: "simulated",
      callKey: o.callKey ?? `sim-${randomUUID()}`,
      store: o.store,
      nlu: o.nlu ?? new LocalNlu(),
      clock: this.clock.now,
      maxSeconds: o.maxSeconds ?? 180,
      warnSeconds: o.warnSeconds ?? 30,
      maxTurns: o.maxTurns ?? 24,
      maxTableNumber: o.maxTableNumber ?? 300,
      onEvent: (e) => this.events.push(e),
    });
    this.transcript.push({ speaker: "event", text: SIMULATED_BANNER });
    this.agent({ say: this.session.greeting(), end: false });
  }

  get ended(): boolean {
    return this.session.phase === "ended";
  }

  async caller(text: string): Promise<Reply> {
    this.transcript.push({ speaker: "caller", text });
    this.clock.advance(4);
    return this.agent(await this.session.onPrompt(text));
  }

  interrupt(heardChars?: number): void {
    const last = this.lastReply?.say ?? "";
    const heard = last.slice(0, heardChars ?? Math.floor(last.length / 3));
    this.transcript.push({ speaker: "event", text: `caller interrupted after: "${heard}"` });
    this.session.onInterrupt(heard);
  }

  async dtmf(digits: string[]): Promise<Reply | null> {
    this.transcript.push({ speaker: "event", text: `keypad: ${digits.join(" ")}` });
    let reply: Reply | null = null;
    for (const d of digits) {
      const r = await this.session.onDtmf(d);
      if (r) reply = this.agent(r);
    }
    return reply;
  }

  timeout(): Reply {
    this.transcript.push({ speaker: "event", text: "call time limit reached" });
    return this.agent(this.session.onTimeLimit());
  }

  drop(): void {
    this.transcript.push({ speaker: "event", text: "line dropped" });
    this.dropped = true;
    this.session.onDisconnect();
  }

  private agent(reply: Reply): Reply {
    this.lastReply = reply;
    if (reply.say) this.transcript.push({ speaker: "agent", text: reply.say });
    if (reply.end) this.transcript.push({ speaker: "event", text: `agent ended the call (${reply.endReason ?? "end"})` });
    return reply;
  }

  format(): string {
    return this.transcript
      .map((l) => (l.speaker === "event" ? `   -- ${l.text}` : `${l.speaker === "agent" ? "MentorLine (sim)" : "Caller    (sim)"}: ${l.text}`))
      .join("\n");
  }
}

export class ScriptError extends Error {}

/** Runs a transcript script; throws ScriptError on a failed expectation. */
export async function runScript(script: string, opts: SimulatedCallOptions): Promise<SimulatedCall> {
  const call = new SimulatedCall(opts);
  const lines = script.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line || line.startsWith("#")) continue;
    const where = `line ${i + 1}`;
    if (/^caller:/i.test(line)) {
      if (call.ended) throw new ScriptError(`${where}: caller spoke after the call ended`);
      await call.caller(line.replace(/^caller:\s*/i, ""));
    } else if (/^!interrupt\b/.test(line)) {
      const n = line.split(/\s+/)[1];
      call.interrupt(n ? Number(n) : undefined);
    } else if (/^!dtmf\b/.test(line)) {
      await call.dtmf(line.replace(/^!dtmf\s*/, "").replace(/\s+/g, "").split(""));
    } else if (/^!advance\b/.test(line)) {
      call.clock.advance(Number(line.split(/\s+/)[1] ?? 0));
    } else if (line === "!timeout") {
      call.timeout();
    } else if (line === "!drop") {
      call.drop();
    } else if (/^expect:/i.test(line)) {
      const want = line.replace(/^expect:\s*/i, "").toLowerCase();
      const got = (call.lastReply?.say ?? "").toLowerCase();
      if (!got.includes(want)) throw new ScriptError(`${where}: expected reply to contain "${want}", got "${call.lastReply?.say ?? ""}"`);
    } else if (/^expect-ticket:/i.test(line)) {
      const want = line.replace(/^expect-ticket:\s*/i, "").trim();
      const has = opts.store.findByCallKey(call.session.callKey) !== null;
      const ok = want === "none" || want === "0" ? !has : has;
      if (!ok) throw new ScriptError(`${where}: expected ticket ${want}, but call has ${has ? "one" : "none"}`);
    } else {
      throw new ScriptError(`${where}: unknown step "${line}"`);
    }
  }
  return call;
}
