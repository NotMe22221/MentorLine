# AI use log

MentorLine uses AI in two ways: in the product (Claude labels what callers say) and in building it
(Claude Code wrote most of the code and docs with the developer directing). This log covers the second.

| Date | Tool | What it did | Human review needed |
|---|---|---|---|
| 2026-12-17 | Claude Code (Claude Opus 5.5) | Read the official rules and brief on Devpost (submission period opened Dec 1, 2026, so building now is allowed) and Twilio's ConversationRelay docs (TwiML reference, WebSocket messages, onboarding, `<Connect action>` payload) before coding | Re-check the rules page for updates before submitting |
| 2026-12-17 | Claude Code | Took current Claude model ids and API usage (structured output, effort, refusal fallback) from the bundled claude-api skill | Confirm `fallbacks: "default"` and the schema on the first live API call |
| 2026-12-17 | Claude Code | Wrote the TypeScript server, call state machine, local parser, Claude adapter, SQLite store, mentor view, transcript simulator, 9 scenario scripts and 86 tests; ran them locally (all passing) | Review the code; run a real call |
| 2026-12-17 | Claude Code | Wrote README, hosting guide, real-call checklist, public-repo checklist, architecture notes and the video script draft; labelled every untested integration | Edit the wording into your own voice for the Devpost description |
| 2026-12-17 | Claude Code | Pre-submission review: removed the demo seed script so no sample data ships; hid simulator tickets from the production queue; made the server read `.env` (it didn't, although the README said so); stopped trusting proxy headers by default; added a global login rate limit; re-read the official rules and wrote SUBMISSION_CHECKLIST.md and KEY_FUNCTIONS.md; ran a signed end-to-end call against the production build on localhost (91 tests passing) | Check each fix on the real host |
| 2026-12-17 | Claude Code | Judging pass: re-read the criteria and FAQ; shortened the read-back and made it say the issue in the second person; answered bare yes/no/cancel locally to skip a model call; added a waiting summary and urgent-row marker to the mentor queue; rewrote the README's first screen; wrote JUDGING_REVIEW.md (94 tests passing) | Hear the new wording on a real call |

Not done by AI: no accounts created, no numbers bought, no calls placed, no money spent, nothing
published or pushed. No real secrets were used; tests use fake tokens.
