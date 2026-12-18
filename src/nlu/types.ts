import type { RequestSlots, Urgency } from "../domain/types.js";

export type Intent =
  | "provide_info" // gives or corrects table, issue or urgency
  | "confirm" // yes, that's right, send it
  | "deny" // no / that's wrong, without saying what to change
  | "cancel" // cancel / never mind / forget it
  | "repeat" // say that again / what was my code
  | "goodbye" // that's all, bye, no thanks
  | "help" // who are you / what can you do / are you a person
  | "keep_existing" // keep the ticket that is already open for this table
  | "create_new" // make a separate new ticket anyway
  | "unclear";

export type DialoguePhase = "collecting" | "confirming" | "duplicate_check" | "confirm_cancel" | "done";

export interface NluContext {
  phase: DialoguePhase;
  slots: RequestSlots;
  /** What the assistant said last, so "yes" or "the second one" can be resolved. */
  lastAssistantText: string;
  maxTableNumber: number;
}

export interface NluResult {
  intent: Intent;
  tableNo: number | null;
  issue: string | null;
  urgency: Urgency | null;
  /** The utterance also contains a plain yes ("yes, table 21 is right"). */
  alsoConfirms: boolean;
  engine: "claude" | "local";
  /** True when a short, unambiguous reply ("yes", "no", "cancel") was answered locally without calling Claude. */
  fastPath?: boolean;
  /** Set when Claude was configured but the local parser answered instead. */
  fallbackReason?: string;
}

export interface Nlu {
  interpret(utterance: string, ctx: NluContext): Promise<NluResult>;
}
