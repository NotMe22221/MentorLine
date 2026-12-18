# MentorLine

**An inbound phone line that routes hackathon help requests to volunteer mentors.**
Built for the [Twilio Voice AI Hackathon](https://twilio.devpost.com/), Track 1 (The Voice AI Agent).

A participant calls the MentorLine number. An AI assistant says up front that it is AI, then asks for the
table number, the issue and how urgent it is. The caller can correct anything ("no wait, not twelve, it's
table twenty-one"). MentorLine reads the request back, and only after the caller says yes does it create
**one** ticket and read out a short code like "Mike 4 7 2". Mentors see the queue live in a protected web
page, claim a ticket and resolve it. The queue starts empty and fills only from real calls.

> **Status (2026-12-17):** the ticket logic, the simulator, the Twilio webhook/WebSocket code and the mentor
> view pass **91 local tests**, and the production build ran a signed end-to-end call on localhost. **No real phone call has been made yet**, and the Claude adapter has not
> called the live API (no keys exist yet). Every untested integration is listed in
> [docs/INTEGRATION_STATUS.md](docs/INTEGRATION_STATUS.md).

## Key dates (hackathon rules, read 2026-12-17)

| What | When |
|---|---|
| **Request the $25 Twilio promo code** (ConversationRelay needs it; it is **not available on trial accounts**) | **By Jan 22, 2027, 2:00 PM Central** (12:00 PM Pacific). Allow 3 business days. **No fulfillment Dec 23 – Jan 4**, so request before Dec 23 if you can. |
| Promo codes expire | Jan 25, 2027, 5:00 PM Pacific (7:00 PM Central) |
| Submission deadline | **Jan 25, 2027, 7:00 PM Central** |
| Judging (the phone number must keep working for judges) | Feb 4 – Feb 16, 2027 |

## How it works

```
 Caller ──PSTN──▶ Twilio number ──POST /twilio/voice (signed)──▶ MentorLine (Fastify, Node 22+)
                       │                                              │ returns <Connect><ConversationRelay>
                       ◀──────────────────────── TwiML ───────────────┘
                       │
   Twilio speech-to-text / text-to-speech
                       │  wss://…/twilio/relay  (signed handshake; JSON: setup, prompt, interrupt, dtmf)
                       ▼
               CallSession state machine ──▶ NLU: Claude adapter (server-side) ─┐ fallback on timeout /
               (collect → read back →        or local parser ◀──────────────────┘ refusal / error
                confirm → one ticket)
                       │
                    SQLite (tickets, call-end records) ──events──▶ Mentor view (passcode, SSE live queue)
```

- **Claude labels, code decides.** Claude only turns each utterance into `{intent, table, issue, urgency}`
  (structured output, `claude-opus-5-5` at low effort by default). The state machine decides what to say,
  and a ticket can only be created from the confirmation step. If Claude is slow (4 s), refuses or errors,
  the local parser answers instead, so a slow AI turn adds at most about 4 seconds.
- **What the caller hears is fixed text** in [src/call/speech.ts](src/call/speech.ts): the AI disclosure, the
  read-back and the ticket code are always exact.
- **One codebase for real and simulated calls.** The Twilio WebSocket handler and the transcript simulator
  drive the same `CallSession`. Tickets carry `source = phone | simulated`. The simulator is a developer
  and test tool: its output is tagged `[SIMULATED CALL …]`, and **its tickets never appear in the
  production queue** (see below).

### Behaviour covered by tests

| Situation | What MentorLine does |
|---|---|
| Correction at any time | Updates the field and reads the whole request back again |
| Interruption | Twilio stops speaking (`interruptible="any"`). If the caller talked over the read-back, a "yes" first gets a short recap, then a second yes is needed |
| Cancellation before confirming | Ends the call; nothing reaches the queue |
| Cancellation after the ticket | Asks to confirm, then cancels that ticket (only the call that created it can) |
| Duplicate callbacks | One ticket per call (unique hashed call key); repeated `setup` reuses the call state; `<Connect action>` callbacks are recorded once; an open ticket for the same table triggers "keep that one, or create a new one?" |
| Dropped call | Anything not confirmed is discarded; a confirmed ticket stays |
| Noisy hall | Keypad entry for the table number (`dtmfDetection`), keypad hint after three unclear turns |
| Time limit | Warning 30 s before `CALL_MAX_SECONDS` (default 180), then a polite end; also a turn limit |
| Errors | Claude failures fall back locally; database failures apologise and point to the help desk; a failed ConversationRelay session gets a `<Say>` from the action URL |

## Quick start (local, no keys needed)

Requires Node.js 22.13 or later (uses the built-in `node:sqlite`).

```powershell
npm install
npm test
```

```powershell
npm run sim
```

`npm run sim` plays every script in [sim/transcripts](sim/transcripts) through the call logic, in memory,
and prints the dialogue. To type the caller's lines yourself:

```powershell
npm run sim -- --interactive
```

### No sample data

MentorLine ships with **no sample or demo tickets**. A fresh database gives an empty queue that says so,
and tickets come only from confirmed phone calls. The scripted conversations in `sim/transcripts` and the
values in `test/` are test inputs; they never reach a running server's queue.

The simulator stays a development tool:

- By default it uses an in-memory database that is thrown away when it exits.
- `--db <file>` writes **SIMULATED** tickets to a file for local UI work. The mentor view hides them unless
  you start a **non-production** server with `SHOW_SIMULATED_TICKETS=true`.
- With `NODE_ENV=production`, the simulator refuses `--db` and the server ignores
  `SHOW_SIMULATED_TICKETS`, so simulated tickets can't appear in the production queue.

### Run the server

Copy `.env.example` to `.env` (the server reads it at startup; variables set by your host take priority),
fill in the mentor values, then `npm run build` and `npm start` (or `npm run dev`). Without
`TWILIO_AUTH_TOKEN` and an `https://` `PUBLIC_BASE_URL`, the Twilio routes answer 503: signature checks are
never skipped. Hosting for real calls: [docs/SETUP_HOSTING.md](docs/SETUP_HOSTING.md).

## Security and privacy

- `X-Twilio-Signature` is validated on the voice webhook, the `<Connect action>` callback and the
  WebSocket handshake (before the upgrade), against the configured public URL, with the official
  `twilio` helper.
- The `twilio` package is used **only** for signature validation. There is no Twilio REST client, so the
  code cannot place outbound calls, send messages or buy numbers (a test enforces this).
- Keys live only in server environment variables. The browser gets no secrets (tested).
- Mentor view: shared passcode → signed `HttpOnly; SameSite=Strict; Secure` cookie, login rate limits
  (per address and overall), a
  custom header on every state-changing request, strict CSP with no inline script, all text rendered with
  `textContent`.
- **Not stored:** audio (MentorLine never receives audio), caller phone numbers (`From` is never read),
  raw transcripts (each utterance exists only for one turn), CallSid (only a keyed hash).
  **Stored:** ticket code, table, a short scrubbed issue summary (phone numbers, emails and links removed),
  urgency, status, mentor display name, timestamps, and call-end status codes.
- Logs carry event names and a short hash prefix, never what the caller said.
- Claude receives only the current utterance, the fields collected so far and the assistant's last line.
- No sample data ships with the app. Test inputs live only in `test/` and `sim/transcripts/`.

## Claude models

Default `CLAUDE_MODEL=claude-opus-5-5` (current default id per the claude-api skill, cached 2026-11-03),
with `output_config.effort = "low"` to keep turns short, structured output, and server-side refusal
fallback (`fallbacks: "default"`). Other current ids: `claude-sonnet-5-5`, `claude-haiku-5-5`,
`claude-fable-5-2`. Pick based on your own latency tests on a real call.

## Docs

- [docs/SUBMISSION_CHECKLIST.md](docs/SUBMISSION_CHECKLIST.md): every rule requirement and its proof
- [docs/INTEGRATION_STATUS.md](docs/INTEGRATION_STATUS.md): what is tested, what is not
- [docs/KEY_FUNCTIONS.md](docs/KEY_FUNCTIONS.md): the three most important functions, in plain English
- [docs/SETUP_HOSTING.md](docs/SETUP_HOSTING.md): HTTPS + WSS hosting and Twilio console setup
- [docs/REAL_CALL_TEST_CHECKLIST.md](docs/REAL_CALL_TEST_CHECKLIST.md): first real calls, step by step
- [docs/PUBLIC_REPO_CHECKLIST.md](docs/PUBLIC_REPO_CHECKLIST.md): before making the repo public
- [docs/VIDEO_SCRIPT.md](docs/VIDEO_SCRIPT.md): 90-second demo video draft
- [docs/DEVPOST_DESCRIPTION.md](docs/DEVPOST_DESCRIPTION.md): Devpost project description draft
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): optional architecture write-up for the submission
- [AI_USE_LOG.md](AI_USE_LOG.md): how AI was used to build this

## License

[MIT](LICENSE)
