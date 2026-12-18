import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { ClaudeNlu, SYSTEM_PROMPT, type ClaudeClientLike } from "../src/nlu/claudeNlu.js";
import type { NluContext } from "../src/nlu/types.js";

// The live Anthropic API is NOT called in tests (no key). This fake returns the
// documented response shape of client.beta.messages.parse().
function fakeClient(respond: (params: any, opts: any) => any): { client: ClaudeClientLike; calls: Array<{ params: any; opts: any }> } {
  const calls: Array<{ params: any; opts: any }> = [];
  const client = {
    beta: {
      messages: {
        parse: async (params: any, opts: any) => {
          calls.push({ params, opts });
          return respond(params, opts);
        },
      },
    },
  } as unknown as ClaudeClientLike;
  return { client, calls };
}

const ctx: NluContext = {
  phase: "confirming",
  slots: { tableNo: 12, issue: "Webhook returns 403", urgency: "high" },
  lastAssistantText: "Here's what I have: table 12 ...",
  maxTableNumber: 300,
};
const ok = (label: object) => ({ stop_reason: "end_turn", parsed_output: label, content: [] });

describe("Claude adapter (fake client)", () => {
  it("sends a minimal, private request to the configured model", async () => {
    const { client, calls } = fakeClient(() => ok({ intent: "provide_info", table_number: 21, issue_summary: null, urgency: null, also_confirms: false }));
    const nlu = new ClaudeNlu({ model: "claude-opus-5-5", effort: "low", timeoutMs: 3000, maxTableNumber: 300, client });
    const r = await nlu.interpret("no wait, not twelve, it's table twenty one", ctx);
    expect(r).toMatchObject({ intent: "provide_info", tableNo: 21, engine: "claude" });
    const { params, opts } = calls[0]!;
    expect(params.model).toBe("claude-opus-5-5");
    expect(params.output_config.effort).toBe("low");
    expect(params.output_config.format).toBeTruthy();
    expect(params.betas).toContain("server-side-fallback-2026-07-01");
    expect(params.fallbacks).toBe("default");
    expect(params.thinking).toBeUndefined(); // Opus 5.5: thinking is always on; effort is the control.
    expect(params.temperature).toBeUndefined();
    expect(params.system).toBe(SYSTEM_PROMPT);
    expect(opts).toMatchObject({ timeout: 3000, maxRetries: 0 });
    const body = JSON.parse(params.messages[0].content);
    expect(Object.keys(body).sort()).toEqual(["assistant_just_said", "caller_said", "collected_so_far", "phase"]);
    expect(JSON.stringify(params)).not.toMatch(/\+1|callSid|from/i);
  });

  it("falls back to the local parser on a refusal", async () => {
    const reasons: string[] = [];
    const { client } = fakeClient(() => ({ stop_reason: "refusal", parsed_output: null, content: [] }));
    const nlu = new ClaudeNlu({ model: "claude-opus-5-5", effort: "low", timeoutMs: 3000, maxTableNumber: 300, client, onFallback: (r) => reasons.push(r) });
    const r = await nlu.interpret("not 12, 21", ctx);
    expect(r).toMatchObject({ engine: "local", tableNo: 21, fallbackReason: "refusal" });
    expect(reasons).toEqual(["refusal"]);
  });

  it("falls back on timeouts and API errors", async () => {
    for (const [err, reason] of [
      [new Anthropic.APIConnectionTimeoutError(), "timeout"],
      [new Error("socket hang up"), "unexpected_error"],
    ] as const) {
      const { client } = fakeClient(() => { throw err; });
      const nlu = new ClaudeNlu({ model: "claude-opus-5-5", effort: "low", timeoutMs: 3000, maxTableNumber: 300, client });
      const r = await nlu.interpret("yes, that all sounds good to me", ctx);
      expect(r).toMatchObject({ engine: "local", intent: "confirm", fallbackReason: reason });
    }
  });

  it("falls back when output does not match the schema", async () => {
    const { client } = fakeClient(() => ok({ intent: "launch_rockets" }));
    const nlu = new ClaudeNlu({ model: "claude-opus-5-5", effort: "low", timeoutMs: 3000, maxTableNumber: 300, client });
    expect((await nlu.interpret("yes, that all sounds good to me", ctx)).fallbackReason).toBe("schema_mismatch");
  });

  it("drops impossible table numbers and empty provide_info", async () => {
    const { client } = fakeClient(() => ok({ intent: "provide_info", table_number: -3, issue_summary: " ", urgency: null, also_confirms: true }));
    const nlu = new ClaudeNlu({ model: "claude-opus-5-5", effort: "low", timeoutMs: 3000, maxTableNumber: 300, client });
    expect(await nlu.interpret("yes, that all sounds good to me", ctx)).toMatchObject({ intent: "confirm", tableNo: null, issue: null });
  });
});

describe("Claude adapter fast path", () => {
  it("answers a bare yes, no or cancel locally without calling Claude", async () => {
    const { client, calls } = fakeClient(() => ok({ intent: "unclear", table_number: null, issue_summary: null, urgency: null, also_confirms: false }));
    const nlu = new ClaudeNlu({ model: "claude-opus-5-5", effort: "low", timeoutMs: 3000, maxTableNumber: 300, client });
    expect(await nlu.interpret("Yes, that's right.", ctx)).toMatchObject({ intent: "confirm", engine: "local", fastPath: true });
    expect(await nlu.interpret("Yes", ctx)).toMatchObject({ intent: "confirm", fastPath: true });
    expect(await nlu.interpret("no thanks", ctx)).toMatchObject({ intent: "deny", fastPath: true });
    expect(await nlu.interpret("never mind", ctx)).toMatchObject({ intent: "cancel", fastPath: true });
    expect(calls).toHaveLength(0);
  });

  it("still sends anything with more in it to Claude", async () => {
    const { client, calls } = fakeClient(() => ok({ intent: "provide_info", table_number: 5, issue_summary: null, urgency: null, also_confirms: true }));
    const nlu = new ClaudeNlu({ model: "claude-opus-5-5", effort: "low", timeoutMs: 3000, maxTableNumber: 300, client });
    await nlu.interpret("yes but it's table 5", ctx);
    await nlu.interpret("no, the issue is the database", ctx);
    expect(calls).toHaveLength(2);
  });
});
