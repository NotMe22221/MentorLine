import { createHmac } from "node:crypto";

export const MAX_ISSUE_LENGTH = 160;

/**
 * The only free text MentorLine keeps is a short issue summary. Before it is
 * stored it is cleaned so a caller who reads out a phone number, an email or
 * a long token does not end up in the database.
 */
export function scrubIssue(text: string): string {
  let t = text
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email removed]")
    .replace(/https?:\/\/\S+/gi, "[link removed]")
    // 7+ digits, allowing spaces, dots, dashes or brackets between them (phone numbers, card numbers).
    .replace(/\+?\(?\d(?:[\s().-]*\d){6,}/g, "[number removed]")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length > MAX_ISSUE_LENGTH) t = `${t.slice(0, MAX_ISSUE_LENGTH - 1).trimEnd()}…`;
  return t;
}

/**
 * Twilio's CallSid is not the caller's number, but we still never store it
 * raw: tickets keep a keyed hash so a duplicate callback for the same call can
 * be recognised without keeping the identifier itself.
 */
export function callKeyFor(callSid: string, secret: string): string {
  return createHmac("sha256", secret).update(`call:${callSid}`).digest("hex").slice(0, 32);
}

/** Mentor display names are typed by volunteers; keep them short and printable. */
export function cleanMentorName(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const t = name.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
  return t.length > 0 ? t : null;
}
