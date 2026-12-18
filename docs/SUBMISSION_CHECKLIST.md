# Submission checklist (official rules → proof)

Every requirement below comes from the official rules at <https://twilio.devpost.com/rules>, re-read on
**2026-12-17** (Section 4 was last updated Dec 7, 2026). The rules can change; re-read them before
submitting.

Status key: **DONE** = done and checked in this repo · **YOU** = only you can do it · **UNVERIFIED** = built
but not proven on real infrastructure yet.

## Dates

| Requirement | Status | Proof / next step |
|---|---|---|
| Built during the Submission Period (Dec 1, 2026 9 AM PT – Jan 25, 2027 5 PM PT) | DONE | First commit dated 2026-12-17; [AI_USE_LOG.md](../AI_USE_LOG.md). New project, so no "significantly modified" explanation is needed |
| Request the $25 Twilio promo code (ConversationRelay is **not available on trial accounts**) | **YOU** | Form deadline **Jan 22, 2027, 12:00 PM PT (2:00 PM Central)**. ~3 business days to process, **no fulfillment Dec 23 – Jan 4**. Code expires Jan 25, 2027, 5 PM PT |
| Submit on Devpost | **YOU** | By **Jan 25, 2027, 5:00 PM PT (7:00 PM Central)**. After that the submission can't be changed |
| Keep the project testable, free, until judging ends | **YOU** | Through **Feb 16, 2027, 5 PM PT**. The promo code expires Jan 25, so Jan 25 – Feb 16 may need your own funds ([SETUP_HOSTING.md](SETUP_HOSTING.md) cost note) |

## Eligibility

| Requirement | Status | Proof / next step |
|---|---|---|
| Age of majority, eligible country, not a sponsor/Devpost/judge affiliate | **YOU** | Only you can confirm this |
| No financial or preferential support from Twilio or Devpost | **YOU** | Confirm |
| Registered on the hackathon page | **YOU** | "Join hackathon" on twilio.devpost.com (also required for the promo code) |

## Project requirements

| Requirement | Status | Proof / next step |
|---|---|---|
| Real-time interactive Voice AI agent using ConversationRelay (or Agent Connect / Media Streams / SIP) | DONE in code · UNVERIFIED live | [src/twilio/twiml.ts](../src/twilio/twiml.ts) returns `<Connect><ConversationRelay>`; [src/twilio/relay.ts](../src/twilio/relay.ts) speaks the documented protocol. Tested with a fake Twilio client only |
| Track 1: voice-first agent / phone hotline connecting an AI orchestrator to a Twilio number | DONE in code · UNVERIFIED live | Claude adapter [src/nlu/claudeNlu.ts](../src/nlu/claudeNlu.ts) (never called live yet) + call logic [src/call/session.ts](../src/call/session.ts) |
| Installs and runs consistently on its intended platform | DONE locally · UNVERIFIED hosted | `npm ci`, `npm run build`, `npm test` (91 tests), `npm start` all pass locally; production build also ran a signed local end-to-end call. Not yet run on a public host |
| Functions as shown in the video and described in the text | **YOU** | Record the video from a real working call; describe only what works ([VIDEO_SCRIPT.md](VIDEO_SCRIPT.md)) |
| **A phone number to dial** (or an outbound-call trigger) | **YOU** · UNVERIFIED | No number bought yet. MentorLine is inbound-only by design (no outbound trigger exists) |
| Authorized to use third-party SDKs/APIs | **YOU** | Twilio (Terms of Service, AI/ML addendum), Anthropic API (your Console account terms), npm packages (all open-source, listed in `package-lock.json`) |

## Submission requirements

| Requirement | Status | Proof / next step |
|---|---|---|
| Public repo on GitHub, GitLab or Bitbucket with all source, assets and instructions | DONE | <https://github.com/NotMe22221/MentorLine> (public, pushed 2026-12-17). Re-run [PUBLIC_REPO_CHECKLIST.md](PUBLIC_REPO_CHECKLIST.md) before each later push |
| Open-source license file, detected and shown in the repo's About section | DONE | [LICENSE](../LICENSE) is MIT; GitHub detects it as "MIT License" |
| Text description of features and functionality | **YOU** | Draft in [DEVPOST_DESCRIPTION.md](DEVPOST_DESCRIPTION.md). Trim it to what the real calls show, then paste it into the form |
| Demo video under 3 minutes, public on YouTube, showing the project working on its intended device | **YOU** | [VIDEO_SCRIPT.md](VIDEO_SCRIPT.md) (90 s, opens with a live correction on a real call). Not recorded |
| No third-party trademarks, copyrighted music or material without permission in the video | **YOU** | Use no music or royalty-free music you have rights to. Don't show other products' logos |
| Include the phone number used in the project | **YOU** | Add it to the submission form once bought and tested |
| Testing access for judges (phone number) | **YOU** · UNVERIFIED | Phone access for judges is **not set up**. If you also share the mentor view, put a judge-only passcode in the testing instructions (private site → login details required) |
| English materials | DONE | All docs and spoken text are English |
| Architecture diagram (optional) | DONE | [ARCHITECTURE.md](ARCHITECTURE.md) (Mermaid) |
| Original work, owned by you, no IP violations | DONE (checked) · **YOU** (confirm) | No copied assets, images, fonts or music in the repo. Dependencies are open-source npm packages. AI assistance is disclosed in [AI_USE_LOG.md](../AI_USE_LOG.md) |

## Judging criteria (what the video and description should show)

| Criterion | Where MentorLine shows it |
|---|---|
| Technological implementation (ConversationRelay, interruptions, latency, AI) | Interruption handling, keypad fallback, 4-second Claude timeout with local fallback, signed WebSocket |
| Design (natural call, turn-taking, errors) | Read-back with live correction, recap after an interrupted read-back, polite time-limit and error endings |
| Potential impact | Hackathon participants get a mentor without leaving their table; mentors get a sorted live queue |
| Innovation | Confirmation-gated ticketing with AI labelling but code-controlled decisions |
| Presentation | The video must show a live call end to end and say how Twilio powers it |

## Checks run for this review (2026-12-17)

- `npm run build`, `npx tsc -p tsconfig.test.json`, `npm test` (91 passed), `npm run sim` (9 scripts passed).
- Built server with `NODE_ENV=production` on a fresh database: queue empty at start; unsigned voice webhook
  → 403; signed webhook → ConversationRelay TwiML; signed WebSocket call with a live correction → one
  **phone** ticket; claim and resolve worked; a simulator ticket written to the same database stayed hidden;
  the server log held no utterances, phone numbers or call IDs. All values were generated locally and
  nothing contacted Twilio or Anthropic.
- Secret scan: no keys, tokens or `.env` files in the repo.

## Could not verify

- Any real Twilio call, ConversationRelay session, speech recognition or voice quality.
- Whether Twilio signs the WebSocket handshake on the `wss://` or `https://` URL (both accepted).
- Live Claude API behaviour, latency and refusal fallback.
- Hosting: TLS, WebSocket upgrades through a real proxy, the `Secure` cookie behind it, persistence.
- That the promo code will be granted (the rules say requests aren't guaranteed).
- Judging-period cost after the promo code expires.
