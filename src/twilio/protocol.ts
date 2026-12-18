import { z } from "zod";

/**
 * ConversationRelay WebSocket messages, from Twilio's "WebSocket messages"
 * reference (checked 2026-12-17, page modified 2026-11-18).
 * Inbound schemas are permissive (passthrough) so new Twilio fields don't break calls.
 */

export const SetupMessage = z
  .object({
    type: z.literal("setup"),
    sessionId: z.string(),
    callSid: z.string(),
    // from, to, callerName, forwardedFrom also arrive. MentorLine reads none of them.
  })
  .passthrough();

export const PromptMessage = z
  .object({
    type: z.literal("prompt"),
    voicePrompt: z.string(),
    lang: z.string().optional(),
    last: z.boolean().optional(),
  })
  .passthrough();

export const InterruptMessage = z
  .object({
    type: z.literal("interrupt"),
    utteranceUntilInterrupt: z.string().optional(),
    durationUntilInterruptMs: z.number().optional(),
  })
  .passthrough();

export const DtmfMessage = z.object({ type: z.literal("dtmf"), digit: z.string() }).passthrough();
export const ErrorMessage = z.object({ type: z.literal("error"), description: z.string().optional() }).passthrough();
export const InfoMessage = z.object({ type: z.literal("info") }).passthrough();

export const InboundMessage = z.discriminatedUnion("type", [
  SetupMessage,
  PromptMessage,
  InterruptMessage,
  DtmfMessage,
  ErrorMessage,
  InfoMessage,
]);
export type InboundMessage = z.infer<typeof InboundMessage>;

/** Server -> Twilio: speak text. */
export function textMessage(token: string, last = true): string {
  return JSON.stringify({ type: "text", token, last, interruptible: true });
}

/** Server -> Twilio: end the session. handoffData must be a string; we send JSON with no personal data. */
export function endMessage(handoff: Record<string, string | null>): string {
  return JSON.stringify({ type: "end", handoffData: JSON.stringify(handoff) });
}

export const MAX_INBOUND_BYTES = 64 * 1024;
