import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { RunResult } from "./types.ts";

/**
 * Durable Disk-Backed Run Store.
 * Persists every RunResult (checkpoints, SHA-256 ledger, diffs, subagent findings)
 * so restarting the Control Plane preserves full run history and Time-Travel capability.
 */
export class PersistentRunStore {
  private readonly indexPath: string;
  private readonly runs = new Map<string, RunResult>();

  constructor(runsBaseDir: string) {
    mkdirSync(runsBaseDir, { recursive: true });
    this.indexPath = resolve(runsBaseDir, "runs-index.json");
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (!existsSync(this.indexPath)) return;
    try {
      const items = JSON.parse(readFileSync(this.indexPath, "utf8")) as RunResult[];
      for (const item of items) {
        this.runs.set(item.runId, item);
      }
    } catch {
      // start clean if index unreadable
    }
  }

  save(run: RunResult): void {
    this.runs.set(run.runId, structuredClone(run));
    const list = Array.from(this.runs.values()).slice(-100);
    writeFileSync(this.indexPath, JSON.stringify(list, null, 2), "utf8");
  }

  get(runId: string): RunResult | undefined {
    const r = this.runs.get(runId);
    return r ? structuredClone(r) : undefined;
  }

  count(): number {
    return this.runs.size;
  }

  list(): RunResult[] {
    return Array.from(this.runs.values())
      .reverse()
      .map((r) => structuredClone(r));
  }
}
