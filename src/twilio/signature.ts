import twilio from "twilio";

/**
 * X-Twilio-Signature checks, using the official twilio helper
 * (HMAC-SHA1 of the full URL plus sorted POST params, keyed with the auth token).
 * The twilio package is used ONLY for this validation. No REST client is
 * created anywhere in MentorLine, so it cannot place calls or buy numbers.
 *
 * WebSocket handshake: Twilio's ConversationRelay onboarding page says the
 * handshake carries X-Twilio-Signature, validated with "the request URL", but
 * does not say whether the signed URL uses wss:// or https://. We accept
 * either form of OUR configured public URL (never the Host header).
 * STATUS: UNTESTED AGAINST REAL TWILIO. Tests use signatures generated locally.
 */

export function validHttpSignature(
  authToken: string,
  signature: string | undefined,
  url: string,
  params: Record<string, string>,
): boolean {
  if (!signature) return false;
  try {
    return twilio.validateRequest(authToken, signature, url, params);
  } catch {
    return false;
  }
}

export function websocketUrlCandidates(publicBaseUrl: string, pathAndQuery: string): string[] {
  const https = publicBaseUrl + pathAndQuery;
  const wss = https.replace(/^https:\/\//, "wss://");
  return [wss, https];
}

export function validWebsocketSignature(
  authToken: string,
  signature: string | undefined,
  publicBaseUrl: string,
  pathAndQuery: string,
): boolean {
  if (!signature) return false;
  return websocketUrlCandidates(publicBaseUrl, pathAndQuery).some((url) => validHttpSignature(authToken, signature, url, {}));
}

/** Converts a parsed form body to the string map the validator expects. */
export function formParams(body: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (body && typeof body === "object") {
    for (const [k, v] of Object.entries(body as Record<string, unknown>)) {
      if (typeof v === "string") out[k] = v;
      else if (Array.isArray(v) && typeof v[0] === "string") out[k] = v[0];
    }
  }
  return out;
}
