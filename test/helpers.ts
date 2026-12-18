import { loadConfig, type AppConfig } from "../src/config.js";
import { TicketStore } from "../src/domain/store.js";

/** Fake, test-only values. Not real credentials. */
export const TEST_AUTH_TOKEN = "test_auth_token_not_real_0000000";
export const TEST_BASE = "https://mentorline.test";
export const TEST_PASSCODE = "fictional-passcode-123";
export const TEST_SECRET = "test-session-secret-not-real-0123456789abcdef";

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    ...loadConfig({
      PUBLIC_BASE_URL: TEST_BASE,
      TWILIO_AUTH_TOKEN: TEST_AUTH_TOKEN,
      MENTOR_PASSCODE: TEST_PASSCODE,
      SESSION_SECRET: TEST_SECRET,
      NLU_MODE: "local",
      DATABASE_PATH: ":memory:",
    }),
    ...overrides,
  };
}

export function memoryStore(): TicketStore {
  return new TicketStore(":memory:");
}
