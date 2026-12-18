# 90-second demo video: draft script

**Status: DRAFT. Not recorded.** Every shot of the product is a **real phone call** to the real MentorLine
number, on the production server. No real call has worked yet (see
[INTEGRATION_STATUS.md](INTEGRATION_STATUS.md)), so record only after the
[real-call checklist](REAL_CALL_TEST_CHECKLIST.md) passes. If something fails on camera, fix it and
re-record; never stage it, re-voice it or splice in simulator output.

Rules this follows (official rules, Section 4): public YouTube video under 3 minutes, footage of the project
working on the device it was built for (a phone call), no third-party trademarks or copyrighted music
without permission. The judging criteria ask whether the video "shows a live call working end to end".

**What to say on the call:** use your own words. The lines below are a guide, not a script to show as real
data. Pick any table number and a real kind of problem; don't use another person's name or details.

**What to show:** the mentor queue starts **empty** on camera; no sample or pre-loaded tickets. Hide every
phone number except the MentorLine number. Never show the Twilio Console with account IDs, tokens or billing.

| Time | Picture | Audio |
|---|---|---|
| 0:00–0:04 | Phone on speaker next to a laptop showing the mentor queue, empty ("No open help requests"). Caption: "Live call to MentorLine" | Ring. MentorLine: "Hi, this is MentorLine, an automated AI assistant for hackathon help…" |
| 0:04–0:12 | Caller speaking | Caller gives a table number, the problem and that it's urgent, in one sentence. MentorLine reads it back and asks "Should I send this to the mentors?" |
| 0:12–0:20 | Close-up of the phone. Caption: "Live correction" | Caller corrects the table number ("No wait, not … it's table …"). MentorLine: "Got it, I've updated that. Here's the new version…" |
| 0:20–0:24 | Laptop: queue still empty. Caption: "Nothing is sent until the caller confirms" | Caller: "Yes." |
| 0:24–0:32 | The ticket appears in the queue live with a **REAL CALL** badge | MentorLine reads out the ticket code and the table a mentor will come to |
| 0:32–0:40 | You type your own first name as the mentor and click **Claim**; the status changes to "claimed" | Voice-over: "Mentors see requests live, most urgent first, and claim them in one click." |
| 0:40–0:55 | Simple diagram: phone → Twilio ConversationRelay → MentorLine server → Claude → SQLite → mentor queue | VO: "Twilio ConversationRelay handles speech, turn-taking and interruptions. Claude labels each sentence as the table, issue or urgency, including corrections. Our code decides what to say, and only a confirmed read-back creates a ticket." |
| 0:55–1:10 | A second **real call**: the caller talks over the read-back, then says "never mind" (the call ends and the queue stays unchanged) | VO: "Callers can interrupt or cancel at any time. Nothing reaches the queue until they say yes." |
| 1:10–1:20 | README privacy section, then `npm test` passing in a terminal | VO: "Twilio signatures are checked on every request. We store no audio, no caller numbers and no transcripts, just a short ticket." |
| 1:20–1:30 | Mentor clicks **Resolve**; the queue is empty again. End card: "MentorLine" + the number judges can call | VO: "MentorLine: call, confirm, and a mentor comes to your table." |

## Recording notes

- Run the server with `NODE_ENV=production` on the host judges will use. The video should show what judges
  will get.
- Record the call audio cleanly (speaker phone next to a mic, or a screen recording of a softphone).
- Shoot the opener first; it carries the video. If the correction or the read-back misfires, re-record the
  whole call rather than cutting between takes.
- If Claude latency makes pauses long, you may trim dead air, but say so in the description ("pauses
  trimmed") and never speed up or replace MentorLine's voice.
- Keep the final cut under 90 seconds; the hard limit is 3 minutes.
- After recording, resolve the tickets your calls created, so the judges' queue starts clean.
- Only claim what the video shows. Don't add timing claims (such as "in under a minute") unless you measured
  them on real calls.
