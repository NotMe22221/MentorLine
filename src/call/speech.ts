import { spokenTicketCode } from "../domain/ticketCode.js";
import type { RequestSlots, Ticket, Urgency } from "../domain/types.js";

/**
 * Everything the caller hears. Kept short: phone audio is slow, and short
 * turns make interruptions cheap. Wording is fixed in code (not generated)
 * so the AI disclosure, read-back and ticket code are always exact.
 */

/** Spoken by Twilio as welcomeGreeting, and by the simulator at call start. Discloses that this is AI. */
export const GREETING =
  "Hi, this is MentorLine, an automated AI assistant for hackathon help. I'll send your request to a volunteer mentor. What's your table number?";

export const SIMULATED_BANNER = "[SIMULATED CALL: local transcript simulator, no phone and no Twilio involved]";

const URGENCY_WORDS: Record<Urgency, string> = { low: "Low urgency", medium: "Medium urgency", high: "High urgency" };

// Caller's words, said back to them: "our webhook" -> "your webhook". Case-sensitive, whole words only,
// so acronyms such as "API" or "US" are left alone.
const TO_CALLER: Array<[RegExp, string]> = [
  [/\bwe're\b/g, "you're"], [/\bWe're\b/g, "You're"], [/\bI'm\b/g, "you're"],
  [/\bwe are\b/g, "you are"], [/\bWe are\b/g, "You are"], [/\bI am\b/g, "you are"],
  [/\bwe've\b/g, "you've"], [/\bI've\b/g, "you've"], [/\bours\b/g, "yours"], [/\bmine\b/g, "yours"],
  [/\bour\b/g, "your"], [/\bOur\b/g, "Your"], [/\bmy\b/g, "your"], [/\bMy\b/g, "Your"],
  [/\bwe\b/g, "you"], [/\bWe\b/g, "You"], [/\bus\b/g, "you"], [/\bI\b/g, "you"], [/\bme\b/g, "you"],
];

/** The issue as MentorLine says it back: second person, one sentence, capitalised. */
export function issueForCaller(issue: string): string {
  let t = issue.trim().replace(/[.!?,;:\s]+$/, "");
  for (const [re, to] of TO_CALLER) t = t.replace(re, to);
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * The read-back. Short sentences, because text-to-speech pauses at each full stop, which makes the
 * three details easy to hear on a phone. The "say yes, or tell me what to change" hint is only given
 * the first time.
 */
export function readBack(s: RequestSlots, lead = "Here's what I have.", hint = true): string {
  const tail = hint ? " Say yes, or tell me what to change." : "";
  return `${lead} Table ${s.tableNo}. ${issueForCaller(s.issue ?? "")}. ${URGENCY_WORDS[s.urgency ?? "medium"]}. Should I send that to the mentors?${tail}`;
}

export function nextQuestion(s: RequestSlots): string {
  if (s.tableNo === null) return "What's your table number? You can also type it on the keypad, then press pound.";
  if (s.issue === null) return "What do you need help with?";
  return "How urgent is it: low, medium, or high? High means you're blocked right now.";
}

export function acknowledgement(changed: Array<keyof RequestSlots>): string {
  if (changed.length === 0) return "";
  if (changed.length === 1 && changed[0] === "tableNo") return "Got it.";
  return "Okay.";
}

export function ticketCreated(t: Ticket): string {
  return `Done. Your ticket code is ${spokenTicketCode(t.code)}. A mentor will come to table ${t.tableNo}. Is there anything else?`;
}

export function repeatTicket(t: Ticket): string {
  return `Your ticket code is ${spokenTicketCode(t.code)}, for table ${t.tableNo}.`;
}

export function duplicateQuestion(existing: Ticket): string {
  return `Heads up: table ${existing.tableNo} already has an open request, ${spokenTicketCode(existing.code)}, about ${existing.issue}. Should I keep that one, or create a new separate request?`;
}

export const SAY = {
  help: "I'm MentorLine, an automated AI assistant, not a person. I take your table number, your issue and how urgent it is, then put a ticket in the mentor queue.",
  notCaught: "Sorry, I didn't catch that.",
  keypadHint: "If it's noisy, you can type your table number on the keypad and press pound. You can also find a mentor at the help desk.",
  askWhatToChange: "Okay, what should I change? You can say the table, the issue, or the urgency.",
  stillNeedYesNo: "I haven't sent anything yet. Should I send this request to the mentors? Please say yes or no.",
  duplicateAskAgain: "Should I keep the existing request, or create a new one? Say keep, or new.",
  cancelledNoTicket: "No problem, I've cancelled. Nothing was sent to the mentors. Goodbye.",
  confirmCancel: (t: Ticket) => `Do you want me to cancel ticket ${spokenTicketCode(t.code)}? Say yes to cancel, or no to keep it.`,
  ticketCancelled: (t: Ticket) => `Ticket ${spokenTicketCode(t.code)} is cancelled. Goodbye.`,
  ticketKept: "Okay, your ticket stays in the queue. Anything else?",
  keptExisting: (t: Ticket) => `Okay, I won't create a duplicate. The open request is ${spokenTicketCode(t.code)}, and a mentor will come to table ${t.tableNo}. Goodbye.`,
  goodbyeWithTicket: (t: Ticket) => `Thanks. A mentor will come to table ${t.tableNo}. Your code is ${spokenTicketCode(t.code)}. Goodbye.`,
  goodbyeNoTicket: "Okay. I didn't create a ticket. Call back any time. Goodbye.",
  oneTicketPerCall: "This line takes one request per call, so please call back for another one. Goodbye.",
  alreadySent: "Your ticket is already in the queue. If the details changed, say cancel, then call back.",
  tableOutOfRange: (max: number) => `Table numbers here go from 1 to ${max}. What's your table number?`,
  tooManyTurns: "Sorry, this is taking too long for me. Please go to the help desk and a person will help you. Goodbye.",
  timeWarning: "Just so you know, we have about 30 seconds left on this call.",
  timeUpNoTicket: "Sorry, we've reached the time limit for this line, and I haven't created a ticket. Please call back, or go to the help desk. Goodbye.",
  timeUpWithTicket: (t: Ticket) => `We've reached the time limit for this line. Your ticket ${spokenTicketCode(t.code)} is in the queue. Goodbye.`,
  systemError: "Sorry, something went wrong on my side and I couldn't save your request. Please go to the help desk. Goodbye.",
};
