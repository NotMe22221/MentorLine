import Fastify, { type FastifyInstance } from "fastify";
import formbody from "@fastify/formbody";
import websocket from "@fastify/websocket";
import { twilioReady, type AppConfig } from "./config.js";
import { callKeyFor } from "./domain/privacy.js";
import type { TicketStore } from "./domain/store.js";
import type { Clock } from "./domain/types.js";
import { registerMentorRoutes } from "./mentor/routes.js";
import type { Nlu } from "./nlu/types.js";
import { SessionRegistry, attachRelay, type Logger } from "./twilio/relay.js";
import { formParams, validHttpSignature, validWebsocketSignature } from "./twilio/signature.js";
import {
  CONNECT_ACTION_PATH,
  RELAY_PATH,
  VOICE_PATH,
  afterSessionTwiml,
  connectTwiml,
  unavailableTwiml,
} from "./twilio/twiml.js";

export interface AppDeps {
  config: AppConfig;
  store: TicketStore;
  nlu: Nlu;
  clock: Clock;
  logger?: boolean;
  endDelayMs?: (text: string) => number;
}

export async function buildApp(deps: AppDeps): Promise<{ app: FastifyInstance; registry: SessionRegistry }> {
  const { config, store, nlu, clock } = deps;
  const app = Fastify({
    logger: deps.logger === false ? false : { redact: ["req.headers.cookie", 'req.headers["x-twilio-signature"]'] },
    bodyLimit: 64 * 1024,
    // Only trust X-Forwarded-For when deployed behind a proxy you control (TRUST_PROXY=true).
    trustProxy: config.trustProxy,
  });
  await app.register(formbody);
  await app.register(websocket, { options: { maxPayload: 64 * 1024 } });

  const log: Logger = (event, detail) => app.log.info({ event, ...detail }, event);
  const registry = new SessionRegistry();

  app.addHook("onSend", async (_req, reply, payload) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("x-frame-options", "DENY");
    reply.header("referrer-policy", "no-referrer");
    reply.header(
      "content-security-policy",
      "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    );
    return payload;
  });

  app.get("/health", async () => ({ ok: true, twilioConfigured: twilioReady(config), liveCalls: registry.size }));
  app.get("/", async (_req, reply) => reply.redirect("/mentor"));

  // --- Twilio: incoming call webhook ------------------------------------------------
  app.post(VOICE_PATH, async (req, reply) => {
    reply.type("text/xml");
    if (!twilioReady(config)) return reply.code(503).send(unavailableTwiml());
    const sig = req.headers["x-twilio-signature"];
    const ok = validHttpSignature(config.twilioAuthToken!, typeof sig === "string" ? sig : undefined, config.publicBaseUrl! + req.url, formParams(req.body));
    if (!ok) {
      log("twilio_bad_signature", { path: VOICE_PATH });
      return reply.code(403).send("<Response/>");
    }
    // We deliberately do not read From / Caller / CallerName from the body.
    log("twilio_incoming_call", {});
    return reply.send(connectTwiml(config));
  });

  // --- Twilio: <Connect action> callback after the ConversationRelay session ends ----
  app.post(CONNECT_ACTION_PATH, async (req, reply) => {
    reply.type("text/xml");
    if (!twilioReady(config)) return reply.code(503).send("<Response/>");
    const params = formParams(req.body);
    const sig = req.headers["x-twilio-signature"];
    if (!validHttpSignature(config.twilioAuthToken!, typeof sig === "string" ? sig : undefined, config.publicBaseUrl! + req.url, params)) {
      log("twilio_bad_signature", { path: CONNECT_ACTION_PATH });
      return reply.code(403).send("<Response/>");
    }
    const secret = config.sessionSecret ?? config.twilioAuthToken!;
    const callKey = callKeyFor(params.CallSid ?? "unknown", secret);
    const first = store.recordCallEnd({
      callKey,
      sessionKey: callKeyFor(params.SessionId ?? "none", secret),
      status: params.SessionStatus ?? "unknown",
      durationSec: params.SessionDuration ? Number.parseInt(params.SessionDuration, 10) || null : null,
      errorCode: params.ErrorCode ?? null,
    });
    log(first ? "twilio_session_ended" : "twilio_duplicate_callback", {
      call: callKey.slice(0, 8),
      status: params.SessionStatus ?? "unknown",
      errorCode: params.ErrorCode ?? null,
    });
    return reply.send(afterSessionTwiml(params.SessionStatus));
  });

  // --- Twilio: ConversationRelay WebSocket ------------------------------------------
  app.get(
    RELAY_PATH,
    {
      websocket: true,
      // Runs before the upgrade: unsigned or forged handshakes never get a socket.
      preValidation: async (req, reply) => {
        if (!twilioReady(config)) return reply.code(503).send();
        const sig = req.headers["x-twilio-signature"];
        if (!validWebsocketSignature(config.twilioAuthToken!, typeof sig === "string" ? sig : undefined, config.publicBaseUrl!, req.url)) {
          log("twilio_bad_signature", { path: RELAY_PATH });
          return reply.code(403).send();
        }
      },
    },
    (socket) => attachRelay(socket, { config, store, nlu, clock, log, registry, endDelayMs: deps.endDelayMs }),
  );

  registerMentorRoutes(app, { config, store, clock });
  return { app, registry };
}
