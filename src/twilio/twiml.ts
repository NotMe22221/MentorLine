import type { AppConfig } from "../config.js";
import { GREETING } from "../call/speech.js";

/**
 * TwiML for the inbound call. Attribute names follow Twilio's
 * <ConversationRelay> reference (checked 2026-12-17, page modified 2026-12-04).
 *
 * STATUS: UNTESTED WITH A REAL TWILIO CALL. Unit tests check the XML only.
 */

export function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function attrs(pairs: Array<[string, string | null | undefined]>): string {
  return pairs
    .filter((p): p is [string, string] => typeof p[1] === "string" && p[1] !== "")
    .map(([k, v]) => `${k}="${xmlEscape(v)}"`)
    .join(" ");
}

export const RELAY_PATH = "/twilio/relay";
export const CONNECT_ACTION_PATH = "/twilio/connect-action";
export const VOICE_PATH = "/twilio/voice";

export function relayUrl(publicBaseUrl: string): string {
  return publicBaseUrl.replace(/^https:\/\//, "wss://") + RELAY_PATH;
}

export function connectTwiml(c: AppConfig): string {
  const base = c.publicBaseUrl!;
  const relay = attrs([
    ["url", relayUrl(base)],
    ["welcomeGreeting", GREETING],
    ["welcomeGreetingInterruptible", "any"],
    ["interruptible", "any"],
    ["language", c.language],
    ["ttsProvider", c.ttsProvider],
    ["voice", c.ttsVoice],
    // Keypad entry for the table number in a noisy hall.
    ["dtmfDetection", "true"],
    // Words the speech recogniser should expect at a hackathon help desk.
    ["hints", "table,mentor,urgent,API,webhook,deploy,GitHub,Twilio,OAuth,Docker,React,Node,Python,Wi-Fi"],
  ]);
  const action = attrs([["action", base + CONNECT_ACTION_PATH]]);
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Connect ${action}><ConversationRelay ${relay} /></Connect></Response>`;
}

/** Response to the <Connect action> callback once the ConversationRelay session is over. */
export function afterSessionTwiml(sessionStatus: string | undefined): string {
  if (sessionStatus === "failed") {
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Say>Sorry, MentorLine is having trouble right now. Please go to the help desk for a mentor. Goodbye.</Say><Hangup/></Response>`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`;
}

export function unavailableTwiml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say>Sorry, MentorLine is not set up yet. Please go to the help desk for a mentor. Goodbye.</Say><Hangup/></Response>`;
}
