import { StringDecoder } from "node:string_decoder";
import type { AgentToolTrace } from "@sdd-v4/domain";

export class ToolTrace {
  private readonly decoder = new StringDecoder("utf8");
  private readonly calls = new Map<string, AgentToolTrace>();
  private pending = "";
  private discard = false;
  truncated = false;

  write(chunk: Buffer): void {
    const parts = this.decoder.write(chunk).split("\n");
    for (let index = 0; index < parts.length; index++) {
      const part = parts[index]!;
      if (this.pending.length + part.length > 256_000) {
        this.pending = "";
        this.discard = this.truncated = true;
      }
      if (!this.discard) this.pending += part;
      if (index === parts.length - 1) break;
      if (!this.discard) this.ingest(this.pending);
      this.pending = "";
      this.discard = false;
    }
  }

  finish(): void {
    if (!this.discard) this.ingest(this.pending + this.decoder.end());
    this.pending = "";
  }

  snapshot(): AgentToolTrace[] {
    return [...this.calls.values()].map(call => ({...call}));
  }

  private ingest(line: string): void {
    try {
      const event = JSON.parse(line);
      const data = event?.data;
      const id: unknown = data?.toolCallId;
      if (typeof id !== "string" || !/^[\w-]{1,128}$/.test(id)) return;
      if (event.type === "tool.execution_start") {
        if (this.calls.has(id)) return;
        if (this.calls.size >= 256) {
          this.truncated = true;
          return;
        }
        const names = ["read","write","view","edit","shell","bash","grep","rg","glob","create","apply_patch"];
        const matched = names.find(known => known === data.toolName);
        const name = matched === "rg" ? "grep" : matched
          ?? (typeof data.toolName === "string" && data.toolName.startsWith("playwright-") ? "playwright"
            : typeof data.toolName === "string" && data.toolName.startsWith("computer-use-") ? "computer-use"
              : "other");
        this.calls.set(id,{ id, name, result:"pending" });
      }
      if (event.type === "tool.execution_complete") {
        const call = this.calls.get(id);
        if (call && typeof data.success === "boolean") call.result = data.success ? "ok" : "failed";
      }
    } catch {
      // Ignore diagnostic lines and incomplete JSON.
    }
  }
}
