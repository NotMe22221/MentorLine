# Devpost project description (draft)

**Status: DRAFT.** Written from what the code does as of 2026-12-17. None of it has been confirmed on a
real phone call yet. Before submitting:

- Run [REAL_CALL_TEST_CHECKLIST.md](REAL_CALL_TEST_CHECKLIST.md) and cut any sentence the real calls don't
  back up. The rules require the project to "function as depicted in the video and/or expressed in the text
  description".
- Fill in every **[bracketed]** item **in the Devpost form, not in this file**: this repo is public, so the
  judge passcode must never be written here.
- Keep the Inspiration section general unless you have a real story to tell.
- "Free for judges" is true only if the number and hosting keep running through Feb 16, 2027.

Paste everything below the line into the Devpost form.

---

## MentorLine

**Call, confirm, and a mentor comes to your table.**

### Inspiration
At a hackathon, getting help usually means leaving your table to find a mentor or queue at a help desk, often right when you're under the most time pressure. We wanted asking for help to be as simple as making a phone call, and we wanted mentors to see who needs them and how urgently.

### What it does
MentorLine is an inbound phone line for hackathon participants. When you call:

1. It says up front that it's an automated AI assistant.
2. It asks for your **table number**, **what you're stuck on**, and **how urgent it is**. You can say it all in one sentence or answer one question at a time.
3. You can **correct anything** in your own words, like "No wait, not twelve, it's table twenty-one." MentorLine updates the request and reads the whole thing back.
4. **Nothing is sent until you say yes.** Then it creates exactly one ticket and reads you a short code like "Mike 4 7 2".

Volunteer mentors open a passcode-protected web page. New requests appear there live, open ones first and the most urgent at the top. Mentors claim a ticket, walk over, and mark it resolved.

It also handles the messy parts of a real phone call:
- **Interruptions:** you can talk over MentorLine. If you cut off the read-back, it gives a short recap before accepting your "yes", because you may not have heard all of it.
- **Cancelling:** say "never mind" before confirming and nothing is sent. After confirming, it asks once more and then cancels your ticket.
- **Duplicates:** if your table already has an open request, it asks whether to keep that one or create a new one. Network retries can never create a second ticket.
- **Dropped calls:** anything unconfirmed is thrown away, and a confirmed ticket stays.
- **Noisy rooms:** you can type the table number on the keypad. MentorLine suggests it after a few misheard answers.
- **Time limit:** a warning 30 seconds before the call limit, then a polite goodbye.
- **Errors:** if the AI is slow or unavailable, a built-in parser takes over. If the database fails, the caller is sent to the help desk instead of left hanging.

### How we built it
- **Twilio ConversationRelay** handles the call: speech recognition, text-to-speech, turn-taking, interruptions and keypad input. Our Node.js/TypeScript server (Fastify) returns the `<Connect><ConversationRelay>` TwiML and talks to Twilio over a WebSocket.
- **Claude labels, our code decides.** Each caller sentence goes to Claude (`claude-opus-5-5`, low effort, structured output). Claude returns the table, issue, urgency and intent: new information, yes, no, cancel or repeat. A plain state machine then decides what to say and when a ticket may be created. Claude can't skip the read-back or create a ticket nobody confirmed. Everything the caller hears, including the AI disclosure and the read-back, is fixed text.
- **Fallback:** if Claude takes more than 4 seconds, refuses or errors, a local rule-based parser answers that turn, so the call keeps moving.
- **Storage:** SQLite via Node's built-in `node:sqlite`. A uniqueness rule in the database guarantees one ticket per call.
- **Mentor view:** server-sent events for the live queue, a strict content security policy, and no inline scripts.
- **Transcript simulator:** the same call logic runs from scripted conversations, so we could test corrections, interruptions, cancellations and dropped calls without a phone. Simulated tickets are labelled and never shown in the production queue.
- **94 automated tests**, including a fake Twilio client that signs its requests and speaks the documented WebSocket messages.

### Security and privacy
- Twilio's signature is checked on the voice webhook, the end-of-call callback, and the WebSocket handshake before it opens.
- MentorLine is inbound-only. The code has no way to place calls, send messages or buy numbers, and a test enforces that.
- **We don't store audio, caller phone numbers or transcripts.** Twilio's call ID is stored only as a one-way hash. A ticket holds just the table, a short issue summary (with phone numbers, emails and links removed), urgency, status and the mentor's name.
- API keys stay on the server and logs never contain what the caller said.

### Challenges we ran into
- **Understanding corrections.** "Not twelve, twenty-one" has to replace the table number, not add a second one. "Our demo is in twenty minutes" should mean high urgency, not table 20 or part of the issue text.
- **Deciding what "yes" means.** "Yes" after an interrupted read-back isn't the same as "yes" after a complete one. "Yes" doesn't answer "keep that one or create a new one?", so we only accept a clear choice.
- **Signature validation on the WebSocket.** Twilio's docs don't say whether the handshake signature uses the `wss://` or `https://` form of the URL, so the server accepts either.
- **Keeping test data out of the real queue.** Real and simulated calls share one code path, so the production server filters by source, and the simulator refuses to write to a database in production.

### Accomplishments that we're proud of
- A ticket can only be created after the caller hears the read-back and says yes, and that's enforced by code and by the database.
- The privacy design: a mentor gets everything needed to help, and nothing about the caller is kept.
- The transcript simulator, which made hard phone situations repeatable tests.

### What we learned
- Voice agents need different rules than chatbots. People interrupt, correct themselves and hang up mid-sentence, so confirmation and recovery matter more than clever replies.
- Giving the AI a narrow job (labelling) and keeping decisions in code made the system easier to test and harder to break.

### What's next for MentorLine
- SMS or call-back when a mentor claims your ticket.
- Mentor skills (frontend, APIs, hardware) so tickets route to the right person.
- Multiple languages.

### Try it
- **Phone number:** [the MentorLine number]. Calls are inbound only and free for judges through the judging period.
- **Say something like:** "We're at table 12, our API keeps returning errors, and it's urgent." Then try a correction before you say yes.
- **Mentor queue (optional):** [URL]. Passcode: [judge-only passcode]
- **Video:** [YouTube link]
- **Code:** https://github.com/NotMe22221/MentorLine

### Built with
`twilio` · `conversationrelay` · `claude` · `anthropic` · `node.js` · `typescript` · `fastify` · `sqlite` · `websockets` · `server-sent-events` · `vitest`
