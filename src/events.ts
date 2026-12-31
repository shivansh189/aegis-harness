import { EventEmitter } from "node:events";
import type { LedgerEvent } from "./types.ts";

export interface StreamEventEnvelope {
  type: "ledger_event" | "approval_updated" | "billing_updated";
  runId?: string;
  tenantId?: string;
  timestamp: string;
  payload: unknown;
}

/**
 * Real-Time Control Plane Event Bus powering SSE live streaming to the Dashboard and SDK clients.
 */
export class ControlPlaneEventBus {
  private readonly emitter = new EventEmitter();
  private readonly recentEvents: StreamEventEnvelope[] = [];
  private readonly maxBuffer = 200;

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  emitLedgerEvent(event: LedgerEvent, tenantId?: string): void {
    this.publish({
      type: "ledger_event",
      runId: event.runId,
      tenantId,
      timestamp: event.timestamp,
      payload: event,
    });
  }

  publish(envelope: StreamEventEnvelope): void {
    this.recentEvents.push(envelope);
    if (this.recentEvents.length > this.maxBuffer) {
      this.recentEvents.shift();
    }
    this.emitter.emit("event", envelope);
  }

  subscribe(listener: (envelope: StreamEventEnvelope) => void): () => void {
    this.emitter.on("event", listener);
    return () => {
      this.emitter.off("event", listener);
    };
  }

  getRecent(limit = 40): StreamEventEnvelope[] {
    return this.recentEvents.slice(-limit);
  }
}
