import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}
const source = [...files("src"), ...files("public")].map((p) => ({ p, text: readFileSync(p, "utf8") }));

describe("project guards", () => {
  it("has no code that could place outbound calls, send messages or buy numbers", () => {
    for (const { p, text } of source) {
      expect(text, p).not.toMatch(/\.calls\.create|calls\(\s*\)|incomingPhoneNumbers|availablePhoneNumbers|\.messages\.create\(\s*\{\s*(to|from)|twilio\(\s*[a-zA-Z"']/);
    }
  });

  it("only imports the twilio package for signature validation", () => {
    const importers = source.filter(({ text }) => /from "twilio"/.test(text)).map(({ p }) => p.replace(/\\/g, "/"));
    expect(importers).toEqual(["src/twilio/signature.ts"]);
  });

  it("keeps secrets out of the browser bundle", () => {
    const browser = source.filter(({ p }) => p.startsWith("public")).map(({ text }) => text).join("\n");
    expect(browser).not.toMatch(/ANTHROPIC|TWILIO_AUTH|SESSION_SECRET|MENTOR_PASSCODE|sk-ant-/);
  });

  it("does not hard-code an outdated or date-suffixed Claude model id", () => {
    const all = source.map(({ text }) => text).join("\n");
    expect(all).not.toMatch(/claude-[a-z0-9-]+-20\d{6}/);
    expect(all).not.toMatch(/claude-3|claude-2|sonnet-4-5|opus-4-1/);
  });

  it("ships no sample data or seed step", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
    expect(Object.keys(pkg.scripts).join(" ")).not.toMatch(/seed|demo|fixture/i);
    for (const f of source) expect(f.text, f.p).not.toMatch(/\bseed(Demo|Data)?\(|INSERT INTO tickets[^]*VALUES\s*\('/);
  });

  it(".env.example has placeholders only", () => {
    const env = readFileSync(".env.example", "utf8");
    expect(env).not.toMatch(/sk-ant-[A-Za-z0-9]/);
    expect(env).not.toMatch(/^TWILIO_AUTH_TOKEN=[0-9a-f]{32}$/m);
  });
});
