# Integration status

Last updated 2026-12-17. "Tested locally" means automated tests in this repo pass on Node 24
(`npm test`: 94 tests). Nothing below has touched a real Twilio account, a real phone line or the live
Claude API.

| Integration | Status | What is verified | What is not |
|---|---|---|---|
| Ticket logic (collect, correct, read back, confirm, one ticket, cancel, duplicate, drop, time and turn limits) | **TESTED LOCALLY** | 9 transcript scripts + unit tests through the same `CallSession` real calls use | Real speech-recognition errors and accents |
| Local parser (fallback NLU) | **TESTED LOCALLY** | Unit tests for numbers, corrections, intents | Real ASR transcripts from Twilio |
| Claude adapter (`claude-opus-5-5`, structured output, refusal fallback, 4 s timeout) | **UNTESTED: live API** | Request shape, privacy of the payload, fallback on refusal / timeout / error / bad schema, using a fake client | A real API call, real latency on a phone turn, `fallbacks: "default"` accepted by the live API, structured-output schema accepted |
| Twilio voice webhook `POST /twilio/voice` | **UNTESTED: real Twilio** | TwiML shape, signature validation with locally generated signatures, 403/503 paths | Twilio actually requesting it and accepting the TwiML |
| `<ConversationRelay>` TwiML attributes | **UNTESTED: real Twilio** | Attribute names match Twilio's reference (page modified 2026-12-04) | That this exact combination (dtmfDetection, hints, interruptible, welcomeGreetingInterruptible) behaves as expected on a call |
| ConversationRelay WebSocket `wss://…/twilio/relay` | **UNTESTED: real Twilio** | A local fake Twilio client sends the documented `setup` / `prompt` / `interrupt` / `dtmf` / `error` messages and receives `text` / `end` | Real Twilio handshake over WSS/TLS, real message timing |
| WebSocket handshake signature | **UNTESTED: real Twilio** | Accepts a signature over either the `wss://` or `https://` form of our URL; rejects missing or forged ones before upgrade | Which form Twilio actually signs (Twilio's docs do not say). If real calls get 403, see the checklist |
| `<Connect action>` callback | **UNTESTED: real Twilio** | Signed, recorded once (duplicate callbacks ignored), `<Say>` on `failed` | Real parameter set (we read `CallSid`, `SessionId`, `SessionStatus`, `SessionDuration`, `ErrorCode` from Twilio's documented example) |
| Ending a call with `end` after the goodbye | **UNTESTED: real Twilio** | `end` is sent after an estimated speaking delay | Whether the delay is long enough that the goodbye isn't cut off |
| Interruption behaviour | **PARTLY TESTED** | Read-back interrupt forces a recap before a yes counts | How Twilio reports `utteranceUntilInterrupt` on real calls |
| Keypad (DTMF) table entry | **UNTESTED: real Twilio** | Digits + `#` handled locally | Real DTMF events |
| HTTPS + WSS hosting | **UNTESTED** | Production build (`NODE_ENV=production`) on a fresh database ran a signed end-to-end call on localhost over real HTTP and WebSocket connections: empty queue at start, 403 unsigned, correction, one phone ticket, claim, resolve | Any real host, TLS, proxy WebSocket upgrade |
| Mentor view (login, live queue, claim, resolve) | **TESTED LOCALLY** | API tests + a manual browser check on localhost; production hides simulator tickets (tested) | Several mentors at once over the internet; `Secure` cookie behind your host's proxy |
| **Phone access for judges** | **UNTESTED / NOT SET UP** | Nothing. No number has been bought and no account exists | A number judges can call, kept working through Feb 16, 2027 (see the cost note in SETUP_HOSTING.md) |
| Voice (TTS provider and voice) | **UNTESTED** | Defaults left to Twilio (`TTS_PROVIDER`/`TTS_VOICE` optional) | How it sounds |

When you test one of these for real, change its row and note the date and result.
