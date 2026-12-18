import { describe, expect, it } from "vitest";
import { TICKET_CODE_PATTERN, generateTicketCode, spokenTicketCode } from "../src/domain/ticketCode.js";
import { callKeyFor, cleanMentorName, scrubIssue } from "../src/domain/privacy.js";
import { configWarnings, loadConfig, DEFAULT_CLAUDE_MODEL } from "../src/config.js";

describe("ticket codes", () => {
  it("are one letter (no I or O) and three digits", () => {
    for (let i = 0; i < 500; i++) expect(generateTicketCode()).toMatch(TICKET_CODE_PATTERN);
    expect(TICKET_CODE_PATTERN.test("I123")).toBe(false);
    expect(TICKET_CODE_PATTERN.test("O123")).toBe(false);
  });
  it("are read back with the NATO word", () => {
    expect(spokenTicketCode("M472")).toBe("Mike 4 7 2");
    expect(spokenTicketCode("X007")).toBe("X-ray 0 0 7");
  });
});

describe("privacy helpers", () => {
  it("removes phone numbers, emails and links from issue text", () => {
    const out = scrubIssue("Call me at +1 (555) 010-4477 or dev@example.com, see https://x.test/a");
    expect(out).not.toMatch(/555|4477|example\.com|x\.test/);
    expect(out).toContain("[number removed]");
    expect(out).toContain("[email removed]");
  });
  it("keeps short numbers like error codes", () => {
    expect(scrubIssue("Webhook returns 403")).toBe("Webhook returns 403");
  });
  it("caps issue length", () => {
    expect(scrubIssue("a ".repeat(300)).length).toBeLessThanOrEqual(160);
  });
  it("hashes call ids instead of storing them", () => {
    const k = callKeyFor("CA0000000000000000000000000000fake", "secret");
    expect(k).toHaveLength(32);
    expect(k).not.toContain("CA00");
    expect(callKeyFor("CA0000000000000000000000000000fake", "secret")).toBe(k);
  });
  it("cleans mentor names", () => {
    expect(cleanMentorName("  <b>Ada</b>  ")).toBe("bAda/b");
    expect(cleanMentorName("")).toBeNull();
    expect(cleanMentorName(42)).toBeNull();
  });
});

describe("config", () => {
  it("defaults to the current Claude model id and safe limits", () => {
    const c = loadConfig({});
    expect(c.claudeModel).toBe(DEFAULT_CLAUDE_MODEL);
    expect(DEFAULT_CLAUDE_MODEL).toBe("claude-opus-5-5");
    expect(c.callMaxSeconds).toBe(180);
    expect(c.claudeEffort).toBe("low");
  });
  it("warns, without echoing secrets, when keys are missing", () => {
    const w = configWarnings(loadConfig({ MENTOR_PASSCODE: "tiny-pass" }));
    expect(w.join(" ")).toMatch(/TWILIO_AUTH_TOKEN/);
    expect(w.join(" ")).not.toContain("tiny-pass");
  });
  it("never shows simulator tickets in production", () => {
    expect(loadConfig({}).showSimulatedTickets).toBe(false);
    expect(loadConfig({ SHOW_SIMULATED_TICKETS: "true" }).showSimulatedTickets).toBe(true);
    expect(loadConfig({ SHOW_SIMULATED_TICKETS: "true", NODE_ENV: "production" }).showSimulatedTickets).toBe(false);
    expect(loadConfig({}).trustProxy).toBe(false);
  });

  it("rejects a non-https public URL for Twilio", () => {
    const w = configWarnings(loadConfig({ PUBLIC_BASE_URL: "http://plain.test", TWILIO_AUTH_TOKEN: "x" }));
    expect(w.join(" ")).toMatch(/https/);
  });
});

describe("read-back wording", () => {
  it("says the caller's issue back to them in the second person", async () => {
    const { issueForCaller, readBack } = await import("../src/call/speech.js");
    expect(issueForCaller("our Twilio webhook keeps returning a 403.")).toBe("Your Twilio webhook keeps returning a 403");
    expect(issueForCaller("I'm stuck on the API, we can't reach the US region")).toBe("You're stuck on the API, you can't reach the US region");
    const text = readBack({ tableNo: 21, issue: "our webhook returns 403", urgency: "high" }, "Got it, I've updated that.", false);
    expect(text).toBe("Got it, I've updated that. Table 21. Your webhook returns 403. High urgency. Should I send that to the mentors?");
  });
});
