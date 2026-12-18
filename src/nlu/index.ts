import type { AppConfig } from "../config.js";
import { ClaudeNlu } from "./claudeNlu.js";
import { LocalNlu } from "./localNlu.js";
import type { Nlu } from "./types.js";

export function createNlu(config: AppConfig, onFallback?: (reason: string) => void): Nlu {
  const useClaude = config.nluMode === "claude" || (config.nluMode === "auto" && config.anthropicKeyPresent);
  if (!useClaude) return new LocalNlu();
  return new ClaudeNlu({
    model: config.claudeModel,
    effort: config.claudeEffort,
    timeoutMs: config.claudeTimeoutMs,
    maxTableNumber: config.maxTableNumber,
    onFallback,
  });
}

export type { Nlu } from "./types.js";
