# Real-call test checklist

Run this after [SETUP_HOSTING.md](SETUP_HOSTING.md), from your own phone, to your own MentorLine number.
Say made-up test details on these calls (any table number and issue), never another person's information.
These are real tickets in your real queue, so resolve them when you're done (see the last section).
Inbound only: MentorLine never dials out.

- [ ] Before the first call: `/health` shows `"twilioConfigured":true`, and the mentor queue is **empty**
      (a fresh database has no tickets; there is no sample data)

Write the date, result and any fix next to each item, and update
[INTEGRATION_STATUS.md](INTEGRATION_STATUS.md) when a row moves from UNTESTED to TESTED.

## Before calling

- [ ] Promo code applied, AI/ML addendum accepted, number's Voice webhook = `https://<host>/twilio/voice` (POST)
- [ ] `https://<host>/health` shows `"twilioConfigured":true`
- [ ] Mentor view open and signed in at `https://<host>/mentor`, your name typed in
- [ ] Server logs visible (you will watch event names like `call_started`, `call_turn`, `call_ticket_created`)
- [ ] Twilio Console > Monitor > Logs > Errors open in another tab

## 1. Connection and security

- [ ] Call the number. You hear the welcome greeting, **including "an automated AI assistant"**
- [ ] Logs show `twilio_incoming_call`, then `call_started` with `source: "phone"`. **No** `twilio_bad_signature`
- [ ] If the relay handshake got 403: note it. Our validator accepts the `wss://` or `https://` URL form; if
      neither matches, record the exact URL Twilio used (from the Twilio error log) in INTEGRATION_STATUS.md
- [ ] Unsigned request check from your computer: `curl -i -X POST https://<host>/twilio/voice` returns **403**

## 2. Happy path + live correction (this is also the video opener)

- [ ] Say: "We're at table twelve, our webhook keeps returning a 403 and our demo is in twenty minutes"
- [ ] Read-back says table 12, the issue, urgency high
- [ ] Say: "No wait, not twelve, it's table twenty-one". You hear "I've updated that", then table 21
- [ ] The mentor view shows **nothing yet**
- [ ] Say "Yes". You hear a code (a NATO letter word and three digits); the ticket appears live with a **REAL CALL** badge
- [ ] Say "That's all". You hear the whole goodbye before the call ends (if it's cut off, raise the delay in `defaultEndDelayMs`)
- [ ] Logs show `twilio_session_ended` with status `ended`

## 3. Interruption

- [ ] During the read-back, talk over it ("yes yes"). Twilio stops speaking (`call_interrupted` in logs)
- [ ] MentorLine gives a short recap before accepting yes
- [ ] Talk over a normal question. It stops and answers what you said

## 4. Cancellation

- [ ] Before confirming, say "never mind". You hear "Nothing was sent"; no ticket
- [ ] On a new call, confirm a ticket, then say "cancel my request", then "yes". The ticket shows cancelled
      (it disappears from the open queue)

## 5. Duplicates

- [ ] Call again for a table that already has an open ticket. You're asked "keep that one, or create a new one?"
- [ ] "Keep that one" ends the call with no new ticket; "a new one" creates a second ticket
- [ ] In Twilio's request inspector, replay the `<Connect action>` callback if available, or check the logs for
      `twilio_duplicate_callback`. Only one call-end row is recorded

## 6. Dropped call

- [ ] Hang up right after the read-back, before saying yes. No ticket; logs show `call_dropped_connection`
- [ ] Confirm a ticket, then hang up during "anything else?". The ticket stays open

## 7. Keypad and noise

- [ ] Say "um" three times. You hear the keypad hint
- [ ] Type `4 2 #`. MentorLine takes table 42
- [ ] Call from a noisy place (or play background noise). Note how often fields come out wrong

## 8. Limits and errors

- [ ] Temporarily set `CALL_MAX_SECONDS=45`, restart, call and stall. You hear the 30-second warning, then the time-limit goodbye
- [ ] Temporarily set `CLAUDE_TIMEOUT_MS=500` (or an invalid key on a test deploy). The call still works;
      logs show `nlu_fallback`. Restore afterwards
- [ ] Stop the server mid-call. The caller hears Twilio's failure handling; the next call works after a restart

## 9. Mentor flow

- [ ] Claim a REAL CALL ticket. A second browser (another mentor) sees "claimed by …" live
- [ ] Second mentor tries to claim it. Refused with the first mentor's name
- [ ] Resolve it; it leaves the open queue

## 10. Privacy check

- [ ] Open the database (`sqlite3 data/mentorline.db .dump`): no caller numbers, no CallSid, no transcript
      text beyond the short scrubbed issue
- [ ] Search the server logs for your phone number and for a phrase you said. **Neither appears**

## 11. Judge access (before you submit)

- [ ] The number works from a phone that isn't yours (ask a friend)
- [ ] The host is set to stay up through **Feb 16, 2027**, with a plan to pay for usage after the promo code
      expires on Jan 25
- [ ] Testing instructions for judges: the number, a sample thing to say, and that the call works without any login.
      If judges should also see the mentor queue, the rules require login details in the testing instructions:
      set a passcode used only for judging, and change it after Feb 16, 2027

## Before judging

- [ ] Resolve every ticket left over from your own test calls and the video recording, so the queue judges
      see shows only their own calls
- [ ] The server runs with `NODE_ENV=production` (startup log shows `"production":true`), so no simulator
      ticket can appear
- [ ] One final call from a phone that isn't yours (a friend's), to check the number works for someone else
