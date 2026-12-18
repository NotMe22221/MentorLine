# Judging review (honest self-assessment)

Criteria from the hackathon page and official rules, re-read in the browser on **2026-12-17**. The FAQ
adds guidance on the video: show "a real, live call working end-to-end … (do not use mockups or
pre-recorded audio)", show it in the first 10–15 seconds, and narration by "your own voice or an AI voice"
is welcome if accurate. All five criteria are weighted equally, after a pass/fail check that the project
fits the theme and uses the required Twilio product.

Scores are out of 5 and reflect the project **today**: no real call has been made yet. Judges may score
from the video, description and repo alone, so anything not shown there counts for little.

| Criterion | Now | Strength | Biggest gap | Change that raises it most |
|---|---|---|---|---|
| **Technological implementation** | 3 | ConversationRelay TwiML + WebSocket protocol checked against Twilio's docs; interruption, keypad, time limit, duplicate setup and dropped-call handling; signatures on webhook, callback and handshake; Claude with structured output and a 4 s fallback; 94 tests | **Never run against real Twilio.** Real speech-to-text quirks and real latency are unknown | Make real calls; fix what breaks; put measured turn latency in the README |
| **Design** (natural call, turn-taking, fitting voice, errors) | 3 | Short turns, AI disclosure, read-back before anything is sent, recap after an interrupted read-back, graceful errors | Read-back was long and robotic (**fixed**, see below). Voice not chosen; latency per turn unknown | Pick a voice by ear on a real call (`TTS_PROVIDER` / `TTS_VOICE`); trim any turn that sounds slow |
| **Potential impact** | 3 | A specific audience (hackathon participants and mentors) and a real pain (finding help under time pressure) | Not shown working; no evidence from real use | Video: show a mentor actually claiming the ticket seconds after the call. One honest line in the description on who would run it (organisers) |
| **Innovation / idea** | 3 | Confirmation-gated ticketing; AI labels while code decides; privacy by design (no audio, numbers or transcripts) | Help lines are a familiar idea; the differentiators are subtle | Lead the video and description with the live correction and "nothing is sent until you say yes", not with features |
| **Presentation** | 1 | Script drafted; README now opens with the correction exchange; architecture doc exists | **No video exists, and the required live call can't be filmed yet** | Record the real call and drop it into the prepared slot in the draft video (`video/`) |

## Changes made in this pass

1. **Natural read-back (Design).** The read-back after a correction was about 40 words and said the
   caller's words back unchanged ("Issue: Our Twilio webhook…"). It now uses short sentences that
   text-to-speech paces clearly, says the issue in the second person ("Your Twilio webhook…"), and only
   gives the "say yes, or tell me what to change" hint the first time. Example after a correction:
   "Got it, I've updated that. Table 21. Your Twilio webhook keeps returning a 403. High urgency. Should I
   send that to the mentors?"
2. **Latency (Technological implementation, Design).** A bare "yes", "no", "cancel" or "repeat that" is
   now answered by the local parser without a Claude call. The confirmation step, which every successful
   call goes through, no longer waits for the model. Anything with more in it ("yes, but table 5") still
   goes to Claude. Covered by tests.
3. **Mentor queue clarity (Impact, Design).** A summary strip (waiting, high urgency, claimed, longest
   wait), a red marker on waiting high-urgency rows, a brief highlight when a ticket arrives live, and
   the waiting count in the browser tab title.
4. **README first screen (Presentation).** Opens with a one-line pitch, the correction exchange (clearly
   labelled as simulator output, not a call recording), a three-column summary for callers, mentors and
   engineers, and the honest status.
5. **Voice guidance.** The setup guide now explains how to choose the phone voice and that it's untested.

No sample data was added: the README dialogue is printed by `npm run sim`, and the queue screenshots in
the draft video come from the simulator and are labelled SIMULATED.

## Top gaps still open (only the user can close them)

1. **No real call yet.** It blocks the pass/fail check's spirit, the Presentation score, and the
   required live call in the video. → Request the Twilio promo code before Dec 23, then follow
   SETUP_HOSTING.md and REAL_CALL_TEST_CHECKLIST.md.
2. **Real latency and voice are unknown.** Design is judged on how the call feels. → On the first real
   calls, time a few turns, try two or three voices, and lower `CLAUDE_TIMEOUT_MS` if Claude turns feel slow.
3. **Judges' phone access through Feb 16.** The rules require it, and the promo code expires Jan 25. →
   Budget for the number and hosting until Feb 16, and make one final call from someone else's phone.
