import { StringDecoder } from "node:string_decoder";
import type { AgentUsage } from "@sdd-v4/domain";

function count(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// Checkpoints expose snapshots of the active prompt, not all API calls.
// Only totalNanoAiu is cumulative. Never add successive cost readings.
export class UsageMeter {
  private decoder = new StringDecoder("utf8");
  private pending = "";
  private skipping = false;
  private seen = new Set<string>();
  private models = new Set<string>();
  private promptTotal = 0;
  private missingCache = false;
  private usage: AgentUsage = {
    source: "stdout", truncated: false, models: [], promptSamples: 0,
    meanPromptTokens: null, maxPromptTokens: null, freshInputTokens: null,
    cachedInputTokens: null, outputTokens: null, costNanoAiu: null,
  };

  write(chunk: Buffer) {
    const lines = this.decoder.write(chunk).split("\n");
    for (const [index, part] of lines.entries()) {
      if (this.pending.length + part.length > 2_000_000) {
        this.skipping = this.usage.truncated = true;
        this.pending = "";
      }
      if (!this.skipping) this.pending += part;
      if (index === lines.length - 1) break;
      if (!this.skipping) this.readLine(this.pending);
      this.pending = "";
      this.skipping = false;
    }
  }

  finish(): AgentUsage {
    if (!this.skipping) this.readLine(this.pending + this.decoder.end());
    this.pending = "";
    return this.snapshot();
  }

  snapshot(): AgentUsage {
    return { ...this.usage, models: [...this.models].sort() };
  }

  private readLine(line: string) {
    if (!line.trimStart().startsWith("{")) return;
    let event: unknown;
    try { event = JSON.parse(line); } catch { this.usage.truncated = true; return; }
    if (!record(event) || !record(event.data)) return;
    const data = event.data;
    const usage = this.usage;
    if (event.type === "assistant.message") {
      if (this.duplicate("message", data.messageId ?? event.id)) return;
      this.addModel(data.model);
      if (count(data.outputTokens)) usage.outputTokens = (usage.outputTokens ?? 0) + data.outputTokens;
      else usage.truncated = true;
      return;
    }
    if (event.type !== "session.usage_checkpoint" || this.duplicate("checkpoint", event.id)) return;
    if (count(data.totalNanoAiu)) usage.costNanoAiu = data.totalNanoAiu;
    if (!Array.isArray(data.promptCacheBreakState)) return;
    for (const state of data.promptCacheBreakState) {
      if (!record(state) || !record(state.models) || typeof state.lastActiveModel !== "string") continue;
      const model = state.models[state.lastActiveModel];
      if (!record(model) || !count(model.prompt_tokens)) continue;
      this.addModel(state.lastActiveModel);
      const tokens = model.prompt_tokens;
      this.promptTotal += tokens;
      usage.meanPromptTokens = this.promptTotal / ++usage.promptSamples;
      usage.maxPromptTokens = Math.max(usage.maxPromptTokens ?? 0, tokens);
      if (this.missingCache || model.cache_details_reported !== true ||
          !count(model.cache_read) || model.cache_read > tokens) {
        this.missingCache = true;
        usage.cachedInputTokens = usage.freshInputTokens = null;
      } else {
        usage.cachedInputTokens = (usage.cachedInputTokens ?? 0) + model.cache_read;
        usage.freshInputTokens = (usage.freshInputTokens ?? 0) + (tokens - model.cache_read);
      }
    }
  }

  private duplicate(kind: string, id: unknown) {
    if (typeof id !== "string" || !id) return false;
    const key = kind + "/" + id;
    if (this.seen.has(key)) return true;
    this.seen.add(key);
    return false;
  }

  private addModel(value: unknown) {
    if (typeof value === "string" && /^[\w./:-]{1,128}$/.test(value)) this.models.add(value);
  }
}
