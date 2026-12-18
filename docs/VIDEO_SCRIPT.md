# 90-second demo video: draft script

**Status: DRAFT. Not recorded.** The live-call shots need a working real call, which has not happened yet
(see [INTEGRATION_STATUS.md](INTEGRATION_STATUS.md)). Record only what actually works; if a step fails on
camera, cut it rather than fake it. The rules ask for a public YouTube video under 3 minutes that shows the
project working. The hackathon page suggests showing a live call in the first 10–15 seconds.

Use fictional details only. No copyrighted music. Hide phone numbers other than the MentorLine number.
Never show the Twilio Console with account IDs or tokens. Label any simulator footage on screen.

| Time | Picture | Audio |
|---|---|---|
| 0:00–0:04 | Phone on speaker next to a laptop showing the mentor queue (empty). Caption: "Live call to MentorLine" | Ring. Greeting: "Hi, this is MentorLine, an automated AI assistant for hackathon help…" |
| 0:04–0:12 | Caller speaking | Caller: "We're at table twelve, our webhook keeps returning a 403 and our demo is in twenty minutes." MentorLine reads back: "table 12 … urgency: high. Should I send this to the mentors?" |
| 0:12–0:20 | Close-up of the phone. Caption: "Live correction" | Caller: "No wait, not twelve, it's table twenty-one." MentorLine: "Got it, I've updated that… table 21…" |
| 0:20–0:24 | Laptop: queue still empty. Caption: "Nothing is sent until the caller confirms" | (silence or the caller saying "Yes, that's right") |
| 0:24–0:32 | Ticket pops into the queue live with a REAL CALL badge | MentorLine: "Done. Your ticket code is Mike 4 7 2. A mentor will come to table 21." |
| 0:32–0:40 | Mentor clicks **Claim**, status changes to "claimed by Ada" | Voice-over: "Mentors see requests live, sorted by urgency, and claim them in one click." |
| 0:40–0:55 | Simple diagram: phone → Twilio ConversationRelay → MentorLine server → Claude → SQLite → mentor queue | VO: "Twilio ConversationRelay handles speech, turn-taking and interruptions. Claude turns each sentence into the table, issue and urgency, including corrections. Our code decides what to say, and only a confirmed read-back creates a ticket." |
| 0:55–1:10 | Quick cuts (real call if recorded, otherwise clearly captioned "SIMULATOR"): talking over the read-back, "never mind", keypad table entry | VO: "Callers can interrupt, cancel or type their table on the keypad. A dropped call never leaves half a ticket, and a repeat call for the same table asks before duplicating." |
| 1:10–1:20 | README privacy section / test run passing | VO: "Twilio signatures are verified on every request. We store no audio, no caller numbers and no transcripts, just a short ticket." |
| 1:20–1:30 | Mentor clicks **Resolve**. End card: "MentorLine: call, confirm, get a mentor." + phone number for judges | VO: "MentorLine: help that reaches the right table in under a minute." |

## Recording notes

- Record the call audio cleanly (speaker phone next to a mic, or a screen recording of a softphone).
- Shoot the opener first; it carries the video.
- If Claude latency makes pauses long, trim the dead air but don't speed up the AI's voice.
- Keep the final cut under 90 seconds; the hard limit is 3 minutes.
