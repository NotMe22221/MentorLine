# Architecture

```mermaid
flowchart LR
  caller([Caller's phone]) -- PSTN --> tw[Twilio number]
  tw -- "POST /twilio/voice (X-Twilio-Signature)" --> web[MentorLine server<br/>Fastify, Node 22+]
  web -- "TwiML: Connect + ConversationRelay" --> tw
  tw <-- "wss://…/twilio/relay<br/>setup · prompt · interrupt · dtmf ⇄ text · end" --> relay[Relay handler]
  relay --> sess[CallSession<br/>state machine]
  sess -- "utterance + collected fields only" --> nlu{NLU}
  nlu -- "structured output" --> claude[(Claude API<br/>claude-opus-5-5)]
  nlu -. "timeout / refusal / error" .-> local[Local parser]
  sess -- "confirmed request only" --> db[(SQLite<br/>tickets, call ends)]
  db -- change events --> sse[SSE stream]
  sse --> mentor([Mentor view<br/>passcode + cookie])
  mentor -- "claim / resolve" --> db
  tw -- "POST /twilio/connect-action" --> web
  sim([Transcript simulator]) -- "source = simulated" --> sess
```

## Call states

```
collecting ──all fields──▶ confirming ──yes──▶ (open ticket for this table?) ──no──▶ ticket created ▶ done ──bye──▶ end
    ▲  │                     │  ▲ correction                    │ yes
    │  └──cancel──▶ end      │  └──────────┘                    ▼
    │                        └──cancel──▶ end            duplicate_check ──keep──▶ end
    │                                                           └──new──▶ ticket created
 done ──cancel──▶ confirm_cancel ──yes──▶ ticket cancelled ▶ end
```

Time limit, turn limit, dropped connection and errors end the call from any state; only the
`confirming → ticket` path writes a ticket.

## Files

| Path | Role |
|---|---|
| `src/call/session.ts` | Transport-independent call logic (used by real calls and the simulator) |
| `src/call/speech.ts` | Every sentence the caller hears |
| `src/nlu/claudeNlu.ts` | Server-side Claude adapter (structured output, refusal fallback, timeout) |
| `src/nlu/localNlu.ts` | Offline parser, used for the simulator, tests and as the fallback |
| `src/twilio/*` | TwiML, signature validation, ConversationRelay message schemas, WebSocket handler |
| `src/domain/store.ts` | SQLite tickets, idempotent creation, claim/resolve/cancel transitions |
| `src/mentor/*`, `public/*` | Mentor login, live queue (SSE), claim/resolve |
| `src/sim/*`, `sim/transcripts/*` | Transcript simulator and scripted scenarios |
