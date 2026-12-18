/**
 * Runtime configuration. Every secret is read from the environment on the
 * server only; nothing here is ever sent to the browser or to Claude.
 */

export type NluMode = "auto" | "claude" | "local";
export type ClaudeEffort = "low" | "medium" | "high";

export interface AppConfig {
  port: number;
  host: string;
  /** Public HTTPS origin Twilio uses to reach us, e.g. https://mentorline.example.com (no trailing slash). */
  publicBaseUrl: string | null;
  /** Used only to validate X-Twilio-Signature. Never used to call the Twilio REST API. */
  twilioAuthToken: string | null;
  nluMode: NluMode;
  claudeModel: string;
  claudeEffort: ClaudeEffort;
  claudeTimeoutMs: number;
  anthropicKeyPresent: boolean;
  mentorPasscode: string | null;
  sessionSecret: string | null;
  databasePath: string;
  callMaxSeconds: number;
  callWarnSeconds: number;
  maxTurns: number;
  maxTableNumber: number;
  ttsProvider: string | null;
  ttsVoice: string | null;
  language: string;
  /** NODE_ENV=production. */
  production: boolean;
  /**
   * Developer-only: show tickets from the transcript simulator in the mentor queue.
   * Needs SHOW_SIMULATED_TICKETS=true AND a non-production NODE_ENV. Always false in production.
   */
  showSimulatedTickets: boolean;
  /** Trust X-Forwarded-For (set when running behind your host's HTTPS proxy). */
  trustProxy: boolean;
}

/** Current default Claude model id (from the claude-api skill, cached 2026-11-03). */
export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";

function int(value: string | undefined, fallback: number, min: number, max: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function str(value: string | undefined): string | null {
  const v = value?.trim();
  return v ? v : null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const mode = (env.NLU_MODE ?? "auto").trim().toLowerCase();
  const effort = (env.CLAUDE_EFFORT ?? "low").trim().toLowerCase();
  const base = str(env.PUBLIC_BASE_URL)?.replace(/\/+$/, "") ?? null;
  const callMaxSeconds = int(env.CALL_MAX_SECONDS, 180, 30, 900);
  const production = (env.NODE_ENV ?? "").trim().toLowerCase() === "production";
  return {
    port: int(env.PORT, 3000, 1, 65535),
    host: str(env.HOST) ?? "0.0.0.0",
    publicBaseUrl: base,
    twilioAuthToken: str(env.TWILIO_AUTH_TOKEN),
    nluMode: mode === "claude" || mode === "local" ? mode : "auto",
    claudeModel: str(env.CLAUDE_MODEL) ?? DEFAULT_CLAUDE_MODEL,
    claudeEffort: effort === "medium" || effort === "high" ? effort : "low",
    claudeTimeoutMs: int(env.CLAUDE_TIMEOUT_MS, 4000, 500, 20000),
    anthropicKeyPresent: Boolean(str(env.ANTHROPIC_API_KEY)),
    mentorPasscode: str(env.MENTOR_PASSCODE),
    sessionSecret: str(env.SESSION_SECRET),
    databasePath: str(env.DATABASE_PATH) ?? "./data/mentorline.db",
    callMaxSeconds,
    callWarnSeconds: Math.min(int(env.CALL_WARN_SECONDS, 30, 5, 120), callMaxSeconds - 5),
    maxTurns: int(env.MAX_TURNS, 24, 4, 100),
    maxTableNumber: int(env.MAX_TABLE_NUMBER, 300, 1, 9999),
    ttsProvider: str(env.TTS_PROVIDER),
    ttsVoice: str(env.TTS_VOICE),
    language: str(env.LANGUAGE) ?? "en-US",
    production,
    showSimulatedTickets: !production && (env.SHOW_SIMULATED_TICKETS ?? "").trim().toLowerCase() === "true",
    trustProxy: (env.TRUST_PROXY ?? "").trim().toLowerCase() === "true",
  };
}

/** Problems that disable parts of the app. Returned as text for startup logs; never contains secret values. */
export function configWarnings(c: AppConfig): string[] {
  const w: string[] = [];
  if (!c.publicBaseUrl) w.push("PUBLIC_BASE_URL is not set: Twilio routes answer 503 (signatures cannot be checked without it).");
  else if (!c.publicBaseUrl.startsWith("https://")) w.push("PUBLIC_BASE_URL must start with https:// for Twilio; Twilio routes answer 503.");
  if (!c.twilioAuthToken) w.push("TWILIO_AUTH_TOKEN is not set: Twilio routes answer 503 (signature validation is never skipped).");
  if (!c.mentorPasscode || c.mentorPasscode.length < 12) w.push("MENTOR_PASSCODE missing or shorter than 12 characters: mentor view answers 503.");
  if (!c.sessionSecret || c.sessionSecret.length < 32) w.push("SESSION_SECRET missing or shorter than 32 characters: mentor view answers 503.");
  if (c.showSimulatedTickets) w.push("SHOW_SIMULATED_TICKETS=true: simulator tickets are visible in the mentor queue (development only; ignored when NODE_ENV=production).");
  if (c.nluMode === "claude" && !c.anthropicKeyPresent) w.push("NLU_MODE=claude but ANTHROPIC_API_KEY is not set: every turn will fall back to the local parser.");
  return w;
}

export function twilioReady(c: AppConfig): boolean {
  return Boolean(c.twilioAuthToken && c.publicBaseUrl && c.publicBaseUrl.startsWith("https://"));
}

export function mentorReady(c: AppConfig): boolean {
  return Boolean(c.mentorPasscode && c.mentorPasscode.length >= 12 && c.sessionSecret && c.sessionSecret.length >= 32);
}
