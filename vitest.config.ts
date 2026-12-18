import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    testTimeout: 15000,
    // Tests never reach Twilio or Anthropic: every network-facing adapter is faked.
    env: { ANTHROPIC_API_KEY: "", NLU_MODE: "local" },
  },
});
