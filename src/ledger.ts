import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { DistilledRule, LedgerEvent, LedgerEventKind, MeterSnapshot } from "./types.ts";

const GENESIS_HASH = "GENESIS_00000000000000000000000000000000";

/**
 * Cryptographically Hash-Chained Event Ledger (SOC2 / Enterprise Audit Trail)
 * with durable disk rehydration (`openExisting`) + Persistent Self-Improving Rule Store.
 */
export class AuditLedger {
  readonly runId: string;
  readonly ledgerFilePath: string;
  private readonly events: LedgerEvent[] = [];
  private prevHash = GENESIS_HASH;

  constructor(runId: string, runsBaseDir: string, options?: { resumeExisting?: boolean }) {
    this.runId = runId;
    this.ledgerFilePath = resolve(runsBaseDir, runId, "ledger.jsonl");
    mkdirSync(dirname(this.ledgerFilePath), { recursive: true });

    if (options?.resumeExisting && existsSync(this.ledgerFilePath)) {
      const lines = readFileSync(this.ledgerFilePath, "utf8")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      for (const line of lines) {
        const parsed = JSON.parse(line) as LedgerEvent;
        this.events.push(parsed);
        this.prevHash = parsed.hash;
      }
      return;
    }

    writeFileSync(this.ledgerFilePath, "", "utf8");
  }

  static openExisting(runId: string, runsBaseDir: string): AuditLedger {
    return new AuditLedger(runId, runsBaseDir, { resumeExisting: true });
  }

  append(params: {
    kind: LedgerEventKind;
    phase: string;
    summary: string;
    data?: Record<string, unknown>;
    gitCommit?: string;
    meter?: MeterSnapshot;
  }): LedgerEvent {
    const seq = this.events.length + 1;
    const timestamp = new Date().toISOString();
    const data = structuredClone(params.data ?? {});
    const payload = JSON.stringify({
      seq,
      timestamp,
      runId: this.runId,
      kind: params.kind,
      phase: params.phase,
      summary: params.summary,
      data,
      gitCommit: params.gitCommit ?? null,
      prevHash: this.prevHash,
    });
    const hash = createHash("sha256").update(payload).digest("hex");

    const event: LedgerEvent = {
      seq,
      timestamp,
      runId: this.runId,
      kind: params.kind,
      phase: params.phase,
      summary: params.summary,
      data,
      gitCommit: params.gitCommit,
      meter: params.meter ? structuredClone(params.meter) : undefined,
      prevHash: this.prevHash,
      hash,
    };

    this.prevHash = hash;
    this.events.push(event);
    appendFileSync(this.ledgerFilePath, JSON.stringify(event) + "\n", "utf8");
    return event;
  }

  getEvents(): LedgerEvent[] {
    return this.events.map((e) => structuredClone(e));
  }

  verifyIntegrity(): boolean {
    let expectedPrev = GENESIS_HASH;
    for (const ev of this.events) {
      if (ev.prevHash !== expectedPrev) return false;
      const payload = JSON.stringify({
        seq: ev.seq,
        timestamp: ev.timestamp,
        runId: ev.runId,
        kind: ev.kind,
        phase: ev.phase,
        summary: ev.summary,
        data: ev.data,
        gitCommit: ev.gitCommit ?? null,
        prevHash: ev.prevHash,
      });
      const recomputed = createHash("sha256").update(payload).digest("hex");
      if (recomputed !== ev.hash) return false;
      expectedPrev = ev.hash;
    }
    return true;
  }
}

export class RuleMemoryStore {
  private readonly storePath: string;

  constructor(runsBaseDir: string) {
    this.storePath = resolve(runsBaseDir, "distilled-rules.json");
    mkdirSync(runsBaseDir, { recursive: true });
  }

  loadRules(repoId: string): DistilledRule[] {
    if (!existsSync(this.storePath)) return [];
    try {
      const all = JSON.parse(readFileSync(this.storePath, "utf8")) as DistilledRule[];
      return all.filter((r) => r.repoId === repoId);
    } catch {
      return [];
    }
  }

  saveRule(input: {
    repoId: string;
    sourceRunId: string;
    trigger: string;
    rule: string;
    confidence: number;
  }): DistilledRule {
    let all: DistilledRule[] = [];
    if (existsSync(this.storePath)) {
      try {
        all = JSON.parse(readFileSync(this.storePath, "utf8")) as DistilledRule[];
      } catch {
        all = [];
      }
    }

    const existing = all.find((r) => r.repoId === input.repoId && r.rule === input.rule);
    if (existing) return existing;

    const entry: DistilledRule = {
      id: `rule_${randomUUID().slice(0, 8)}`,
      repoId: input.repoId,
      createdAt: new Date().toISOString(),
      sourceRunId: input.sourceRunId,
      trigger: input.trigger,
      rule: input.rule,
      confidence: input.confidence,
    };
    all.push(entry);
    writeFileSync(this.storePath, JSON.stringify(all, null, 2), "utf8");
    return entry;
  }
}
