import type { WebSocket } from "ws";
import type { AppConfig } from "../config.js";
import { CallSession, type Reply, type SessionEvent } from "../call/session.js";
import { callKeyFor } from "../domain/privacy.js";
import type { TicketStore } from "../domain/store.js";
import type { Clock } from "../domain/types.js";
import type { Nlu } from "../nlu/types.js";
import { InboundMessage, MAX_INBOUND_BYTES, endMessage, textMessage } from "./protocol.js";

/**
 * Handles one ConversationRelay WebSocket. Every session created here is a
 * REAL phone call (source = "phone"); the simulator never comes through this path.
 *
 * Logs carry event names, phases and a short call-key prefix only:
 * never utterances, never phone numbers, never CallSid.
 *
 * STATUS: tested locally against a fake Twilio client that speaks the
 * documented message shapes; UNTESTED WITH A REAL TWILIO CALL.
 */

export type Logger = (event: string, detail?: Record<string, unknown>) => void;

export interface RelayDeps {
  config: AppConfig;
  store: TicketStore;
  nlu: Nlu;
  clock: Clock;
  log: Logger;
  registry: SessionRegistry;
  /** How long to let Twilio finish speaking the final line before sending "end". */
  endDelayMs?: (text: string) => number;
  setupTimeoutMs?: number;
}

interface LiveCall {
  session: CallSession;
  socket: WebSocket;
}

/** Live calls by call key, so a duplicate "setup" for the same call reuses its state. */
export class SessionRegistry {
  private readonly calls = new Map<string, LiveCall>();
  get(key: string): LiveCall | undefined {
    return this.calls.get(key);
  }
  set(key: string, c: LiveCall): void {
    this.calls.set(key, c);
  }
  delete(key: string, socket: WebSocket): void {
    if (this.calls.get(key)?.socket === socket) this.calls.delete(key);
  }
  get size(): number {
    return this.calls.size;
  }
}

export function defaultEndDelayMs(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.min(12000, 800 + words * 330);
}

export function attachRelay(socket: WebSocket, deps: RelayDeps): void {
  const { config, store, nlu, clock, log, registry } = deps;
  const endDelay = deps.endDelayMs ?? defaultEndDelayMs;
  let session: CallSession | null = null;
  let callKey: string | null = null;
  let queue: Promise<void> = Promise.resolve();
  let ending = false;
  const timers: NodeJS.Timeout[] = [];
  const tag = () => (callKey ? callKey.slice(0, 8) : "pending");

  const setupTimer = setTimeout(() => {
    if (!session) {
      log("relay_no_setup", {});
      socket.close(1008, "no setup");
    }
  }, deps.setupTimeoutMs ?? 10000);
  timers.push(setupTimer);

  const send = (data: string) => {
    if (socket.readyState === socket.OPEN) socket.send(data);
  };

  const deliver = (reply: Reply | null) => {
    if (!reply || ending) return;
    if (reply.say) send(textMessage(reply.say));
    if (reply.end) {
      ending = true;
      const ticket = callKey ? store.findByCallKey(callKey) : null;
      const t = setTimeout(
        () => send(endMessage({ reason: reply.endReason ?? "end", ticketCode: ticket?.code ?? null })),
        reply.say ? endDelay(reply.say) : 0,
      );
      timers.push(t);
    }
  };

  const enqueue = (work: () => Promise<Reply | null> | Reply | null) => {
    queue = queue
      .then(async () => deliver(await work()))
      .catch((err: unknown) => {
        log("relay_turn_error", { call: tag(), error: err instanceof Error ? err.name : "unknown" });
        deliver({ say: "Sorry, something went wrong on my side. Please go to the help desk. Goodbye.", end: true, endReason: "error" });
      });
  };

  const onEvent = (e: SessionEvent) => log(`call_${e.type}`, { call: tag(), source: "phone", ...e.detail });

  socket.on("message", (raw: Buffer, isBinary: boolean) => {
    if (isBinary || raw.length > MAX_INBOUND_BYTES) {
      log("relay_bad_frame", { call: tag(), bytes: raw.length });
      return;
    }
    let msg: InboundMessage;
    try {
      const parsed = InboundMessage.safeParse(JSON.parse(raw.toString("utf8")));
      if (!parsed.success) {
        log("relay_unknown_message", { call: tag() });
        return;
      }
      msg = parsed.data;
    } catch {
      log("relay_bad_json", { call: tag() });
      return;
    }

    if (msg.type === "setup") {
      clearTimeout(setupTimer);
      callKey = callKeyFor(msg.callSid, config.sessionSecret ?? config.twilioAuthToken ?? "mentorline");
      const existing = registry.get(callKey);
      if (existing && existing.session.phase !== "ended") {
        // Duplicate setup for a call we already have (retry / reconnect): keep its state.
        session = existing.session;
        if (existing.socket !== socket && existing.socket.readyState === existing.socket.OPEN) existing.socket.close(4000, "superseded");
        log("call_duplicate_setup", { call: tag() });
      } else {
        session = new CallSession({
          source: "phone",
          callKey,
          store,
          nlu,
          clock,
          maxSeconds: config.callMaxSeconds,
          warnSeconds: config.callWarnSeconds,
          maxTurns: config.maxTurns,
          maxTableNumber: config.maxTableNumber,
          onEvent,
        });
        log("call_started", { call: tag(), source: "phone" });
      }
      registry.set(callKey, { session, socket });
      const elapsedMs = session.elapsedSeconds() * 1000;
      timers.push(setTimeout(() => enqueue(() => session!.onTimeLimit()), Math.max(0, config.callMaxSeconds * 1000 - elapsedMs)));
      return;
    }

    if (!session) {
      log("relay_message_before_setup", { call: tag(), type: msg.type });
      return;
    }
    const s = session;
    switch (msg.type) {
      case "prompt":
        if (msg.last === false) return; // partial prompt (only sent if partialPrompts is enabled)
        enqueue(() => s.onPrompt(msg.voicePrompt));
        return;
      case "interrupt":
        s.onInterrupt(msg.utteranceUntilInterrupt ?? "");
        return;
      case "dtmf":
        enqueue(() => s.onDtmf(msg.digit));
        return;
      case "error":
        log("relay_twilio_error", { call: tag(), description: (msg.description ?? "").slice(0, 200) });
        return;
      case "info":
        return;
    }
  });

  socket.on("close", (code: number) => {
    for (const t of timers) clearTimeout(t);
    if (session && callKey) {
      const wasLive = session.phase !== "ended";
      if (registry.get(callKey)?.socket === socket) {
        session.onDisconnect();
        registry.delete(callKey, socket);
      }
      log(wasLive ? "call_dropped_connection" : "call_closed", { call: tag(), code, ticket: store.findByCallKey(callKey) !== null });
    }
  });

  socket.on("error", (err: Error) => log("relay_socket_error", { call: tag(), error: err.name }));
}
