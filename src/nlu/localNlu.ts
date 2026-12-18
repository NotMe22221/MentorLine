import type { Urgency } from "../domain/types.js";
import type { Intent, Nlu, NluContext, NluResult } from "./types.js";

/**
 * Deterministic, offline understanding of one caller utterance.
 * It runs the transcript simulator and the tests with no API key, and it is
 * the fallback whenever the Claude adapter is slow, refuses or fails, so a
 * caller is never left in silence.
 */

const UNITS: Record<string, number> = {
  zero: 0, oh: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
};
const TEENS: Record<string, number> = {
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/** Rewrites spelled-out numbers ("twenty one", "a hundred and four") as digits. */
export function wordsToDigits(text: string): string {
  const tokens = text.split(/(\s+|-)/);
  const words: string[] = [];
  for (const t of tokens) if (t.trim() !== "" && t !== "-") words.push(t);
  const out: string[] = [];
  let i = 0;
  const w = (k: number) => (words[k] ?? "").toLowerCase();
  const parseUnder100 = (k: number): [number, number] | null => {
    if (TENS[w(k)] !== undefined) {
      const tens = TENS[w(k)]!;
      const u = UNITS[w(k + 1)];
      if (u !== undefined && u > 0) return [tens + u, 2];
      return [tens, 1];
    }
    if (TEENS[w(k)] !== undefined) return [TEENS[w(k)]!, 1];
    if (UNITS[w(k)] !== undefined && w(k) !== "oh") return [UNITS[w(k)]!, 1];
    return null;
  };
  while (i < words.length) {
    let hundreds: number | null = null;
    let used = 0;
    if ((w(i) === "a" || UNITS[w(i)] !== undefined) && w(i + 1) === "hundred") {
      hundreds = (w(i) === "a" ? 1 : UNITS[w(i)]!) * 100;
      used = 2;
      if (w(i + used) === "and") used++;
      const rest = parseUnder100(i + used);
      if (rest) {
        out.push(String(hundreds + rest[0]));
        i += used + rest[1];
      } else {
        if (w(i + used - 1) === "and") used--;
        out.push(String(hundreds));
        i += used;
      }
      continue;
    }
    const n = parseUnder100(i);
    if (n) {
      out.push(String(n[0]));
      i += n[1];
      continue;
    }
    out.push(words[i]!);
    i++;
  }
  return out.join(" ");
}

/** Apostrophes unified, punctuation spaced out. Words stay words; case is kept for issue text. */
function spaced(utterance: string): string {
  return utterance
    .replace(/[\u2019`]/g, "'")
    .replace(/#/g, " number ")
    .replace(/[^A-Za-z0-9'\s.,;!?/+-]/g, " ")
    .replace(/[.,;!?]/g, (m) => ` ${m} `)
    .replace(/\s+/g, " ")
    .trim();
}

const RE = {
  cancel:
    /^(please )?(cancel|never ?mind|forget it)\b|\bcancel (my|the|this|that) (request|ticket|it|call)\b|\b(never ?mind|forget (it|about it)|don't need (a mentor|help|it) anymore|no longer need (a mentor|help|it))\b/,
  help: /\b(are you (a |an )?(real|human|person|robot|bot|ai|machine)|(talking|speaking) (to|with) (a |an )?(real |actual )?(person|human|robot|bot|ai|machine)|is this (a |an )?(real )?(person|human|robot|bot|ai|recording)|who (are you|is this)|what can you do|how does this work|what is this)\b/,
  repeat: /\b(repeat( that| it)?|say (that|it) again|come again|what was (the|my) (code|ticket)|what'?s my (code|ticket)|didn'?t (catch|hear) (that|the code|it))\b/,
  keepExisting:
    /\b(keep (that|the|it|the existing|the old|the first|the other)( one)?|existing (one|ticket)|same (one|ticket)|old one|the first one|don'?t (create|make) (a )?(new|another|duplicate))\b/,
  createNew: /\b(new (one|request|ticket)|separate (one|request|ticket)|another (one|ticket|request)|create (a )?new|make (a )?new|different (issue|problem))\b/,
  confirm:
    /^(yes|yeah|yep|yup|ya|yea|correct|right|exactly|confirm(ed)?|perfect|sure|ok|okay|affirmative|absolutely|uh huh|mhm)\b|\b(that'?s (right|correct|it)|that is (right|correct)|sounds (good|right)|go ahead|send (it|that)|you got it|all good)\b/,
  deny: /^(no|nope|nah|wrong|not (quite|right|correct)|incorrect|negative)\b|\b(that'?s (wrong|not right)|that is (wrong|not right))\b/,
  goodbye:
    /\b(bye|goodbye|that'?s (all|it)|that is all|nothing else|no thanks|no thank you|i'?m good|we'?re good|all set|thank you|thanks)\b/,
};

const URGENCY_LOW =
  /\b(not (that |very |super |really |too )?urgent|no rush|no hurry|whenever|low( priority| urgency)?|urgency is low|not a big deal|minor|not in a hurry|can wait)\b/;
const URGENCY_MEDIUM =
  /\b(medium( priority| urgency)?|urgency is medium|moderate(ly urgent)?|kind of urgent|kinda urgent|somewhat urgent|fairly urgent|soonish|in the next hour|normal priority|middle)\b/;
const URGENCY_HIGH =
  /\b(urgent|asap|emergency|right now|immediately|blocking|blocked|critical|high priority|high urgency|urgency is high|very high|pretty high|it'?s high|demo (is )?(in|at)|\d+ minutes? (until|before|to|till) (our |the )?(demo|deadline|judging|submission|pitch)|deadline|can'?t submit|on fire|super important|really important)\b|^high\b/;

export function detectUrgency(text: string): Urgency | null {
  if (URGENCY_LOW.test(text)) return "low";
  if (URGENCY_MEDIUM.test(text)) return "medium";
  if (URGENCY_HIGH.test(text)) return "high";
  return null;
}

/** Numbers that follow "not", e.g. "not 12, 21". */
function negatedNumbers(text: string): Set<number> {
  const set = new Set<number>();
  for (const m of text.matchAll(/\bnot (?:table )?(?:number )?(\d+)/g)) set.add(Number(m[1]));
  return set;
}

export function detectTable(text: string, ctx: NluContext): number | null {
  // Join digits spoken one by one after "table": "table 2 1" -> "table 21".
  const joined = text.replace(/\btable (?:number )?((?:\d\s){1,2}\d)\b/g, (_m, d: string) => `table ${d.replace(/\s/g, "")}`);
  const negated = negatedNumbers(joined);
  const candidates: number[] = [];
  const askedForTable = ctx.slots.tableNo === null && /table/i.test(ctx.lastAssistantText);
  const patterns = [
    /\btable (?:number )?(?:is )?(?:actually )?(\d+)\b/g,
    /\b(?:we'?re|we are|i'?m|i am|sitting|located) (?:at|on) (?:table )?(\d+)\b/g,
  ];
  // "it's 21" only counts as a table when we asked for one or are correcting one,
  // so "it's 5 minutes to our demo" is not read as table 5.
  if (askedForTable || ctx.phase === "confirming") patterns.push(/\b(?:it'?s|its|it is) (?:actually )?(?:table )?(\d+)\b(?! (?:minutes?|hours?|seconds?|people|of))/g);
  for (const re of patterns) {
    for (const m of joined.matchAll(re)) {
      const n = Number(m[1]);
      if (!negated.has(n)) candidates.push(n);
    }
  }
  // "not 12, 21" -> 21 when 12 is the table we already have.
  if (candidates.length === 0 && negated.size > 0) {
    const all = [...joined.matchAll(/\b(\d+)\b/g)].map((m) => Number(m[1]));
    const rest = all.filter((n) => !negated.has(n));
    if (rest.length > 0) candidates.push(rest[rest.length - 1]!);
  }
  if (candidates.length === 0) {
    const nums = [...joined.matchAll(/\b(\d+)\b/g)].map((m) => Number(m[1]));
    const words = joined.split(" ").length;
    if (askedForTable && nums.length === 1 && words <= 6) candidates.push(nums[0]!);
  }
  if (candidates.length === 0) return null;
  return candidates[candidates.length - 1]!;
}

const FILLER = /^(uh|um|erm|so|well|like|basically|okay|ok|hi|hello|hey|yeah|yes|and|but|oh|wait)\b\s*/i;

function tidyIssue(raw: string): string | null {
  let t = raw.trim();
  for (let k = 0; k < 4; k++) t = t.replace(FILLER, "").trim();
  t = t.replace(/\s+([.,;!?])/g, "$1").replace(/[\s.,;!?-]+$/g, "").trim();
  if (t.split(" ").filter(Boolean).length < 2) return null;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const STOP = new Set(
  "a an the it it's its is are was we we're i i'm our my this that so very super pretty really kind of kinda quite and but in at to for until before minutes minute hours hour now please just".split(" "),
);
function contentWords(text: string): number {
  return text.split(/\s+/).filter((w) => w && !STOP.has(w) && !/^\d+$/.test(w)).length;
}

/** Clause is only about table / urgency / pleasantries, not the problem itself. */
function isMetaClause(clause: string): boolean {
  const c = wordsToDigits(clause.trim().toLowerCase());
  if (c === "") return true;
  if (/\btable\b/.test(c) && c.split(" ").length <= 6) return true;
  if (/^(we'?re|we are|i'?m|i am) (at|on) \d+$/.test(c)) return true;
  if (detectUrgency(c) && contentWords(c.replace(URGENCY_LOW, " ").replace(URGENCY_MEDIUM, " ").replace(URGENCY_HIGH, " ")) <= 1) return true;
  if (RE.confirm.test(c) && c.split(" ").length <= 3) return true;
  if (RE.deny.test(c) && c.split(" ").length <= 3) return true;
  if (/^(hi|hello|hey|um|uh|so|thanks|thank you|please)$/.test(c)) return true;
  if (/^(this is|my name is|i'?m) [a-z]+$/.test(c)) return true;
  return false;
}

export function detectIssue(text: string, ctx: NluContext): string | null {
  const explicit = text.match(
    /\b(?:the )?(?:issue|problem) is (?:that )?(.+)|\b(?:change|update|set) the (?:issue|problem) to (.+)|\b(?:need|want|looking for|could use) (?:some )?help (?:with|on|debugging|fixing|setting up) (.+)|\bstuck (?:on|with) (.+)|\bit'?s (?:actually )?about (.+)/i,
  );
  if (explicit) {
    const captured = explicit.slice(1).find((g) => g !== undefined) ?? "";
    const kept = captured
      .split(/\s*[.,;!?]\s*|\s+and\s+(?=(?:it'?s|it is|we'?re|we are|at|table|pretty|very|super|kind of|our demo|the demo)\b)/i)
      .filter((c) => !isMetaClause(c));
    return tidyIssue(kept.join(", "));
  }
  // Implicit: only while we still need the issue, never as a "correction".
  if (ctx.phase !== "collecting" || ctx.slots.issue !== null) return null;
  const clauses = text.split(/\s*[.,;!?]\s*|\s+(?:and|but)\s+/i);
  const kept = clauses.filter((c) => !isMetaClause(c));
  const candidate = tidyIssue(kept.join(", "));
  if (!candidate) return null;
  const askedForIssue = /help with|what do you need|what'?s the (issue|problem)/i.test(ctx.lastAssistantText);
  if (!askedForIssue && candidate.split(" ").length < 3) return null;
  return candidate;
}

export function interpretLocally(utterance: string, ctx: NluContext): NluResult {
  const cased = spaced(utterance);
  const text = cased.toLowerCase();
  const digits = wordsToDigits(text);
  const base = { tableNo: null, issue: null, urgency: null, alsoConfirms: false, engine: "local" as const };
  if (text === "") return { ...base, intent: "unclear" };
  if (RE.cancel.test(text)) return { ...base, intent: "cancel" };
  if (RE.help.test(text)) return { ...base, intent: "help" };
  if (RE.repeat.test(text) && text.split(" ").length <= 8) return { ...base, intent: "repeat" };
  if (ctx.phase === "duplicate_check") {
    if (RE.keepExisting.test(text)) return { ...base, intent: "keep_existing" };
    if (RE.createNew.test(text)) return { ...base, intent: "create_new" };
  }

  const canTakeInfo = ctx.phase === "collecting" || ctx.phase === "confirming";
  const tableNo = canTakeInfo ? detectTable(digits, ctx) : null;
  const urgency = canTakeInfo ? detectUrgency(text) : null;
  const issue = canTakeInfo ? detectIssue(cased, ctx) : null;
  const alsoConfirms = RE.confirm.test(text);

  if (tableNo !== null || urgency !== null || issue !== null) {
    return { ...base, intent: "provide_info", tableNo, urgency, issue, alsoConfirms };
  }
  let intent: Intent = "unclear";
  if (alsoConfirms) intent = "confirm";
  else if (RE.deny.test(text)) intent = "deny";
  else if (RE.goodbye.test(text)) intent = "goodbye";
  return { ...base, intent, alsoConfirms };
}

export class LocalNlu implements Nlu {
  async interpret(utterance: string, ctx: NluContext): Promise<NluResult> {
    return interpretLocally(utterance, ctx);
  }
}
