import { randomInt } from "node:crypto";

/**
 * Ticket codes are one letter plus three digits, e.g. "M472".
 * Short enough to say on a call, read back with the NATO word so
 * "B" and "D" are not confused over a noisy line. I and O are left out
 * because they look like 1 and 0 on the mentor screen.
 */
const NATO: Record<string, string> = {
  A: "Alpha", B: "Bravo", C: "Charlie", D: "Delta", E: "Echo", F: "Foxtrot",
  G: "Golf", H: "Hotel", J: "Juliett", K: "Kilo", L: "Lima", M: "Mike",
  N: "November", P: "Papa", Q: "Quebec", R: "Romeo", S: "Sierra", T: "Tango",
  U: "Uniform", V: "Victor", W: "Whiskey", X: "X-ray", Y: "Yankee", Z: "Zulu",
};
const LETTERS = Object.keys(NATO);

export const TICKET_CODE_PATTERN = /^[A-HJ-NP-Z][0-9]{3}$/;

export function generateTicketCode(rand: (max: number) => number = randomInt): string {
  const letter = LETTERS[rand(LETTERS.length)] ?? "M";
  const digits = String(rand(1000)).padStart(3, "0");
  return `${letter}${digits}`;
}

/** "M472" -> "Mike 4 7 2" for text-to-speech. */
export function spokenTicketCode(code: string): string {
  const letter = code.charAt(0);
  const word = NATO[letter] ?? letter;
  return `${word} ${code.slice(1).split("").join(" ")}`;
}

export function isTicketCode(value: string): boolean {
  return TICKET_CODE_PATTERN.test(value);
}
