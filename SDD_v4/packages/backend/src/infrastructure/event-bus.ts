import { EventEmitter } from "node:events";
import type { EventRecord } from "@sdd-v4/domain";

export class EventBus {
  private readonly emitter = new EventEmitter();

  publish(event: EventRecord): void {
    this.emitter.emit("event", event);
  }

  subscribe(listener: (event: EventRecord) => void): () => void {
    this.emitter.on("event", listener);
    return () => this.emitter.off("event", listener);
  }
}
