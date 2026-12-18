import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Mentor access: one shared passcode (MENTOR_PASSCODE) exchanged for a signed,
 * HttpOnly, SameSite=Strict cookie. The passcode and SESSION_SECRET stay on the server.
 */

export const COOKIE_NAME = "ml_mentor";
export const SESSION_HOURS = 12;

function sha256(s: string): Buffer {
  return createHash("sha256").update(s).digest();
}

export function passcodeMatches(given: unknown, expected: string): boolean {
  if (typeof given !== "string" || given.length === 0 || given.length > 200) return false;
  return timingSafeEqual(sha256(given), sha256(expected));
}

export function issueToken(secret: string, now: Date): string {
  const exp = Math.floor(now.getTime() / 1000) + SESSION_HOURS * 3600;
  const sig = createHmac("sha256", secret).update(`mentor:${exp}`).digest("base64url");
  return `${exp}.${sig}`;
}

export function tokenValid(token: string | undefined, secret: string, now: Date): boolean {
  if (!token) return false;
  const [expStr, sig] = token.split(".");
  if (!expStr || !sig || !/^\d+$/.test(expStr)) return false;
  const exp = Number(expStr);
  if (exp * 1000 < now.getTime()) return false;
  const expected = createHmac("sha256", secret).update(`mentor:${exp}`).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

export function sessionCookie(token: string, secure: boolean): string {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/mentor; HttpOnly; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}${secure ? "; Secure" : ""}`;
}

export function clearCookie(secure: boolean): string {
  return `${COOKIE_NAME}=; Path=/mentor; HttpOnly; SameSite=Strict; Max-Age=0${secure ? "; Secure" : ""}`;
}

/** Fixed-window login limiter per client address. */
export class LoginLimiter {
  private readonly hits = new Map<string, { count: number; windowStart: number }>();
  constructor(private readonly max = 5, private readonly windowMs = 60_000) {}
  allow(key: string, now: number): boolean {
    const h = this.hits.get(key);
    if (!h || now - h.windowStart > this.windowMs) {
      this.hits.set(key, { count: 1, windowStart: now });
      return true;
    }
    h.count++;
    return h.count <= this.max;
  }
}
