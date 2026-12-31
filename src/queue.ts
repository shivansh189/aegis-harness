import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ControlPlaneEventBus } from "./events.ts";
import type { FleetJob, JobPriority, RunResult } from "./types.ts";

const PRIORITY_RANK: Record<JobPriority, number> = {
  p0_incident: 0,
  normal: 1,
  batch: 2,
};

export interface FleetStatus {
  killSwitchActive: boolean;
  killSwitchReason?: string;
  killSwitchUpdatedAt?: string;
  maxConcurrency: number;
  runningCount: number;
  queuedCount: number;
  completedCount: number;
  failedCount: number;
  cancelledCount: number;
}

export type JobExecutor = (job: FleetJob) => Promise<RunResult>;

/**
 * Durable Asynchronous Enterprise Fleet Job Queue + Emergency Kill-Switch.
 *
 * - Priority lanes (`p0_incident` > `normal` > `batch`)
 * - Bounded concurrent worker pool (`maxConcurrency`)
 * - Automatic retry on transient failures
 * - Instant Emergency Fleet Kill-Switch halting all queued dispatch
 * - Automatic Pull Request Draft generation on completion
 */
export class FleetJobQueue {
  private readonly storePath: string;
  private readonly jobs = new Map<string, FleetJob>();
  private readonly executor: JobExecutor;
  private readonly eventBus?: ControlPlaneEventBus;
  private readonly maxConcurrency: number;
  private runningCount = 0;
  private killSwitchActive = false;
  private killSwitchReason?: string;
  private killSwitchUpdatedAt?: string;
  private closed = false;
  private readonly retryTimers = new Set<NodeJS.Timeout>();

  constructor(params: {
    runsBaseDir: string;
    executor: JobExecutor;
    eventBus?: ControlPlaneEventBus;
    maxConcurrency?: number;
  }) {
    mkdirSync(params.runsBaseDir, { recursive: true });
    this.storePath = resolve(params.runsBaseDir, "fleet-jobs.json");
    this.executor = params.executor;
    this.eventBus = params.eventBus;
    this.maxConcurrency = Math.max(1, params.maxConcurrency ?? 2);
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (!existsSync(this.storePath)) return;
    try {
      const items = JSON.parse(readFileSync(this.storePath, "utf8")) as FleetJob[];
      for (const j of items) {
        // Any job left "running" from a prior crash is marked failed cleanly
        if (j.status === "running") {
          j.status = "failed";
          j.error = "Interrupted by server restart";
        }
        this.jobs.set(j.jobId, j);
      }
    } catch {
      // ignore corrupted file
    }
  }

  private persist(): void {
    writeFileSync(
      this.storePath,
      JSON.stringify(Array.from(this.jobs.values()).slice(-100), null, 2),
      "utf8",
    );
  }

  enqueue(input: {
    tenantId: string;
    task: string;
    repoPath: string;
    priority?: JobPriority;
    source?: FleetJob["source"];
    maxRetries?: number;
    metadata?: Record<string, unknown>;
  }): { job: FleetJob; queuePosition: number } {
    if (this.killSwitchActive) {
      throw new Error(
        `Emergency Fleet Kill-Switch is ACTIVE (${this.killSwitchReason ?? "operator halt"}). Disable kill-switch before enqueuing jobs.`,
      );
    }

    const job: FleetJob = {
      jobId: `job_${randomUUID().slice(0, 8)}`,
      tenantId: input.tenantId,
      priority: input.priority ?? "normal",
      source: input.source ?? "api",
      status: "queued",
      task: input.task,
      repoPath: input.repoPath,
      createdAt: new Date().toISOString(),
      attempts: 0,
      maxRetries: input.maxRetries ?? 1,
      metadata: input.metadata,
    };

    this.jobs.set(job.jobId, job);
    this.persist();
    this.emitFleetEvent(job.jobId, job.tenantId, { action: "job_queued", job });

    const queuePosition = this.getQueuedSorted().findIndex((j) => j.jobId === job.jobId) + 1;
    queueMicrotask(() => this.drain());
    return { job: structuredClone(job), queuePosition };
  }

  cancelJob(jobId: string): FleetJob | null {
    const job = this.jobs.get(jobId);
    if (!job) return null;
    if (job.status === "queued" || job.status === "running") {
      job.status = "cancelled";
      job.finishedAt = new Date().toISOString();
      job.error = "Cancelled by operator";
      this.persist();
      this.emitFleetEvent(job.jobId, job.tenantId, { action: "job_cancelled", job });
    }
    return structuredClone(job);
  }

  setKillSwitch(active: boolean, reason = "Operator emergency halt"): FleetStatus {
    this.killSwitchActive = active;
    this.killSwitchReason = active ? reason : undefined;
    this.killSwitchUpdatedAt = new Date().toISOString();

    if (active) {
      for (const job of this.jobs.values()) {
        if (job.status === "queued") {
          job.status = "cancelled";
          job.finishedAt = new Date().toISOString();
          job.error = `Halted by Emergency Fleet Kill-Switch: ${reason}`;
        }
      }
      this.persist();
    } else {
      queueMicrotask(() => this.drain());
    }

    const status = this.getStatus();
    this.emitFleetEvent(undefined, undefined, { action: "kill_switch_changed", fleet: status });
    return status;
  }

  getJob(jobId: string): FleetJob | undefined {
    const j = this.jobs.get(jobId);
    return j ? structuredClone(j) : undefined;
  }

  listJobs(tenantId?: string): FleetJob[] {
    let all = Array.from(this.jobs.values());
    if (tenantId) all = all.filter((j) => j.tenantId === tenantId);
    return all
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((j) => structuredClone(j));
  }

  getStatus(): FleetStatus {
    const all = Array.from(this.jobs.values());
    return {
      killSwitchActive: this.killSwitchActive,
      killSwitchReason: this.killSwitchReason,
      killSwitchUpdatedAt: this.killSwitchUpdatedAt,
      maxConcurrency: this.maxConcurrency,
      runningCount: this.runningCount,
      queuedCount: all.filter((j) => j.status === "queued").length,
      completedCount: all.filter((j) => j.status === "completed").length,
      failedCount: all.filter((j) => j.status === "failed").length,
      cancelledCount: all.filter((j) => j.status === "cancelled").length,
    };
  }

  private getQueuedSorted(): FleetJob[] {
    return Array.from(this.jobs.values())
      .filter((j) => j.status === "queued")
      .sort((a, b) => {
        const pDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
        return pDiff !== 0 ? pDiff : a.createdAt.localeCompare(b.createdAt);
      });
  }

  shutdown(): void {
    this.closed = true;
    for (const t of this.retryTimers) clearTimeout(t);
    this.retryTimers.clear();
  }

  private drain(): void {
    if (this.closed || this.killSwitchActive) return;
    while (this.runningCount < this.maxConcurrency) {
      const next = this.getQueuedSorted()[0];
      if (!next) break;
      this.startJob(next);
    }
  }

  private startJob(job: FleetJob): void {
    this.runningCount += 1;
    job.status = "running";
    job.startedAt = new Date().toISOString();
    job.attempts += 1;
    this.persist();
    this.emitFleetEvent(job.jobId, job.tenantId, { action: "job_started", job });

    this.executor(structuredClone(job))
      .then((run) => {
        if (job.status === "cancelled") return;
        job.runId = run.runId;
        job.status = run.status === "failed" || run.status === "budget_exceeded" ? "failed" : "completed";
        job.finishedAt = new Date().toISOString();
        job.prDraft = buildPrDraft(job, run);
        this.persist();
        this.emitFleetEvent(job.jobId, job.tenantId, { action: "job_finished", job, runId: run.runId });
      })
      .catch((err) => {
        if (job.status === "cancelled" || this.closed) return;
        if (job.attempts <= job.maxRetries && !this.killSwitchActive) {
          const backoffMs = 150 * Math.pow(2, Math.max(0, job.attempts - 1));
          job.error = `Retry scheduled in ${backoffMs}ms after error: ${String(err)}`;
          this.persist();
          const timer = setTimeout(() => {
            this.retryTimers.delete(timer);
            if (!this.closed && !this.killSwitchActive && job.status !== "cancelled") {
              job.status = "queued";
              this.persist();
              this.drain();
            }
          }, backoffMs);
          this.retryTimers.add(timer);
        } else {
          job.status = "failed";
          job.finishedAt = new Date().toISOString();
          job.error = String(err);
          this.persist();
        }
        this.emitFleetEvent(job.jobId, job.tenantId, { action: "job_failed", job });
      })
      .finally(() => {
        this.runningCount = Math.max(0, this.runningCount - 1);
        this.drain();
      });
  }

  private emitFleetEvent(
    jobId: string | undefined,
    tenantId: string | undefined,
    payload: Record<string, unknown>,
  ): void {
    this.eventBus?.publish({
      type: "billing_updated",
      runId: jobId,
      tenantId,
      timestamp: new Date().toISOString(),
      payload: { fleetEvent: true, ...payload },
    });
  }
}

function buildPrDraft(job: FleetJob, run: RunResult): FleetJob["prDraft"] {
  const shortTask = job.task.slice(0, 72).replace(/\s+/g, " ");
  const branchName = `aegis/${job.jobId}-${run.runId.slice(-6)}`;
  const bodyMarkdown = [
    `## Autonomous Pull Request Draft — AegisHarness v3`,
    `- **Job ID:** \`${job.jobId}\` (Source: \`${job.source}\`, Priority: \`${job.priority}\`)`,
    `- **Verified Run ID:** \`${run.runId}\``,
    `- **Deterministic Test Gate:** ${run.testsPassed ? "PASSED" : "FAILED"}`,
    `- **Adversarial Verifier:** ${run.verifierPassed ? "APPROVED" : "NEEDS REVIEW"}`,
    `- **Parallel Swarm Consensus:** ${run.subagents.length} specialist worker(s) passed`,
    `- **Zero-Trust Security:** ${run.blockedAttacks} attack(s) blocked/quarantined · SHA-256 Ledger: ${run.auditChainValid ? "VERIFIED" : "INVALID"}`,
    `- **Cost Governance:** $${run.meter.costUsd.toFixed(5)} (${run.meter.savingsPct}% cheaper than frontier-only baseline)`,
    "",
    "### Unified Diff Preview",
    "```diff",
    run.finalDiff.slice(0, 2500) || "(no diff)",
    "```",
  ].join("\n");

  return {
    title: `[AegisHarness] ${shortTask}`,
    branchName,
    bodyMarkdown,
  };
}
