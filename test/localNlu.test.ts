import { describe, expect, it } from "vitest";
import { interpretLocally, wordsToDigits } from "../src/nlu/localNlu.js";
import type { NluContext } from "../src/nlu/types.js";
import { GREETING } from "../src/call/speech.js";

const collecting = (over: Partial<NluContext> = {}): NluContext => ({
  phase: "collecting",
  slots: { tableNo: null, issue: null, urgency: null },
  lastAssistantText: GREETING,
  maxTableNumber: 300,
  ...over,
});
const confirming: NluContext = {
  phase: "confirming",
  slots: { tableNo: 12, issue: "Webhook returns 403", urgency: "high" },
  lastAssistantText: "Here's what I have: table 12 ...",
  maxTableNumber: 300,
};

describe("wordsToDigits", () => {
  it.each([
    ["table twenty one", "table 21"],
    ["table twelve", "table 12"],
    ["a hundred and four", "104"],
    ["two hundred thirty", "230"],
    ["forty-two", "42"],
  ])("%s -> %s", (input, out) => expect(wordsToDigits(input)).toBe(out));
});

describe("local understanding", () => {
  it("pulls all three fields from one sentence", () => {
    const r = interpretLocally("We're at table 12, our webhook returns 403, it's urgent", collecting());
    expect(r).toMatchObject({ intent: "provide_info", tableNo: 12, urgency: "high" });
    expect(r.issue).toMatch(/webhook returns 403/i);
  });
  it("reads a bare number as the table when we just asked for it", () => {
    expect(interpretLocally("fourteen", collecting()).tableNo).toBe(14);
  });
  it("does not read minutes as a table number", () => {
    const r = interpretLocally("it's 5 minutes until our demo", collecting({ slots: { tableNo: 3, issue: null, urgency: null }, lastAssistantText: "What do you need help with?" }));
    expect(r.tableNo).toBeNull();
    expect(r.urgency).toBe("high");
  });
  it("understands a table correction", () => {
    for (const s of ["No wait, not twelve, it's table twenty one", "not 12, 21", "actually it's table 21", "no, table 21"]) {
      expect(interpretLocally(s, confirming)).toMatchObject({ intent: "provide_info", tableNo: 21 });
    }
  });
  it("understands an urgency correction", () => {
    expect(interpretLocally("actually it's not urgent, no rush", confirming)).toMatchObject({ intent: "provide_info", urgency: "low" });
    expect(interpretLocally("make it medium", confirming)).toMatchObject({ urgency: "medium" });
  });
  it("understands an issue correction only when explicit", () => {
    expect(interpretLocally("the issue is that our database login fails", confirming).issue).toMatch(/database login fails/i);
    expect(interpretLocally("yes", confirming).issue).toBeNull();
  });
  it.each([
    ["yes", "confirm"],
    ["Yeah that's right", "confirm"],
    ["sounds good, send it", "confirm"],
    ["no", "deny"],
    ["cancel", "cancel"],
    ["never mind, we fixed it", "cancel"],
    ["can you repeat that", "repeat"],
    ["are you a real person", "help"],
    ["that's all, thanks", "goodbye"],
  ])("%s -> %s", (s, intent) => expect(interpretLocally(s, confirming).intent).toBe(intent));
  it("treats 'yes, table 21' as a correction that also confirms", () => {
    expect(interpretLocally("yes, but it's table 21", confirming)).toMatchObject({ intent: "provide_info", tableNo: 21, alsoConfirms: true });
  });
  it("does not treat an issue mentioning cancel as cancellation", () => {
    const r = interpretLocally("we need help because our payment form won't let users cancel subscriptions", collecting({ slots: { tableNo: 5, issue: null, urgency: null }, lastAssistantText: "What do you need help with?" }));
    expect(r.intent).toBe("provide_info");
  });
  it("handles keep / new choices for an existing ticket", () => {
    const ctx: NluContext = { ...confirming, phase: "duplicate_check" };
    expect(interpretLocally("keep that one", ctx).intent).toBe("keep_existing");
    expect(interpretLocally("make a new one, it's a different problem", ctx).intent).toBe("create_new");
  });
  it("returns unclear for noise", () => {
    expect(interpretLocally("um", collecting()).intent).toBe("unclear");
    expect(interpretLocally("   ", collecting()).intent).toBe("unclear");
  });
});
