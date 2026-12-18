import type { TicketStore } from "../domain/store.js";
import type { Clock, RequestSlots, Ticket, TicketSource } from "../domain/types.js";
import type { DialoguePhase, Nlu, NluResult } from "../nlu/types.js";
import {
  GREETING,
  SAY,
  acknowledgement,
  duplicateQuestion,
  nextQuestion,
  readBack,
  repeatTicket,
  ticketCreated,
} from "./speech.js";

/**
 * One phone call (or one simulated call), independent of transport.
 * The Twilio WebSocket handler and the transcript simulator both drive this
 * class, so the tests exercise the same logic a real call uses.
 *
 * Invariants:
 *  - a ticket is created only from the "confirming" phase, after a clear yes to a full read-back;
 *  - at most one ticket per call (enforced again by the store's unique call key);
 *  - transcripts are never stored: utterances live only in local variables for one turn.
 */

export type Phase = DialoguePhase | "ended";

export interface Reply {
  say: string;
  end: boolean;
  endReason?: "goodbye" | "cancelled" | "time_limit" | "turn_limit" | "kept_existing" | "error";
}

export interface SessionEvent {
  type: "turn" | "ticket_created" | "ticket_cancelled" | "correction" | "nlu_fallback" | "dropped" | "ended" | "interrupted";
  detail?: Record<string, string | number | boolean | null>;
}

export interface CallSessionOptions {
  source: TicketSource;
  callKey: string;
  store: TicketStore;
  nlu: Nlu;
  clock: Clock;
  maxSeconds: number;
  warnSeconds: number;
  maxTurns: number;
  maxTableNumber: number;
  onEvent?: (e: SessionEvent) => void;
}

type LastKind = "question" | "readback" | "final" | "other";

export class CallSession {
  phase: Phase = "collecting";
  readonly slots: RequestSlots = { tableNo: null, issue: null, urgency: null };
  ticket: Ticket | null = null;
  private lastSaid = GREETING;
  private lastKind: LastKind = "question";
  private turns = 0;
  private unclearStreak = 0;
  private readbackInterrupted = false;
  private reReadDone = false;
  private duplicateOf: Ticket | null = null;
  private duplicateResolved = false;
  private warned = false;
  private dtmfBuffer = "";
  private readonly startedAt: number;

  constructor(private readonly o: CallSessionOptions) {
    this.startedAt = o.clock().getTime();
  }

  get source(): TicketSource {
    return this.o.source;
  }

  get callKey(): string {
    return this.o.callKey;
  }

  greeting(): string {
    return GREETING;
  }

  elapsedSeconds(): number {
    return (this.o.clock().getTime() - this.startedAt) / 1000;
  }

  /** Twilio "interrupt": the caller spoke over us. Only matters if they cut off a read-back. */
  onInterrupt(spokenSoFar: string): void {
    this.emit("interrupted", { during: this.lastKind, heardChars: spokenSoFar.length });
    if (this.lastKind === "readback" && spokenSoFar.length < this.lastSaid.length) {
      this.readbackInterrupted = true;
    }
  }

  /** Keypad input. Digits build a table number; "#" submits it. */
  async onDtmf(digit: string): Promise<Reply | null> {
    if (this.phase !== "collecting" && this.phase !== "confirming") return null;
    if (/^[0-9]$/.test(digit)) {
      if (this.dtmfBuffer.length < 4) this.dtmfBuffer += digit;
      return null;
    }
    if (digit === "#" && this.dtmfBuffer) {
      const tableNo = Number(this.dtmfBuffer);
      this.dtmfBuffer = "";
      return this.turn(async () => ({
        intent: "provide_info",
        tableNo,
        issue: null,
        urgency: null,
        alsoConfirms: false,
        engine: "local",
      }));
    }
    if (digit === "*") this.dtmfBuffer = "";
    return null;
  }

  async onPrompt(utterance: string): Promise<Reply> {
    const text = utterance.trim();
    if (!text) return this.say(SAY.notCaught + " " + this.currentQuestion(), "other");
    return this.turn(() =>
      this.o.nlu.interpret(text, {
        phase: this.phase === "ended" ? "done" : this.phase,
        slots: { ...this.slots },
        lastAssistantText: this.lastSaid,
        maxTableNumber: this.o.maxTableNumber,
      }),
    );
  }

  /** The hard time limit fired. */
  onTimeLimit(): Reply {
    if (this.phase === "ended") return { say: "", end: true, endReason: "time_limit" };
    return this.finish(this.ticket ? SAY.timeUpWithTicket(this.ticket) : SAY.timeUpNoTicket, "time_limit");
  }

  /** The connection closed. Anything not confirmed is simply dropped: no ticket. */
  onDisconnect(): void {
    if (this.phase !== "ended") {
      this.emit("dropped", { phase: this.phase, ticketCreated: this.ticket !== null });
      this.phase = "ended";
    }
  }

  // ---------------------------------------------------------------------------

  private async turn(understand: () => Promise<NluResult>): Promise<Reply> {
    if (this.phase === "ended") return { say: "", end: true };
    if (this.elapsedSeconds() >= this.o.maxSeconds) return this.onTimeLimit();
    this.turns++;
    if (this.turns > this.o.maxTurns) return this.finish(SAY.tooManyTurns, "turn_limit");

    let nlu: NluResult;
    try {
      nlu = await understand();
    } catch {
      nlu = { intent: "unclear", tableNo: null, issue: null, urgency: null, alsoConfirms: false, engine: "local" };
    }
    if (nlu.fallbackReason) this.emit("nlu_fallback", { reason: nlu.fallbackReason });
    // A turn may have taken a while; the call could have ended meanwhile.
    if ((this.phase as Phase) === "ended") return { say: "", end: true };
    this.emit("turn", { phase: this.phase, intent: nlu.intent, engine: nlu.engine });

    let reply: Reply;
    try {
      reply = this.decide(nlu);
    } catch {
      reply = this.finish(SAY.systemError, "error");
    }
    if (!reply.end && !this.warned && this.elapsedSeconds() >= this.o.maxSeconds - this.o.warnSeconds) {
      this.warned = true;
      reply = { ...reply, say: `${reply.say} ${SAY.timeWarning}` };
    }
    return reply;
  }

  private decide(n: NluResult): Reply {
    if (n.intent === "unclear") this.unclearStreak++;
    else this.unclearStreak = 0;

    // Intents that work in every phase.
    if (n.intent === "cancel") return this.handleCancel();
    if (n.intent === "help") return this.say(`${SAY.help} ${this.currentQuestion()}`, this.lastKind);
    if (n.intent === "repeat") {
      if (this.ticket && (this.phase === "done" || this.phase === "confirm_cancel")) return this.say(`${repeatTicket(this.ticket)} Anything else?`, "question");
      return this.say(this.lastSaid, this.lastKind);
    }

    switch (this.phase) {
      case "collecting":
        return this.collecting(n);
      case "confirming":
        return this.confirming(n);
      case "duplicate_check":
        return this.duplicateCheck(n);
      case "confirm_cancel":
        return this.confirmCancel(n);
      case "done":
        return this.done(n);
      default:
        return { say: "", end: true };
    }
  }

  private collecting(n: NluResult): Reply {
    const { changed, invalidTable } = this.merge(n);
    if (invalidTable) return this.say(SAY.tableOutOfRange(this.o.maxTableNumber), "question");
    if (changed.length === 0) {
      if (this.unclearStreak >= 3) {
        this.unclearStreak = 0;
        return this.say(`${SAY.notCaught} ${SAY.keypadHint} ${nextQuestion(this.slots)}`, "question");
      }
      return this.say(`${SAY.notCaught} ${nextQuestion(this.slots)}`, "question");
    }
    if (this.complete()) return this.enterReadback("Here's what I have.", true);
    return this.say(`${acknowledgement(changed)} ${nextQuestion(this.slots)}`.trim(), "question");
  }

  private confirming(n: NluResult): Reply {
    const { changed, invalidTable } = this.merge(n);
    if (invalidTable) return this.say(SAY.tableOutOfRange(this.o.maxTableNumber), "question");
    if (changed.length > 0) {
      this.emit("correction", { fields: changed.join(",") });
      return this.enterReadback("Got it, I've updated that.");
    }
    const isYes = n.intent === "confirm" || (n.intent === "provide_info" && n.alsoConfirms);
    if (isYes) {
      if (this.readbackInterrupted && !this.reReadDone) {
        // They talked over the read-back, so they may not have heard all of it.
        this.reReadDone = true;
        this.readbackInterrupted = false;
        return this.enterReadback("Just to be sure, quick recap.", false, true);
      }
      return this.tryCreate();
    }
    if (n.intent === "deny") return this.say(SAY.askWhatToChange, "question");
    if (n.intent === "goodbye") return this.say(SAY.stillNeedYesNo, "question");
    return this.say(`${SAY.notCaught} ${SAY.stillNeedYesNo}`, "question");
  }

  private duplicateCheck(n: NluResult): Reply {
    // "yes" / "no" are ambiguous answers to "keep that one, or create a new one?", so only explicit choices count.
    if (n.intent === "keep_existing") {
      const existing = this.duplicateOf!;
      return this.finish(SAY.keptExisting(existing), "kept_existing");
    }
    if (n.intent === "create_new") {
      this.duplicateResolved = true;
      return this.tryCreate();
    }
    return this.say(SAY.duplicateAskAgain, "question");
  }

  private confirmCancel(n: NluResult): Reply {
    if (n.intent === "confirm" || (n.intent === "provide_info" && n.alsoConfirms)) {
      const t = this.ticket!;
      const res = this.o.store.cancelFromCall(t.code, this.o.callKey);
      if (res.ok) {
        this.ticket = res.ticket;
        this.emit("ticket_cancelled", { code: t.code });
        return this.finish(SAY.ticketCancelled(t), "cancelled");
      }
      // Already claimed-and-resolved or cancelled elsewhere.
      this.phase = "done";
      return this.say(`That ticket can't be cancelled any more, it's already ${res.ticket?.status ?? "closed"}. Anything else?`, "question");
    }
    if (n.intent === "deny" || n.intent === "goodbye") {
      this.phase = "done";
      return this.say(SAY.ticketKept, "question");
    }
    return this.say(SAY.confirmCancel(this.ticket!), "question");
  }

  private done(n: NluResult): Reply {
    const t = this.ticket!;
    if (n.intent === "goodbye" || n.intent === "deny") return this.finish(SAY.goodbyeWithTicket(t), "goodbye");
    if (n.intent === "confirm") return this.finish(SAY.oneTicketPerCall, "goodbye");
    if (n.intent === "provide_info") return this.say(`${SAY.alreadySent} Anything else?`, "question");
    return this.finish(SAY.goodbyeWithTicket(t), "goodbye");
  }

  private handleCancel(): Reply {
    if (this.ticket && this.ticket.status !== "cancelled") {
      this.phase = "confirm_cancel";
      return this.say(SAY.confirmCancel(this.ticket), "question");
    }
    return this.finish(SAY.cancelledNoTicket, "cancelled");
  }

  private tryCreate(): Reply {
    const { tableNo, issue, urgency } = this.slots;
    if (tableNo === null || issue === null || urgency === null) return this.say(nextQuestion(this.slots), "question");
    if (!this.duplicateResolved) {
      const others = this.o.store.openTicketsForTable(tableNo, this.o.source).filter((t) => t.code !== this.ticket?.code);
      const existing = others[others.length - 1];
      if (existing && !this.o.store.findByCallKey(this.o.callKey)) {
        this.duplicateOf = existing;
        this.phase = "duplicate_check";
        return this.say(duplicateQuestion(existing), "question");
      }
    }
    try {
      const { ticket, created } = this.o.store.createFromCall({ callKey: this.o.callKey, tableNo, issue, urgency, source: this.o.source });
      this.ticket = ticket;
      this.phase = "done";
      if (created) this.emit("ticket_created", { code: ticket.code, urgency: ticket.urgency, source: ticket.source });
      return this.say(ticketCreated(ticket), "question");
    } catch {
      return this.finish(SAY.systemError, "error");
    }
  }

  /** Applies extracted fields. Returns which fields actually changed. */
  private merge(n: NluResult): { changed: Array<keyof RequestSlots>; invalidTable: boolean } {
    const changed: Array<keyof RequestSlots> = [];
    let invalidTable = false;
    if (n.tableNo !== null) {
      if (!Number.isInteger(n.tableNo) || n.tableNo < 1 || n.tableNo > this.o.maxTableNumber) invalidTable = true;
      else if (n.tableNo !== this.slots.tableNo) {
        this.slots.tableNo = n.tableNo;
        changed.push("tableNo");
      }
    }
    if (n.issue !== null && n.issue.trim() && n.issue.trim() !== this.slots.issue) {
      this.slots.issue = n.issue.trim().slice(0, 200);
      changed.push("issue");
    }
    if (n.urgency !== null && n.urgency !== this.slots.urgency) {
      this.slots.urgency = n.urgency;
      changed.push("urgency");
    }
    return { changed, invalidTable };
  }

  private complete(): boolean {
    return this.slots.tableNo !== null && this.slots.issue !== null && this.slots.urgency !== null;
  }

  private enterReadback(lead: string, hint = false, isRecap = false): Reply {
    this.phase = "confirming";
    if (!isRecap) {
      this.readbackInterrupted = false;
      this.reReadDone = false;
    }
    return this.say(readBack(this.slots, lead, hint), "readback");
  }

  private currentQuestion(): string {
    switch (this.phase) {
      case "collecting":
        return nextQuestion(this.slots);
      case "confirming":
        return readBack(this.slots, "So far I have:");
      case "duplicate_check":
        return SAY.duplicateAskAgain;
      case "confirm_cancel":
        return this.ticket ? SAY.confirmCancel(this.ticket) : "";
      case "done":
        return "Is there anything else?";
      default:
        return "";
    }
  }

  private say(text: string, kind: LastKind): Reply {
    this.lastSaid = text;
    this.lastKind = kind;
    return { say: text, end: false };
  }

  private finish(text: string, reason: NonNullable<Reply["endReason"]>): Reply {
    this.lastSaid = text;
    this.lastKind = "final";
    this.phase = "ended";
    this.emit("ended", { reason, ticketCreated: this.ticket !== null });
    return { say: text, end: true, endReason: reason };
  }

  private emit(type: SessionEvent["type"], detail?: SessionEvent["detail"]): void {
    this.o.onEvent?.({ type, detail });
  }
}
