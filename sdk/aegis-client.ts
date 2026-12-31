import { createHmac } from "node:crypto";
import type { BackupSnapshotInfo, FeatureFlags } from "../src/platform.ts";
import type { PublishPrResult } from "../src/integrations/github-pr.ts";
import type { FaultLocalizationReport } from "../src/analysis/fault-localizer.ts";
import type { MultiRepoEvalReport } from "../src/benchmark.ts";
import type { CausalDagReport } from "../src/orchestration/causal-dag.ts";
import type { OptimizerStatsReport } from "../src/optimizer.ts";
import type { FleetStatus } from "../src/queue.ts";
import type { RepoScanReport } from "../src/scanner.ts";
import type { AttestationVerifyResult, SignedAttestationBundle } from "../src/security/attestation.ts";
import type { MerkleInclusionProof } from "../src/security/merkle-proof.ts";
import type { VaultSecretMetadata } from "../src/security/vault.ts";
import type { ToolTelemetryEntry } from "../src/tools/tool-registry.ts";
import type { DeltaDebugResult, PatchChangeAtom } from "../src/verification/delta-debugger.ts";
import type { MutationTestReport } from "../src/verification/mutation-tester.ts";
import type {
  ApprovalTicket,
  FleetJob,
  JobPriority,
  PolicyEvaluationResult,
  RedTeamGauntletReport,
  RunResult,
  TenantUsageRecord,
} from "../src/types.ts";

export interface AegisClientOptions {
  baseUrl: string;
  apiKey?: string;
  tenantId?: string;
  adminApiKey?: string;
}

/**
 * Drop-in B2B TypeScript/Node Client SDK for renting AegisHarness v5.
 * Zero third-party dependencies — uses native fetch.
 */
export class AegisClient {
  private readonly baseUrl: string;
  private apiKey?: string;
  private tenantId?: string;
  private adminApiKey?: string;

  constructor(options: AegisClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.apiKey = options.apiKey;
    this.tenantId = options.tenantId;
    this.adminApiKey = options.adminApiKey;
  }

  setCredentials(creds: { apiKey?: string; tenantId?: string; adminApiKey?: string }): void {
    if (creds.apiKey !== undefined) this.apiKey = creds.apiKey;
    if (creds.tenantId !== undefined) this.tenantId = creds.tenantId;
    if (creds.adminApiKey !== undefined) this.adminApiKey = creds.adminApiKey;
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    const h: Record<string, string> = { "Content-Type": "application/json", ...(extra ?? {}) };
    if (this.apiKey) h["x-aegis-api-key"] = this.apiKey;
    if (this.tenantId) h["x-aegis-tenant"] = this.tenantId;
    if (this.adminApiKey) h["x-aegis-admin-key"] = this.adminApiKey;
    return h;
  }

  async health(): Promise<Record<string, unknown>> {
    return this.requestJson("GET", "/v1/health");
  }

  async getToolsHealth(): Promise<{ version: string; tools: ToolTelemetryEntry[] }> {
    return this.requestJson("GET", "/v1/harness/tools");
  }

  async createTenant(input: {
    tenantId: string;
    tenantName: string;
    plan?: "starter" | "growth" | "enterprise";
    monthlyBudgetUsd?: number;
    rateLimitRpm?: number;
  }): Promise<{ tenant: Record<string, unknown>; apiKey: string }> {
    return this.requestJson("POST", "/v1/tenants", input);
  }

  async run(input: {
    task: string;
    repoPath?: string;
    mode?: "aegis" | "naive_baseline";
    maxBudgetUsd?: number;
    enableMcp?: boolean;
    enableSwarm?: boolean;
    requireFinalApproval?: boolean;
    approvalWebhookUrl?: string;
    approvalWebhookSecret?: string;
    idempotencyKey?: string;
  }): Promise<{ run: RunResult }> {
    const { idempotencyKey, ...body } = input;
    return this.requestJson(
      "POST",
      "/v1/runs",
      body,
      idempotencyKey ? { "idempotency-key": idempotencyKey } : undefined,
    );
  }

  async getRun(runId: string): Promise<{ run: RunResult }> {
    return this.requestJson("GET", `/v1/runs/${encodeURIComponent(runId)}`);
  }

  async fork(
    runId: string,
    commitHash: string,
    options?: { task?: string; requireFinalApproval?: boolean },
  ): Promise<{ parentRunId: string; forkedFromCommit: string; run: RunResult }> {
    return this.requestJson("POST", `/v1/runs/${encodeURIComponent(runId)}/fork`, {
      commitHash,
      ...(options ?? {}),
    });
  }

  async rewind(runId: string, commitHash: string): Promise<{ run: RunResult }> {
    return this.requestJson("POST", `/v1/runs/${encodeURIComponent(runId)}/rewind`, {
      commitHash,
    });
  }

  async decideApproval(
    ticketId: string,
    decision: "approved" | "denied",
    resolvedBy: string,
    comment?: string,
  ): Promise<{ ticket: ApprovalTicket; run: RunResult | null }> {
    return this.requestJson("POST", `/v1/approvals/${encodeURIComponent(ticketId)}/decision`, {
      decision,
      resolvedBy,
      comment,
    });
  }

  // --- v3 Async Fleet Queue & Emergency Kill-Switch ---

  async enqueueJob(input: {
    task: string;
    repoPath?: string;
    priority?: JobPriority;
    metadata?: Record<string, unknown>;
    idempotencyKey?: string;
  }): Promise<{ job: FleetJob; queuePosition: number }> {
    const { idempotencyKey, ...body } = input;
    return this.requestJson(
      "POST",
      "/v1/jobs",
      body,
      idempotencyKey ? { "idempotency-key": idempotencyKey } : undefined,
    );
  }

  async getJob(jobId: string): Promise<{ job: FleetJob }> {
    return this.requestJson("GET", `/v1/jobs/${encodeURIComponent(jobId)}`);
  }

  async listJobs(): Promise<{ fleet: FleetStatus; jobs: FleetJob[] }> {
    return this.requestJson("GET", "/v1/jobs");
  }

  async cancelJob(jobId: string): Promise<{ job: FleetJob }> {
    return this.requestJson("POST", `/v1/jobs/${encodeURIComponent(jobId)}/cancel`);
  }

  async waitForJob(jobId: string, timeoutMs = 45_000, pollMs = 350): Promise<FleetJob> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const { job } = await this.getJob(jobId);
        if (job.status === "completed" || job.status === "failed" || job.status === "cancelled") {
          return job;
        }
      } catch (err) {
        // Retry transient socket resets while server is busy running child processes
        const msg = String(err);
        if (!msg.includes("fetch failed") && !msg.includes("ECONNRESET")) {
          throw err;
        }
      }
      await new Promise((r) => setTimeout(r, pollMs));
    }
    throw new Error(`Timed out waiting for fleet job ${jobId}`);
  }

  async getFleetStatus(): Promise<{ fleet: FleetStatus; jobs: FleetJob[] }> {
    return this.requestJson("GET", "/v1/fleet/status");
  }

  async setKillSwitch(active: boolean, reason?: string): Promise<{ fleet: FleetStatus }> {
    return this.requestJson("POST", "/v1/fleet/kill-switch", { active, reason });
  }

  // --- v3 Webhooks, Red-Team Gauntlet, & Policy-as-Code ---

  async sendGitHubWebhook(
    payload: Record<string, unknown>,
    options?: { eventType?: string; secret?: string },
  ): Promise<{ accepted: boolean; reason: string; job?: FleetJob }> {
    const raw = JSON.stringify(payload);
    const extra: Record<string, string> = {
      "x-github-event": options?.eventType ?? "issues",
    };
    if (options?.secret) {
      extra["x-hub-signature-256"] = `sha256=${createHmac("sha256", options.secret).update(raw).digest("hex")}`;
    }
    const res = await fetch(`${this.baseUrl}/v1/webhooks/github`, {
      method: "POST",
      headers: this.headers(extra),
      body: raw,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`GitHub webhook failed (${res.status}): ${text}`);
    return JSON.parse(text) as { accepted: boolean; reason: string; job?: FleetJob };
  }

  async sendJiraWebhook(
    payload: Record<string, unknown>,
  ): Promise<{ accepted: boolean; reason: string; job?: FleetJob }> {
    return this.requestJson("POST", "/v1/webhooks/jira", payload);
  }

  async runRedTeamGauntlet(): Promise<RedTeamGauntletReport> {
    return this.requestJson("POST", "/v1/redteam");
  }

  async evaluatePolicy(
    diff: string,
    maxDiffLines?: number,
  ): Promise<{ evaluation: PolicyEvaluationResult }> {
    return this.requestJson("POST", "/v1/policies/evaluate", { diff, maxDiffLines });
  }

  async runMultiRepoEval(): Promise<MultiRepoEvalReport> {
    return this.requestJson("POST", "/v1/eval");
  }

  async getBillingUsage(): Promise<{
    tenants: TenantUsageRecord[];
    totals: {
      totalRuns: number;
      totalRevenueUsd: number;
      totalPlatformMarginUsd: number;
      totalCustomerSavingsUsd: number;
      totalAttacksBlocked: number;
    };
  }> {
    return this.requestJson("GET", "/v1/billing/usage");
  }

  // --- v4 Ed25519 Attestation, Repo Scanner, Bandit Optimizer, & OTLP/Prometheus ---

  async getPublicKey(): Promise<{ algorithm: string; keyId: string; publicKeyPem: string }> {
    return this.requestJson("GET", "/v1/public-key");
  }

  async getAttestation(runId: string): Promise<SignedAttestationBundle> {
    return this.requestJson("GET", `/v1/runs/${encodeURIComponent(runId)}/attestation`);
  }

  async verifyAttestation(bundle: SignedAttestationBundle): Promise<AttestationVerifyResult> {
    return this.requestJson("POST", "/v1/attestations/verify", bundle);
  }

  async getRunTrace(runId: string): Promise<Record<string, unknown>> {
    return this.requestJson("GET", `/v1/runs/${encodeURIComponent(runId)}/trace`);
  }

  async getOptimizerStats(): Promise<OptimizerStatsReport> {
    return this.requestJson("GET", "/v1/optimizer/stats");
  }

  async scanRepo(repoPath?: string): Promise<{ report: RepoScanReport }> {
    return this.requestJson("POST", "/v1/repos/scan", { repoPath });
  }

  async getPrometheusMetrics(): Promise<string> {
    const res = await fetch(`${this.baseUrl}/metrics`, { headers: this.headers() });
    if (!res.ok) throw new Error(`Metrics fetch failed (${res.status})`);
    return res.text();
  }

  // --- v5 Encrypted Write-Only Vault, Live Judge Attack Sandbox, & GitHub PR Publisher ---

  async storeVaultSecret(input: {
    host: string;
    secretValue: string;
    headerName?: string;
    tenantId?: string;
  }): Promise<{ stored: boolean; encryption: string; metadata: VaultSecretMetadata }> {
    return this.requestJson("POST", "/v1/vault/secrets", input);
  }

  async listVaultSecrets(): Promise<{
    encryption: string;
    writeOnly: boolean;
    secrets: VaultSecretMetadata[];
  }> {
    return this.requestJson("GET", "/v1/vault/secrets");
  }

  async testCustomAttack(input: {
    attackType: "shell" | "proxy" | "diff" | "prompt_injection";
    payload: string;
  }): Promise<{
    attackType: string;
    blocked: boolean;
    category: string;
    severity: string;
    actionTaken: string;
    evidence: string;
  }> {
    return this.requestJson("POST", "/v1/sandbox/attack-test", input);
  }

  async publishJobPr(
    jobId: string,
    options?: { repository?: string; baseBranch?: string; dryRun?: boolean },
  ): Promise<PublishPrResult> {
    return this.requestJson("POST", `/v1/jobs/${encodeURIComponent(jobId)}/publish-pr`, options ?? {});
  }

  // --- v6 Feature Flags, Backups, Expiring Signed Auditor URLs, & Error Telemetry ---

  async getFlags(): Promise<{ flags: FeatureFlags }> {
    return this.requestJson("GET", "/v1/flags");
  }

  async updateFlags(patch: Partial<FeatureFlags>): Promise<{ flags: FeatureFlags }> {
    return this.requestJson("POST", "/v1/flags", patch);
  }

  async createBackup(): Promise<{ backup: BackupSnapshotInfo }> {
    return this.requestJson("POST", "/v1/admin/backup");
  }

  async createShareLink(
    runId: string,
    expiresInSec = 900,
  ): Promise<{ runId: string; signedPath: string; signedUrl: string; expiresAt: string }> {
    return this.requestJson("POST", `/v1/runs/${encodeURIComponent(runId)}/share-link`, {
      expiresInSec,
    });
  }

  async exportComplianceReport(runId: string): Promise<string> {
    const res = await fetch(
      `${this.baseUrl}/v1/runs/${encodeURIComponent(runId)}/compliance-report`,
      { headers: this.headers() },
    );
    if (!res.ok) {
      throw new Error(`Compliance report error (${res.status}): ${await res.text()}`);
    }
    return res.text();
  }

  // --- v10 Foundational CS Paper APIs: SBFL + Tarjan SCC, Mutation Gate, ddmin, Merkle Proofs, Vector-Clock Causal DAG ---

  async faultLocalize(input?: {
    repoPath?: string;
    taskHint?: string;
    testCommand?: string;
  }): Promise<{ report: FaultLocalizationReport }> {
    return this.requestJson("POST", "/v1/analysis/fault-localize", input ?? {});
  }

  async runMutationTest(input?: {
    repoPath?: string;
    diffText?: string;
    targetFiles?: string[];
    maxMutants?: number;
  }): Promise<{ report: MutationTestReport }> {
    return this.requestJson("POST", "/v1/verification/mutation-test", input ?? {});
  }

  async minimizePatch(input: {
    repoPath?: string;
    changes: PatchChangeAtom[];
    testCommand?: string;
  }): Promise<{ result: DeltaDebugResult<PatchChangeAtom> }> {
    return this.requestJson("POST", "/v1/verification/delta-minimize", input);
  }

  async getMerkleProof(
    runId: string,
    index = 0,
  ): Promise<{ runId: string; merkleRoot: string; treeDepth: number; proof: MerkleInclusionProof }> {
    return this.requestJson(
      "GET",
      `/v1/runs/${encodeURIComponent(runId)}/merkle-proof?index=${encodeURIComponent(String(index))}`,
    );
  }

  async verifyMerkleProof(
    proof: MerkleInclusionProof,
  ): Promise<{ valid: boolean; computedRoot: string; reason: string }> {
    return this.requestJson("POST", "/v1/merkle/verify", proof);
  }

  async getCausalDag(runId: string): Promise<{ runId: string; dag: CausalDagReport }> {
    return this.requestJson("GET", `/v1/runs/${encodeURIComponent(runId)}/causal-dag`);
  }

  private async requestJson<T>(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders?: Record<string, string>,
  ): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: this.headers(extraHeaders),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`AegisClient ${method} ${path} failed (${res.status}): ${text}`);
    }
    return JSON.parse(text) as T;
  }
}
