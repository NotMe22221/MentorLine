# Setup: HTTPS + WSS hosting and Twilio

**Status: UNTESTED.** Nothing here has been run against a real host or Twilio account yet. These steps
are for you to do; MentorLine's code never creates accounts, buys numbers or makes calls.

## 0. Before Dec 23: request the Twilio promo code

ConversationRelay is **not available on Twilio trial accounts** (official rules, section 4). Registered
entrants can request **one $25 promo code**:

- Deadline: **Jan 22, 2027, 2:00 PM Central** (12:00 PM Pacific).
- Processing takes about 3 business days, and **nothing is fulfilled Dec 23 – Jan 4**.
  Requesting before Dec 23 is the only way to have it before January.
- The code expires **Jan 25, 2027, 5:00 PM Pacific**. Apply it when you upgrade the trial account, or via
  Billing > Add Funds > Promo Code on an upgraded account. Use it only for this hackathon project.

**Cost note for judging:** the rules say judges must be able to call the number until the Judging Period
ends (Feb 16, 2027). The promo code expires Jan 25. Keeping the number and ConversationRelay usage running
from Jan 25 to Feb 16 may need your own funds. Check Twilio's current prices before you commit.
`CALL_MAX_SECONDS` caps the length of each call.

## 1. What the host must provide

- Node.js **22.13+** (uses `node:sqlite`; no native build step).
- A **long-running process** that holds WebSocket connections for the whole call (up to `CALL_MAX_SECONDS`).
- **Public HTTPS** with WebSocket upgrade allowed on the same host, so `wss://<host>/twilio/relay` works.
- A **persistent disk** for `DATABASE_PATH`, or tickets vanish on restart.
- The proxy must pass the path and query through unchanged, because signatures are computed on
  `PUBLIC_BASE_URL + path`.

Any VPS, container host or PaaS with these four properties works. Serverless platforms that don't keep a
WebSocket open for minutes, or that have no persistent disk, are a poor fit unless you swap SQLite for a
hosted database.

### Option A: your laptop + a tunnel (development and first test calls)

1. `npm run build`, then `npm start`.
2. Start an HTTPS tunnel to port 3000 (for example ngrok or Cloudflare Tunnel). It gives you a
   `https://<random>.<tunnel-domain>` URL; WebSocket upgrades go through the same hostname as `wss://`.
3. Put that URL in `PUBLIC_BASE_URL` and restart. Free tunnel URLs often change on every start, so update
   both `PUBLIC_BASE_URL` and the Twilio webhook each time.

### Option B: a small always-on host (for judges)

1. Deploy the repo; build with `npm ci && npm run build`, start with `npm start`.
2. Mount a persistent volume and point `DATABASE_PATH` at it (e.g. `/data/mentorline.db`).
3. Set the environment variables from `.env.example` in the host's **secret settings**, not in the repo.
4. Use the host's HTTPS domain as `PUBLIC_BASE_URL`.
5. Check `https://<host>/health` returns `{"ok":true,"twilioConfigured":true,...}`.

## 2. Environment variables

Copy `.env.example`. The required values for real calls:

| Variable | Where it comes from |
|---|---|
| `PUBLIC_BASE_URL` | Your HTTPS origin, no trailing slash |
| `TWILIO_AUTH_TOKEN` | Twilio Console, Account, API keys & tokens. Used only to verify signatures |
| `MENTOR_PASSCODE` | You choose: 12+ characters, shared with mentors in person |
| `SESSION_SECRET` | 32+ random characters: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `ANTHROPIC_API_KEY` | Claude Console API key, set as a host secret. Leave empty to use the local parser only |
| `NODE_ENV` | `production`. Simulator tickets are then never shown, and the simulator can't write to a database file |
| `TRUST_PROXY` | `true` behind your host's HTTPS proxy or a tunnel, so the login rate limit sees real client addresses; `false` if the server faces the internet directly |

The server reads `.env` from its working folder at startup (or the file named by `ENV_FILE`). Variables
set in the host's settings take priority over the file. The startup log line `MentorLine starting` shows
`"production":true` and which env file was used.

**The queue starts empty.** There is no sample data and no seed step. Tickets appear only after a caller
confirms on a real call.

**Claude on your own machine:** you can skip the key and run `ant auth login` (browser sign-in to a Claude
Console account), then set `NLU_MODE=claude`, since auto mode looks for `ANTHROPIC_API_KEY`. Or set
`ANTHROPIC_API_KEY` instead. If Claude Code warns that its own `/login` is expiring or has ended, run
`/login` first. Otherwise Claude Code can switch to the `ant` sign-in without asking, which sends the
conversation to that Console organization and bills it there. A deployed host needs the API key.

## 3. Twilio console (after the promo code is applied)

1. **Accept the AI/ML addendum:** Console > Communications > Voice > Settings > Privacy & Security. Accept the
   "predictive and generative AI/ML features addendum" and click Save. ConversationRelay needs it.
2. **Phone number:** you need one Voice-capable number. Buying one is your decision and costs money.
3. **Configure the number:** Phone Numbers > Manage > Active numbers > your number > Voice configuration:
   - A call comes in: **Webhook**, `https://<host>/twilio/voice`, **HTTP POST**.
   - Primary handler fails (optional): a TwiML Bin that says the line is down and to go to the help desk.
4. Do **not** configure any outbound calling. MentorLine is inbound only.

The voice webhook returns:

```xml
<Response>
  <Connect action="https://<host>/twilio/connect-action">
    <ConversationRelay url="wss://<host>/twilio/relay" welcomeGreeting="Hi, this is MentorLine, an automated AI assistant…"
      welcomeGreetingInterruptible="any" interruptible="any" language="en-US" dtmfDetection="true" hints="…" />
  </Connect>
</Response>
```

## 4. Choose the phone voice (affects the "fitting voice" judging criterion)

ConversationRelay speaks MentorLine's replies with the text-to-speech provider and voice in the TwiML.
Leave `TTS_PROVIDER` and `TTS_VOICE` empty for Twilio's default, or set them to a provider and voice from
Twilio's current ConversationRelay voice list (for example an ElevenLabs voice). Pick by ear on a real
call: a calm, clear voice that reads numbers and ticket codes well. **UNTESTED:** no voice has been tried
on a real call yet. Changing the voice may change Twilio's per-minute price; check before judging.

## 5. Smoke test

Then follow [REAL_CALL_TEST_CHECKLIST.md](REAL_CALL_TEST_CHECKLIST.md).

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Twilio debugger shows 403 on `/twilio/voice` | `PUBLIC_BASE_URL` doesn't exactly match the URL in the Twilio console (scheme, host, trailing slash), or the wrong auth token |
| Call connects, then says an application error / hangs up; log shows `twilio_bad_signature` on `/twilio/relay` | The handshake signature didn't match either URL form. Check the proxy doesn't rewrite the path. Report the case in INTEGRATION_STATUS.md |
| Log shows `relay_no_setup` | The proxy accepted the upgrade but Twilio sent nothing for 10 s. Check WebSocket support on the host |
| `twilio_session_ended` with status `failed`, error 39001 | Twilio couldn't reach the WebSocket server |
| Long pauses before each reply | Claude latency. Try a lower `CLAUDE_TIMEOUT_MS`, `NLU_MODE=local`, or another model id |
| 503 on `/mentor` | `MENTOR_PASSCODE` under 12 or `SESSION_SECRET` under 32 characters |
