# The three most important functions

MentorLine has about 30 files, but three functions carry the promise "a caller gets exactly one correct
ticket, and only after saying yes". If you understand these three, you understand the project.

## 1. `CallSession.decide()`: what to do with each sentence

**File:** [src/call/session.ts](../src/call/session.ts)

Every time the caller finishes a sentence, MentorLine first asks Claude (or the local parser, if Claude is
slow or unavailable) to label it: is it new information, a "yes", a "no", a cancellation, a request to
repeat? Claude only labels. `decide()` then chooses what happens next, based on that label and on which
**phase** the call is in:

- **collecting**: still missing the table, the issue or the urgency. New details are stored and the next
  missing question is asked. Once all three are known, MentorLine reads the request back.
- **confirming**: the read-back has been said. A correction ("not twelve, twenty-one") updates the detail and
  reads the whole request back again. Only a "yes" moves forward. If the caller talked over the read-back,
  the first "yes" gets a short recap first, because they may not have heard all of it.
- **duplicate_check**: another open ticket already exists for that table. MentorLine asks whether to keep
  that one or create a new one, and only accepts a clear answer.
- **confirm_cancel** and **done**: the ticket exists; the caller can cancel it (after confirming) or hang up.

A few requests work in every phase: "cancel", "help" (which also answers "am I talking to a real person?")
and "repeat that".

**Why it matters:** because the decision is plain code and not the AI's choice, a ticket can only ever be
created from the confirming phase, after a yes. The words the caller hears also come from fixed text in
[src/call/speech.ts](../src/call/speech.ts), so the AI disclosure and the read-back are always exact.

## 2. `TicketStore.createFromCall()`: one ticket per call, no matter what

**File:** [src/domain/store.ts](../src/domain/store.ts)

This is the only place a ticket is written. It receives a **call key**, which is a one-way scrambled
(HMAC) version of Twilio's call ID, so the real ID is never stored.

1. If a ticket already exists for this call key, it returns that ticket instead of making a new one. A
   repeated message, a reconnect or a double "yes" can't create a second ticket.
2. It cleans the issue text: phone numbers, email addresses and links are removed, and it is cut to 160
   characters.
3. It picks a short code (one letter and three digits, skipping I and O so they aren't confused with 1
   and 0) and inserts the row. The database itself refuses a second ticket for the same call key and a
   duplicate code. If the random code is already taken, it simply tries another one.
4. It announces the new ticket so the mentor queue updates live.

**Why it matters:** the "one ticket per call" rule is enforced twice: once in code and once by a
uniqueness rule in the database. Even two messages arriving at the same moment can't produce two tickets.

## 3. `attachRelay()`: connecting a real phone call

**File:** [src/twilio/relay.ts](../src/twilio/relay.ts)

When someone calls the number, Twilio opens a WebSocket (a live two-way connection) to MentorLine.
Before `attachRelay()` ever runs, the server checks Twilio's signature on the connection request and
refuses it if it doesn't match (see the `preValidation` check in [src/app.ts](../src/app.ts)). Then
`attachRelay()`:

- waits for Twilio's `setup` message (and closes the connection if none arrives within 10 seconds);
- creates a `CallSession` for the call (or, if Twilio sends `setup` again for the same call, reuses the
  existing one so nothing is lost);
- starts the call time limit;
- passes each finished sentence (`prompt`), keypad press (`dtmf`) and interruption (`interrupt`) to the
  session, **one at a time and in order**, and sends the reply back as text for Twilio to speak;
- after the final line, waits long enough for it to be spoken, then tells Twilio to end the session;
- when the connection closes, tells the session the caller has gone. Anything not yet confirmed is
  discarded; a confirmed ticket stays.

It ignores binary frames, oversized messages and anything that isn't valid JSON of a known type, and it
never logs what the caller said.

**Why it matters:** this is the bridge between a real phone call and the same logic the simulator tests.
It is tested locally with a fake Twilio client that sends the documented message shapes. **It has not
yet been tested with a real Twilio call** (see [INTEGRATION_STATUS.md](INTEGRATION_STATUS.md)).

---

## Quiz

1. A caller says "yes" while MentorLine is still reading the request back, cutting it off. Does MentorLine
   create the ticket straight away?
2. Twilio's connection drops and reconnects mid-call, and the caller says "yes" twice. How many tickets
   can exist for that call, and which part of the code guarantees it?
3. Who decides when a ticket is created: Claude or MentorLine's own code? Why does that matter?

### Answers

1. No. Because the read-back was interrupted, the caller may not have heard all of it, so `decide()` (in
   the confirming phase) gives a short recap first. The ticket is created only after the next "yes".
2. At most one. `attachRelay()` reuses the existing session when `setup` repeats, and
   `TicketStore.createFromCall()` returns the existing ticket for the same call key, backed by a
   uniqueness rule in the database.
3. MentorLine's own code (`CallSession.decide()`). Claude only labels each sentence. Keeping the decision in
   plain code means the AI can't skip the read-back or create a ticket the caller never confirmed, and the
   behaviour can be tested exactly.
