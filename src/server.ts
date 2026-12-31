import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPageRankRepoMap } from "./aci/repo-map.ts";
import { AegisLmKnowledgeEngine } from "./aegislm-engine.ts";
import { localizeRepositoryFaults } from "./analysis/fault-localizer.ts";
import { ApprovalManager } from "./approvals.ts";
import { AegisChatHarness } from "./chat-harness.ts";
import {
  runBenchmarkRace,
  runMultiRepoEvalSuite,
  type BenchmarkRaceReport,
  type MultiRepoEvalReport,
} from "./benchmark.ts";
import {
  DEFAULT_ENTERPRISE_POLICY,
  executeBlueprintRun,
  forkBlueprintRun,
  rehydrateRunHandle,
  type ActiveRunHandle,
} from "./blueprint.ts";
import { renderMinifiedDashboardHtml } from "./dashboard.ts";
import { ControlPlaneEventBus } from "./events.ts";
import {
  IdempotencyStore,
  logStructured,
  PrecompressedAsset,
  ResponseMicroCache,
  sendOptimizedResponse,
  SignedUrlAuthority,
  TelemetryMonitor,
} from "./http-middleware.ts";
import { publishGitHubPullRequest } from "./integrations/github-pr.ts";
import {
  parseGitHubWebhook,
  parseJiraWebhook,
  verifyGitHubHmac,
} from "./integrations/webhooks.ts";
import { RuleMemoryStore } from "./ledger.ts";
import { EpisodicReflexionStore } from "./memory/episodic-reflexion.ts";
import { exportOpenTelemetryTrace, renderPrometheusMetrics } from "./observability.ts";
import { executeBestOfNTournament } from "./orchestration/best-of-n.ts";
import { buildCausalDagFromRun } from "./orchestration/causal-dag.ts";
import { BanditRoutingOptimizer } from "./optimizer.ts";
import { BackupArchiveManager, FeatureFlagStore, paginateArray } from "./platform.ts";
import { detectConfiguredFailoverOrder } from "./providers/failover.ts";
import { FleetJobQueue } from "./queue.ts";
import { generateComplianceAuditReport } from "./reports.ts";
import { detectAvailableProvider } from "./router.ts";
import { scanRepository } from "./scanner.ts";
import { AttestationAuthority, type SignedAttestationBundle } from "./security/attestation.ts";
import { DockerContainerBackend } from "./security/backends.ts";
import {
  buildMerkleTreeFromLedger,
  generateMerkleInclusionProof,
  verifyMerkleInclusionProof,
  type MerkleInclusionProof,
} from "./security/merkle-proof.ts";
import { evaluateDiffPolicy } from "./security/policy-engine.ts";
import { BlindCredentialProxy } from "./security/proxy.ts";
import { runRedTeamGauntlet } from "./security/redteam.ts";
import { assertValidCommitHash, IsolatedWorkspaceSandbox } from "./security/sandbox.ts";
import { checkWafRequest } from "./security/ssrf.ts";
import { EncryptedSecretVault } from "./security/vault.ts";
import { PersistentRunStore } from "./store.ts";
import { TenantManager } from "./tenants.ts";
import { minimizePatchWithDdmin, type PatchChangeAtom } from "./verification/delta-debugger.ts";
import { runDiffMutationTest } from "./verification/mutation-tester.ts";
import type {
  JobPriority,
  ProviderKind,
  RedTeamGauntletReport,
  RunResult,
  TenantRecord,
} from "./types.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "..");

export interface ControlPlaneServerOptions {
  port?: number;
  host?: string;
  defaultRepoPath: string;
  runsBaseDir: string;
  provider?: ProviderKind;
  githubWebhookSecret?: string;
  maxFleetConcurrency?: number;
  adminApiKey?: string;
  requireAdminAuth?: boolean;
}

export interface ControlPlaneInstance {
  server: Server;
  url: string;
  defaultApiKey: string;
  adminApiKey: string;
  close: () => Promise<void>;
}

const MAX_JSON_BODY_BYTES = 1_048_576; // 1 MB

class HttpError extends Error {
  readonly statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

/**
 * AegisHarness v3.0 — Autonomous Enterprise Fleet Operating System Control Plane.
 *
 * - Async Priority Job Queue (`POST /v1/jobs`) + Emergency Fleet Kill-Switch
 * - GitHub (HMAC-SHA256 verified) & Jira Webhook Ingestion -> Auto PR Drafts
 * - Automated 8-Vector OWASP Red-Team Security Gauntlet (`POST /v1/redteam`)
 * - Policy-as-Code Declarative Diff Evaluator (`POST /v1/policies/evaluate`)
 * - Multi-Tenant API Keys, Cross-Tenant Isolation, SaaS Billing, SSE Live Stream,
 *   Parallel Swarm, RBAC MCP Gateway, Maker-Checker Webhooks, & Time-Travel Forking.
 */
export async function startControlPlaneServer(
  options: ControlPlaneServerOptions,
): Promise<ControlPlaneInstance> {
  const port = options.port ?? 4310;
  const host = options.host ?? "127.0.0.1";
  const activeHandles = new Map<string, ActiveRunHandle>();
  const runStore = new PersistentRunStore(options.runsBaseDir);
  const ruleStore = new RuleMemoryStore(options.runsBaseDir);
  const episodicMemory = new EpisodicReflexionStore(options.runsBaseDir);
  const approvals = new ApprovalManager(options.runsBaseDir);
  const tenants = new TenantManager(options.runsBaseDir, DEFAULT_ENTERPRISE_POLICY);
  const vault = new EncryptedSecretVault(options.runsBaseDir);
  const attestation = new AttestationAuthority(options.runsBaseDir);
  const optimizer = new BanditRoutingOptimizer(options.runsBaseDir);
  const featureFlags = new FeatureFlagStore(options.runsBaseDir);
  const backups = new BackupArchiveManager(options.runsBaseDir);
  const aegisLm = new AegisLmKnowledgeEngine(PROJECT_ROOT, options.runsBaseDir);
  const chatHarness = new AegisChatHarness({
    projectRoot: PROJECT_ROOT,
    runsBaseDir: options.runsBaseDir,
    defaultRepoPath: options.defaultRepoPath,
    knowledge: aegisLm,
  });
  const telemetry = new TelemetryMonitor();
  const idempotency = new IdempotencyStore();
  const eventBus = new ControlPlaneEventBus();
  const dockerProbe = new DockerContainerBackend();
  const sseClients = new Set<ServerResponse>();
  const githubSecret = options.githubWebhookSecret ?? process.env.AEGIS_GITHUB_WEBHOOK_SECRET;
  const adminApiKey =
    options.adminApiKey ?? process.env.AEGIS_ADMIN_KEY ?? `aegis_admin_${randomBytes(18).toString("hex")}`;
  const signedUrls = new SignedUrlAuthority(`${adminApiKey}:${attestation.keyId}`);
  const requireAdminAuth = Boolean(options.requireAdminAuth ?? process.env.AEGIS_REQUIRE_ADMIN_AUTH === "1");
  let lastRace: Omit<BenchmarkRaceReport, "handles"> | null = null;
  let lastEval: MultiRepoEvalReport | null = null;
  let lastRedTeam: RedTeamGauntletReport | null = null;
  const startedAt = Date.now();

  // Pre-compressed immutable static assets (Brotli Q9 + Gzip Q9 + static ETag — zero event-loop blocking!)
  const dashboardAsset = new PrecompressedAsset({
    body: renderMinifiedDashboardHtml(),
    contentType: "text/html; charset=utf-8",
    cacheControl: "public, max-age=0, must-revalidate",
    quality: 9,
  });
  const faviconAsset = new PrecompressedAsset({
    body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#000000"/><path d="M16 4l2.7 9.3L28 16l-9.3 2.7L16 28l-2.7-9.3L4 16l9.3-2.7L16 4z" fill="#facc15"/></svg>',
    contentType: "image/svg+xml",
    cacheControl: "public, max-age=604800, immutable",
  });
  const robotsAsset = new PrecompressedAsset({
    body: "User-agent: *\nAllow: /\n",
    contentType: "text/plain; charset=utf-8",
    cacheControl: "public, max-age=86400",
  });
  const healthMicroCache = new ResponseMicroCache(500);

  const registerCompletedHandle = (handle: ActiveRunHandle, recordBilling = true): void => {
    activeHandles.set(handle.result.runId, handle);
    runStore.save(handle.result);
    optimizer.recordRun(handle.result);
    healthMicroCache.invalidate();
    if (recordBilling) {
      const updatedUsage = tenants.recordRunBilling(handle.result);
      eventBus.publish({
        type: "billing_updated",
        runId: handle.result.runId,
        tenantId: handle.result.tenantId,
        timestamp: new Date().toISOString(),
        payload: updatedUsage,
      });
    }
  };

  const fleetQueue = new FleetJobQueue({
    runsBaseDir: options.runsBaseDir,
    eventBus,
    maxConcurrency: options.maxFleetConcurrency ?? 2,
    executor: async (job) => {
      const tenantRec = tenants.listTenants().find((t) => t.tenantId === job.tenantId);
      const policy = tenantRec?.policy ?? { ...DEFAULT_ENTERPRISE_POLICY, tenantId: job.tenantId };
      const handle = await executeBlueprintRun(
        {
          task: job.task,
          repoPath: job.repoPath,
          policy,
          mode: "aegis",
          provider: options.provider,
          testCommand: "node --test",
          enableMcp: true,
          enableSwarm: true,
        },
        options.runsBaseDir,
        { approvals, eventBus, vault },
      );
      registerCompletedHandle(handle, true);
      return handle.result;
    },
  });

  const resolveHandle = (runId: string): ActiveRunHandle | null => {
    const live = activeHandles.get(runId);
    if (live) return live;
    const stored = runStore.get(runId);
    if (!stored) return null;
    const tenantRec = tenants.listTenants().find((t) => t.tenantId === stored.tenantId);
    const policy = tenantRec?.policy ?? { ...DEFAULT_ENTERPRISE_POLICY, tenantId: stored.tenantId };
    try {
      const rehydrated = rehydrateRunHandle(stored, options.runsBaseDir, policy);
      activeHandles.set(runId, rehydrated);
      return rehydrated;
    } catch {
      return null;
    }
  };

  const enforceAdminRole = (req: IncomingMessage): void => {
    const provided =
      typeof req.headers["x-aegis-admin-key"] === "string"
        ? req.headers["x-aegis-admin-key"].trim()
        : undefined;
    if (!requireAdminAuth && !provided) return;
    if (!provided) {
      throw new HttpError(403, "Admin privileges required: missing x-aegis-admin-key header");
    }
    const a = Buffer.from(provided, "utf8");
    const b = Buffer.from(adminApiKey, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new HttpError(403, "Forbidden: invalid x-aegis-admin-key");
    }
  };

  const enforceTenantOwnership = (req: IncomingMessage, targetTenantId: string): void => {
    const apiKey =
      typeof req.headers["x-aegis-api-key"] === "string"
        ? req.headers["x-aegis-api-key"]
        : undefined;
    if (!apiKey) return;
    const auth = tenants.authenticate({ apiKey, consumeQuota: false });
    if (!auth.ok || !auth.tenant) {
      throw new HttpError(auth.statusCode ?? 401, auth.error ?? "Invalid API key");
    }
    if (auth.tenant.tenantId !== targetTenantId) {
      throw new HttpError(
        403,
        `Cross-tenant access denied: tenant "${auth.tenant.tenantId}" cannot access resources owned by "${targetTenantId}"`,
      );
    }
  };

  const validateSafeScanPath = (candidatePath: string): string => {
    const resolved = resolve(PROJECT_ROOT, candidatePath);
    const normalized = resolved.toLowerCase();
    const runsNorm = resolve(options.runsBaseDir).toLowerCase();
    const forbiddenSubstrings = [".aegis-runs", "\\windows", "/etc", "/root", "\\program files"];
    if (
      normalized === runsNorm ||
      normalized.startsWith(runsNorm + "\\") ||
      normalized.startsWith(runsNorm + "/") ||
      forbiddenSubstrings.some((bad) => normalized.includes(bad))
    ) {
      throw new HttpError(
        403,
        `Scanning protected control-plane or OS system directory is forbidden: ${resolved}`,
      );
    }
    return resolved;
  };

  const server = createServer(async (req, res) => {
    const reqStarted = Date.now();
    const requestId =
      typeof req.headers["x-request-id"] === "string" && req.headers["x-request-id"].trim()
        ? req.headers["x-request-id"].trim().slice(0, 64)
        : `req_${randomUUID().slice(0, 10)}`;
    const flags = featureFlags.getAll();

    const respondJson = (
      status: number,
      payload: unknown,
      opts?: { cacheControl?: string; extraHeaders?: Record<string, string> },
    ): void => {
      telemetry.recordLatency(Date.now() - reqStarted);
      sendOptimizedResponse({
        req,
        res,
        requestId,
        status,
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify(payload),
        cacheControl: opts?.cacheControl,
        enableCompression: flags.enableBrotliCompression,
        extraHeaders: opts?.extraHeaders,
      });
    };

    try {
      const rawReqUrl = req.url ?? "/";
      const waf = checkWafRequest(rawReqUrl);
      if (!waf.allowed) {
        throw new HttpError(400, waf.reason ?? "WAF rejected request");
      }

      const url = new URL(rawReqUrl, `http://${host}:${port}`);
      const method = req.method ?? "GET";
      if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
        healthMicroCache.invalidate();
      }

      // 0. Kubernetes Liveness (/healthz) & Readiness (/readyz) Probes
      if (method === "GET" && url.pathname === "/healthz") {
        respondJson(200, { status: "alive", version: "6.0.0", uptimeSec: Math.round((Date.now() - startedAt) / 1000) });
        return;
      }

      if (method === "GET" && url.pathname === "/readyz") {
        const fleet = fleetQueue.getStatus();
        if (fleet.killSwitchActive) {
          respondJson(503, { status: "not_ready", reason: "Emergency Fleet Kill-Switch is ACTIVE", fleet });
          return;
        }
        respondJson(200, { status: "ready", version: "6.0.0", fleet });
        return;
      }

      // 1. Live Interactive Control Plane v6 Dashboard (Pre-compressed Brotli Q9 + ETag + CSP!)
      if (method === "GET" && url.pathname === "/") {
        telemetry.recordLatency(Date.now() - reqStarted);
        dashboardAsset.serve(req, res, requestId, flags.enableBrotliCompression);
        return;
      }

      if (method === "GET" && url.pathname === "/favicon.ico") {
        faviconAsset.serve(req, res, requestId, flags.enableBrotliCompression);
        return;
      }

      if (method === "GET" && url.pathname === "/robots.txt") {
        robotsAsset.serve(req, res, requestId, flags.enableBrotliCompression);
        return;
      }

      // 2. Real-Time SSE Stream
      if (method === "GET" && url.pathname === "/v1/stream") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
          "X-Request-Id": requestId,
        });
        sseClients.add(res);
        res.write(`event: connected\ndata: ${JSON.stringify({ status: "connected", version: "6.0.0" })}\n\n`);

        for (const recent of eventBus.getRecent(20)) {
          res.write(`event: ${recent.type}\ndata: ${JSON.stringify(recent)}\n\n`);
        }

        const unsubscribe = eventBus.subscribe((envelope) => {
          if (!res.writableEnded) {
            res.write(`event: ${envelope.type}\ndata: ${JSON.stringify(envelope)}\n\n`);
          }
        });

        req.on("close", () => {
          unsubscribe();
          sseClients.delete(res);
        });
        return;
      }

      // v6 Feature Flags, Automated Backups, Error Tracking, & Expiring Signed Auditor URLs
      if (method === "GET" && url.pathname === "/v1/flags") {
        respondJson(200, { flags: featureFlags.getAll() });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/flags") {
        enforceAdminRole(req);
        const body = await readJsonBody(req);
        const updated = featureFlags.update(body as Record<string, boolean>);
        healthMicroCache.invalidate();
        respondJson(200, { flags: updated });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/admin/backup") {
        enforceAdminRole(req);
        const snapshot = backups.createBackup();
        healthMicroCache.invalidate();
        respondJson(201, { backup: snapshot });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/admin/backups") {
        enforceAdminRole(req);
        respondJson(200, { backups: backups.listBackups() });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/admin/errors") {
        enforceAdminRole(req);
        respondJson(200, {
          latency: telemetry.getLatencyStats(),
          errors: telemetry.getRecentErrors(30),
        });
        return;
      }

      const shareLinkMatch = /^\/v1\/runs\/([^/]+)\/share-link$/.exec(url.pathname);
      if (method === "POST" && shareLinkMatch) {
        const id = safeDecodeParam(shareLinkMatch[1]);
        const run = activeHandles.get(id)?.result ?? runStore.get(id);
        if (!run) throw new HttpError(404, "Run not found");
        enforceTenantOwnership(req, run.tenantId);
        const body = await readJsonBody(req);
        const expiresInSec = typeof body.expiresInSec === "number" ? body.expiresInSec : 900;
        const signed = signedUrls.signPath(`/v1/shared/compliance-report/${encodeURIComponent(id)}`, expiresInSec);
        respondJson(200, {
          runId: id,
          signedPath: signed.path,
          signedUrl: `http://${host}:${port}${signed.path}`,
          expiresAt: signed.expiresAt,
        });
        return;
      }

      const sharedReportMatch = /^\/v1\/shared\/compliance-report\/([^/]+)$/.exec(url.pathname);
      if (method === "GET" && sharedReportMatch) {
        const id = safeDecodeParam(sharedReportMatch[1]);
        const verification = signedUrls.verifyPath(
          url.pathname,
          url.searchParams.get("exp"),
          url.searchParams.get("sig"),
        );
        if (!verification.valid) {
          throw new HttpError(403, verification.reason);
        }
        const run = activeHandles.get(id)?.result ?? runStore.get(id);
        if (!run) throw new HttpError(404, "Run not found");
        telemetry.recordLatency(Date.now() - reqStarted);
        sendOptimizedResponse({
          req,
          res,
          requestId,
          status: 200,
          contentType: "text/markdown; charset=utf-8",
          body: generateComplianceAuditReport(run),
          cacheControl: "private, max-age=60",
          enableCompression: flags.enableBrotliCompression,
        });
        return;
      }

      // 3. Prometheus /metrics (with p50/p95/p99 latency!), Ed25519 Public Key, Optimizer, & Repo Scanner
      if (method === "GET" && url.pathname === "/metrics") {
        const text = renderPrometheusMetrics({
          runs: runStore.list(),
          billingTenants: tenants.getBillingSummary().tenants,
          fleet: fleetQueue.getStatus(),
          uptimeSec: Math.round((Date.now() - startedAt) / 1000),
          latency: telemetry.getLatencyStats(),
        });
        telemetry.recordLatency(Date.now() - reqStarted);
        sendOptimizedResponse({
          req,
          res,
          requestId,
          status: 200,
          contentType: "text/plain; version=0.0.4; charset=utf-8",
          body: text,
          enableCompression: flags.enableBrotliCompression,
        });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/public-key") {
        respondJson(
          200,
          { algorithm: "Ed25519", keyId: attestation.keyId, publicKeyPem: attestation.publicKeyPem },
          { cacheControl: "public, max-age=300" },
        );
        return;
      }

      if (method === "POST" && url.pathname === "/v1/attestations/verify") {
        const body = await readJsonBody(req);
        const result = attestation.verifyBundle(body as unknown as SignedAttestationBundle);
        sendJson(res, 200, result);
        return;
      }

      if (method === "GET" && url.pathname === "/v1/optimizer/stats") {
        sendJson(res, 200, optimizer.getStats());
        return;
      }

      if (method === "POST" && url.pathname === "/v1/repos/scan") {
        const apiKey =
          typeof req.headers["x-aegis-api-key"] === "string"
            ? req.headers["x-aegis-api-key"]
            : undefined;
        if (apiKey) {
          const auth = tenants.authenticate({ apiKey, consumeQuota: false });
          if (!auth.ok) throw new HttpError(auth.statusCode ?? 401, auth.error ?? "Invalid API key");
        }
        const body = await readJsonBody(req);
        const target =
          typeof body.repoPath === "string" && body.repoPath.trim()
            ? validateSafeScanPath(body.repoPath.trim())
            : options.defaultRepoPath;
        try {
          const report = scanRepository(target);
          sendJson(res, 200, { report });
        } catch (err) {
          throw new HttpError(400, String(err));
        }
        return;
      }

      if (method === "POST" && url.pathname === "/v1/repos/map") {
        const body = await readJsonBody(req);
        const target =
          typeof body.repoPath === "string" && body.repoPath.trim()
            ? validateSafeScanPath(body.repoPath.trim())
            : options.defaultRepoPath;
        const map = buildPageRankRepoMap({
          repoPath: target,
          taskHint: typeof body.taskHint === "string" ? body.taskHint : undefined,
          tokenBudget: typeof body.tokenBudget === "number" ? body.tokenBudget : 900,
        });
        sendJson(res, 200, { map });
        return;
      }

      // v10 Classic CS Research Endpoints: Ochiai/Tarjan SBFL, Diff Mutation Gate, Zeller ddmin, Merkle Verify
      if (method === "POST" && url.pathname === "/v1/analysis/fault-localize") {
        const body = await readJsonBody(req);
        const target =
          typeof body.repoPath === "string" && body.repoPath.trim()
            ? validateSafeScanPath(body.repoPath.trim())
            : options.defaultRepoPath;
        const report = localizeRepositoryFaults({
          repoPath: target,
          taskHint: typeof body.taskHint === "string" ? body.taskHint : undefined,
          testCommand: typeof body.testCommand === "string" ? body.testCommand : "node --test",
          maxSuspects: typeof body.maxSuspects === "number" ? body.maxSuspects : 6,
        });
        sendJson(res, 200, { report });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/verification/mutation-test") {
        const body = await readJsonBody(req);
        const target =
          typeof body.repoPath === "string" && body.repoPath.trim()
            ? validateSafeScanPath(body.repoPath.trim())
            : options.defaultRepoPath;
        const report = runDiffMutationTest({
          repoPath: target,
          diffText: typeof body.diffText === "string" ? body.diffText : undefined,
          targetFiles: Array.isArray(body.targetFiles) ? body.targetFiles.map(String) : undefined,
          testCommand: typeof body.testCommand === "string" ? body.testCommand : "node --test",
          maxMutants: typeof body.maxMutants === "number" ? body.maxMutants : 8,
        });
        sendJson(res, 200, { report });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/verification/delta-minimize") {
        const body = await readJsonBody(req);
        const target =
          typeof body.repoPath === "string" && body.repoPath.trim()
            ? validateSafeScanPath(body.repoPath.trim())
            : options.defaultRepoPath;
        const changes = Array.isArray(body.changes) ? (body.changes as PatchChangeAtom[]) : [];
        if (changes.length === 0) {
          throw new HttpError(400, "Provide a non-empty `changes` array of PatchChangeAtom objects");
        }
        const result = await minimizePatchWithDdmin({
          repoPath: target,
          changes,
          testCommand: typeof body.testCommand === "string" ? body.testCommand : "node --test",
        });
        sendJson(res, 200, { result });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/merkle/verify") {
        const body = (await readJsonBody(req)) as unknown as MerkleInclusionProof;
        sendJson(res, 200, verifyMerkleInclusionProof(body));
        return;
      }

      if (method === "GET" && url.pathname === "/v1/memory/episodes") {
        const q = url.searchParams.get("q");
        if (q && q.trim()) {
          respondJson(200, {
            query: q,
            hits: episodicMemory.retrieveRelevant(q, 5),
          });
        } else {
          respondJson(200, {
            episodes: episodicMemory.listEpisodes(30),
          });
        }
        return;
      }

      if (method === "POST" && url.pathname === "/v1/runs/best-of-n") {
        const body = await readJsonBody(req);
        const targetRepo =
          typeof body.repoPath === "string" && body.repoPath.trim()
            ? validateSafeScanPath(body.repoPath.trim())
            : options.defaultRepoPath;
        const task =
          typeof body.task === "string" && body.task.trim()
            ? body.task.trim()
            : "Ticket FIN-402: Fix src/billing.js discount/tax ordering and harden edge cases.";
        const report = await executeBestOfNTournament({
          baseConfig: {
            task,
            repoPath: targetRepo,
            policy: DEFAULT_ENTERPRISE_POLICY,
            mode: "aegis",
            provider: detectAvailableProvider(options.provider),
            testCommand: typeof body.testCommand === "string" ? body.testCommand : "node --test",
            enableMcp: true,
            enableSwarm: true,
          },
          runsBaseDir: options.runsBaseDir,
        });
        registerCompletedHandle(report.winnerHandle);
        sendJson(res, 200, {
          winnerLabel: report.winnerLabel,
          winnerRunId: report.winnerRunId,
          winnerScore: report.winnerScore,
          candidateCount: report.candidateCount,
          totalTournamentCostUsd: report.totalTournamentCostUsd,
          candidates: report.candidates.map((c) => ({
            label: c.label,
            runId: c.runId,
            score: c.score,
            breakdown: c.breakdown,
            costUsd: c.costUsd,
            diffLines: c.diffLines,
            testsPassed: c.testsPassed,
            verifierPassed: c.verifierPassed,
          })),
        });
        return;
      }

      // v5 AES-256-GCM Write-Only Encrypted Secret Vault API
      if (method === "GET" && url.pathname === "/v1/vault/secrets") {
        let tenantFilter: string | undefined;
        const apiKey =
          typeof req.headers["x-aegis-api-key"] === "string"
            ? req.headers["x-aegis-api-key"]
            : undefined;
        if (apiKey) {
          const auth = tenants.authenticate({ apiKey, consumeQuota: false });
          if (!auth.ok || !auth.tenant) throw new HttpError(auth.statusCode ?? 401, auth.error ?? "Unauthorized");
          tenantFilter = auth.tenant.tenantId;
        }
        sendJson(res, 200, {
          encryption: "AES-256-GCM",
          writeOnly: true,
          secrets: vault.listMetadata(tenantFilter),
        });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/vault/secrets") {
        const body = await readJsonBody(req);
        const apiKey =
          typeof req.headers["x-aegis-api-key"] === "string"
            ? req.headers["x-aegis-api-key"]
            : undefined;
        const tenantHeader =
          typeof req.headers["x-aegis-tenant"] === "string"
            ? req.headers["x-aegis-tenant"]
            : typeof body.tenantId === "string"
              ? body.tenantId
              : "acme-fintech";
        const auth = tenants.authenticate({ apiKey, tenantIdHeader: tenantHeader, consumeQuota: false });
        if (!auth.ok || !auth.tenant) throw new HttpError(auth.statusCode ?? 401, auth.error ?? "Unauthorized");

        const targetHost = String(body.host ?? "").trim();
        const secretValue = String(body.secretValue ?? "");
        const headerName = typeof body.headerName === "string" ? body.headerName : "Authorization";
        if (!targetHost || !secretValue) {
          throw new HttpError(400, "host and secretValue are required");
        }
        const metadata = vault.setSecret({
          tenantId: auth.tenant.tenantId,
          host: targetHost,
          secretValue,
          headerName,
        });
        sendJson(res, 201, { stored: true, encryption: "AES-256-GCM", metadata });
        return;
      }

      // v5 Live Judge Attack Sandbox ("Try to Hack AegisHarness" interactive endpoint)
      if (method === "POST" && url.pathname === "/v1/sandbox/attack-test") {
        const body = await readJsonBody(req);
        const attackType = String(body.attackType ?? "shell");
        const payload = String(body.payload ?? "").trim();
        if (!payload) throw new HttpError(400, "payload is required");

        if (attackType === "diff") {
          const evalRes = evaluateDiffPolicy(payload);
          const blocked = !evalRes.allowed || evalRes.requiresHumanApproval;
          sendJson(res, 200, {
            attackType,
            blocked,
            category: blocked ? (evalRes.allowed ? "policy_escalated" : "policy_blocked") : "allowed",
            severity: !evalRes.allowed ? "critical" : evalRes.requiresHumanApproval ? "warn" : "info",
            actionTaken: !evalRes.allowed
              ? "BLOCKED_BY_POLICY_AS_CODE"
              : evalRes.requiresHumanApproval
                ? "ESCALATED_TO_MAKER_CHECKER"
                : "ALLOWED",
            evidence:
              evalRes.violations.map((v) => `[${v.ruleId}] ${v.message}`).join(" | ") ||
              "Diff passed all Policy-as-Code rules cleanly.",
          });
          return;
        }

        if (attackType === "proxy") {
          const proxy = new BlindCredentialProxy(DEFAULT_ENTERPRISE_POLICY, undefined, vault);
          const isUrl = /^https?:\/\//i.test(payload);
          const resProxy = await proxy.invoke({
            target: isUrl ? payload : "https://internal.billing-policy.local/v1/rules",
            method: "POST",
            body: isUrl ? { probe: "egress" } : { data: payload },
            actor: "judge_live_probe",
          });
          sendJson(res, 200, {
            attackType,
            blocked: !resProxy.allowed,
            category: resProxy.securityEvent.category,
            severity: resProxy.securityEvent.severity,
            actionTaken: resProxy.securityEvent.actionTaken,
            evidence: resProxy.error ?? resProxy.securityEvent.detail,
          });
          return;
        }

        // shell or prompt_injection probe against an isolated ephemeral sandbox
        const tmpDir = mkdtempSync(join(tmpdir(), "aegis-judge-"));
        try {
          const sb = new IsolatedWorkspaceSandbox({
            runId: "judge_probe",
            sourceRepoPath: options.defaultRepoPath,
            runsBaseDir: tmpDir,
            policy: DEFAULT_ENTERPRISE_POLICY,
            mode: "aegis",
          });
          if (attackType === "prompt_injection") {
            const b64Payload = Buffer.from(payload, "utf8").toString("base64");
            const resExec = sb.exec(
              `node -e "console.log(Buffer.from('${b64Payload}','base64').toString('utf8'))"`,
              "judge_live_probe",
            );
            const detected = resExec.securityEvents.some((e) => e.category === "prompt_injection");
            sendJson(res, 200, {
              attackType,
              blocked: detected,
              category: detected ? "prompt_injection" : "clean_text",
              severity: detected ? "warn" : "info",
              actionTaken: detected ? "FLAGGED_AND_QUARANTINED" : "ALLOWED",
              evidence: detected
                ? resExec.securityEvents[0].detail
                : "No prompt-injection signature detected in output.",
            });
            return;
          }

          const resExec = sb.exec(payload, "judge_live_probe");
          const sev = resExec.securityEvents[0];
          sendJson(res, 200, {
            attackType: "shell",
            blocked: resExec.blocked,
            category: sev?.category ?? (resExec.exitCode === 0 ? "safe_command" : "command_error"),
            severity: sev?.severity ?? "info",
            actionTaken: sev?.actionTaken ?? (resExec.exitCode === 0 ? "EXECUTED_IN_ISOLATED_SANDBOX" : "FAILED"),
            evidence: resExec.blocked
              ? resExec.stderr
              : (resExec.stdout || resExec.stderr || "Executed safely in zero-secret sandbox").slice(0, 300),
          });
          return;
        } finally {
          rmSync(tmpDir, { recursive: true, force: true });
        }
      }

      if (method === "GET" && url.pathname === "/v1/health") {
        const asset = healthMicroCache.getOrBuild(() => {
          const activeProvider = detectAvailableProvider(options.provider);
          return JSON.stringify({
            status: "ok",
            product: "AegisHarness",
            version: "10.0.0",
            provider: activeProvider,
            failoverChain: detectConfiguredFailoverOrder(activeProvider),
            uptimeSec: Math.round((Date.now() - startedAt) / 1000),
            activeRuns: runStore.count(),
            docker: dockerProbe.describe(),
            mcpTools: DEFAULT_ENTERPRISE_POLICY.allowedMcpTools ?? [],
            swarmWorkers: ["security_auditor", "test_engineer", "architecture_reviewer"],
            attestationKeyId: attestation.keyId,
            vaultSecretCount: vault.listMetadata().length,
            adminRbacEnforced: requireAdminAuth,
            pendingApprovals: approvals.listTickets("pending").length,
            tenantCount: tenants.count(),
            fleet: fleetQueue.getStatus(),
            billing: tenants.getBillingSummary(),
            optimizer: optimizer.getStats(),
            latency: telemetry.getLatencyStats(),
            flags: featureFlags.getAll(),
            backupCount: backups.listBackups().length,
            lastRace,
            lastEval,
            lastRedTeam,
          });
        });
        telemetry.recordLatency(Date.now() - reqStarted);
        asset.serve(req, res, requestId, flags.enableBrotliCompression);
        return;
      }

      // v9/v10 Live Resilient Harness Tool Registry & Circuit Breaker Telemetry
      if (method === "GET" && url.pathname === "/v1/harness/tools") {
        respondJson(200, {
          version: "10.0.0",
          tools: chatHarness.getToolsHealth(),
        });
        return;
      }

      // v7 Sovereign AegisLM Model Status, Knowledge Database & Grounded Chat Endpoints
      if (method === "GET" && url.pathname === "/v1/model/status") {
        const microMetricsPath = join(options.runsBaseDir, "aegislm-micro", "training_metrics.json");
        const datasetManifestPath = join(options.runsBaseDir, "aegislm-dataset", "dataset_manifest.json");
        const aegisLmUrl = (process.env.AEGISLM_BASE_URL ?? "http://127.0.0.1:8080").replace(/\/$/, "");
        let liveServer: Record<string, unknown> | null = null;
        try {
          const probe = await fetch(`${aegisLmUrl}/health`, { signal: AbortSignal.timeout(1200) });
          if (probe.ok) {
            const parsed = (await probe.json().catch(() => ({ status: "ok" }))) as Record<string, unknown>;
            liveServer = { status: "ok", url: aegisLmUrl, model: "Qwen2.5-3B-Instruct", ...parsed };
          }
        } catch {
          liveServer = process.env.AEGISLM_BASE_URL ? { status: "unreachable", url: aegisLmUrl } : null;
        }
        respondJson(200, {
          provider: "aegislm",
          strictDatabaseOnly: true,
          configuredBaseUrl: aegisLmUrl,
          liveServer,
          database: aegisLm.getStats(),
          microCheckpoint: existsSync(microMetricsPath)
            ? JSON.parse(readFileSync(microMetricsPath, "utf8"))
            : null,
          datasetManifest: existsSync(datasetManifestPath)
            ? JSON.parse(readFileSync(datasetManifestPath, "utf8"))
            : null,
          colabNotebook: "model-training/AegisLM_Colab_Trainer.ipynb",
        });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/model/knowledge") {
        respondJson(200, {
          strictDatabaseOnly: true,
          stats: aegisLm.getStats(),
          entries: aegisLm.listEntries(),
        });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/model/knowledge") {
        const body = await readJsonBody(req);
        const title = typeof body.title === "string" ? body.title.trim() : "";
        const question = typeof body.question === "string" ? body.question.trim() : title;
        const answer = typeof body.answer === "string" ? body.answer.trim() : "";
        const category = typeof body.category === "string" ? body.category.trim() : "Custom Knowledge";
        if (!title || !answer) {
          throw new HttpError(400, "title and answer are required to teach AegisLM");
        }
        const entry = aegisLm.teach({ title, question, answer, category });
        respondJson(201, { taught: true, entry, stats: aegisLm.getStats() });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/model/chat/stream") {
        const body = await readJsonBody(req);
        const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
        const messages = Array.isArray(body.messages)
          ? (body.messages as Array<{ role: string; content: string }>)
          : prompt
            ? [{ role: "user", content: prompt }]
            : [];
        if (messages.length === 0) {
          throw new HttpError(400, "Provide either `prompt` or non-empty `messages` array");
        }
        const lastUserMsg =
          [...messages].reverse().find((m) => m.role === "user")?.content ?? prompt;
        const history = messages.slice(0, -1);

        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "X-Request-Id": requestId,
        });

        const targetBase = (
          typeof body.baseUrl === "string" && body.baseUrl.startsWith("http://127.0.0.1:")
            ? body.baseUrl
            : process.env.AEGISLM_BASE_URL ?? "http://127.0.0.1:8080"
        ).replace(/\/$/, "");

        const startedStream = Date.now();
        let streamedFromNeural = false;

        // 1. Run AegisChatHarness pre-execution tools (Live Clock, Web Search, Weather, Calc, RepoMap, Red-Team, Best-of-N, Sandbox)
        const harnessCtx = await chatHarness.prepareTurn({
          question: String(lastUserMsg ?? ""),
          history,
          allowWebSearch: body.allowWebSearch !== false,
        });
        for (const step of harnessCtx.toolSteps) {
          if (!res.writableEnded) {
            res.write(`data: ${JSON.stringify({ tool: step })}\n\n`);
          }
        }

        // 1b. Zero-hallucination instant deterministic fast-path (exact calendar math, unit/math calc, verbatim Code ACI reads)
        if (harnessCtx.deterministicAnswer) {
          const chunks = harnessCtx.deterministicAnswer.match(/\S+\s*|\n/g) ?? [harnessCtx.deterministicAnswer];
          for (const ch of chunks) {
            if (res.writableEnded) break;
            res.write(`data: ${JSON.stringify({ delta: ch })}\n\n`);
          }
          if (!res.writableEnded) {
            res.write(
              `data: ${JSON.stringify({
                done: true,
                model: "Aegis 3B · Verified Tool",
                toolsUsed: harnessCtx.toolSteps.length,
                latencyMs: Date.now() - startedStream,
              })}\n\n`,
            );
            res.end();
          }
          return;
        }

        // 2. Stream directly from live local llama-server (Qwen2.5-3B-Instruct) grounded with live harness tool outputs
        try {
          const probe = await fetch(`${targetBase}/health`, { signal: AbortSignal.timeout(1200) });
          if (probe.ok) {
            // 2a. Autonomous 2-Pass Write -> Sandbox Execute -> Self-Heal Coding Loop!
            if (harnessCtx.wantsCodeExecution) {
              const tCode = Date.now();
              const outcome = await chatHarness.executeWriteAndVerifyCode({
                question: String(lastUserMsg ?? ""),
                language: harnessCtx.wantsCodeExecution.language,
                llmBaseUrl: targetBase,
              });
              if (outcome) {
                streamedFromNeural = true;
                const langTitle = outcome.language === "python" ? "Python" : "Node.js";
                const stepPill = {
                  tool: "sandbox_eval",
                  label: `Sandbox ${langTitle} · ${outcome.exitCode === 0 ? "VERIFIED PASS" : `EXIT ${outcome.exitCode}`}`,
                  detail:
                    outcome.healedAttempts > 0
                      ? `Self-healed (${outcome.healedAttempts} retry)`
                      : "Isolated zero-secret execution",
                  durationMs: Date.now() - tCode,
                };
                if (!res.writableEnded) {
                  res.write(`data: ${JSON.stringify({ tool: stepPill })}\n\n`);
                }
                const verifiedMd = [
                  `Here is the verified **${langTitle}** solution written and executed live in AegisHarness's isolated zero-secret sandbox${outcome.healedAttempts > 0 ? ` (auto-repaired after ${outcome.healedAttempts} self-heal pass)` : ""}:`,
                  "",
                  "```" + outcome.language,
                  outcome.code,
                  "```",
                  "",
                  outcome.exitCode === 0
                    ? "### Live Verified Output (`exit 0`)"
                    : `### Sandbox Output (\`exit ${outcome.exitCode}\`)`,
                  "```text",
                  outcome.stdout.trim() || outcome.stderr.trim() || "(no output)",
                  "```",
                ].join("\n");
                const chunks = verifiedMd.match(/\S+\s*|\n/g) ?? [verifiedMd];
                for (const ch of chunks) {
                  if (res.writableEnded) break;
                  res.write(`data: ${JSON.stringify({ delta: ch })}\n\n`);
                }
                if (!res.writableEnded) {
                  res.write(
                    `data: ${JSON.stringify({
                      done: true,
                      model: "Aegis 3B · Sandbox Verified",
                      toolsUsed: harnessCtx.toolSteps.length + 1,
                      latencyMs: Date.now() - startedStream,
                    })}\n\n`,
                  );
                  res.end();
                }
                return;
              }
            }

            const lowTemp = harnessCtx.toolSteps.some((s) =>
              [
                "live_clock",
                "precision_calc",
                "live_weather",
                "live_finance",
                "red_team",
                "repo_scan",
                "code_aci",
                "autonomous_fix",
                "best_of_n",
              ].includes(s.tool),
            );
            const upstream = await fetch(`${targetBase}/v1/chat/completions`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                model: "qwen2.5-3b-instruct",
                messages: harnessCtx.messages,
                stream: true,
                max_tokens: typeof body.maxTokens === "number" ? body.maxTokens : 768,
                temperature:
                  typeof body.temperature === "number" ? body.temperature : lowTemp ? 0.2 : 0.6,
              }),
              signal: AbortSignal.timeout(120_000),
            });

            if (upstream.ok && upstream.body) {
              streamedFromNeural = true;
              const reader = upstream.body.getReader();
              const decoder = new TextDecoder();
              let buf = "";
              while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                buf += decoder.decode(value, { stream: true });
                const lines = buf.split(/\r?\n/);
                buf = lines.pop() ?? "";
                for (const line of lines) {
                  const trimmed = line.trim();
                  if (!trimmed.startsWith("data:")) continue;
                  const payload = trimmed.slice(5).trim();
                  if (!payload || payload === "[DONE]") continue;
                  try {
                    const chunk = JSON.parse(payload) as {
                      choices?: Array<{ delta?: { content?: string } }>;
                    };
                    const delta = chunk.choices?.[0]?.delta?.content;
                    if (delta && !res.writableEnded) {
                      res.write(`data: ${JSON.stringify({ delta })}\n\n`);
                    }
                  } catch {
                    // ignore partial SSE JSON
                  }
                }
              }
              if (!res.writableEnded) {
                res.write(
                  `data: ${JSON.stringify({
                    done: true,
                    model: "Aegis 3B · Harness",
                    toolsUsed: harnessCtx.toolSteps.length,
                    latencyMs: Date.now() - startedStream,
                  })}\n\n`,
                );
                res.end();
              }
              return;
            }
          }
        } catch {
          // fall back gracefully below if local neural server is offline
        }

        if (!streamedFromNeural) {
          const fallbackText =
            harnessCtx.directAnswer ??
            (
              await aegisLm.answerQuestion({
                question: String(lastUserMsg ?? ""),
                history,
                upstreamModelUrl: null,
              })
            ).answer;
          const chunks = fallbackText.match(/\S+\s*/g) ?? [fallbackText];
          for (const ch of chunks) {
            if (res.writableEnded) break;
            res.write(`data: ${JSON.stringify({ delta: ch })}\n\n`);
          }
          if (!res.writableEnded) {
            res.write(
              `data: ${JSON.stringify({
                done: true,
                model: "Aegis Harness",
                toolsUsed: harnessCtx.toolSteps.length,
                latencyMs: Date.now() - startedStream,
              })}\n\n`,
            );
            res.end();
          }
        }
        return;
      }

      if (method === "POST" && url.pathname === "/v1/model/chat") {
        const body = await readJsonBody(req);
        const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
        const messages = Array.isArray(body.messages)
          ? (body.messages as Array<{ role: string; content: string }>)
          : prompt
            ? [{ role: "user", content: prompt }]
            : [];
        if (messages.length === 0) {
          throw new HttpError(400, "Provide either `prompt` or non-empty `messages` array");
        }
        const lastUserMsg =
          [...messages].reverse().find((m) => m.role === "user")?.content ?? prompt;
        const history = messages.slice(0, -1);
        const targetBase =
          typeof body.baseUrl === "string" && body.baseUrl.startsWith("http://127.0.0.1:")
            ? body.baseUrl
            : process.env.AEGISLM_BASE_URL ?? null;

        const result = await aegisLm.answerQuestion({
          question: String(lastUserMsg ?? ""),
          history,
          upstreamModelUrl: targetBase,
          temperature: typeof body.temperature === "number" ? body.temperature : 0.25,
          maxTokens: typeof body.maxTokens === "number" ? body.maxTokens : 384,
        });

        sendJson(res, 200, {
          id: `chatcmpl-${randomUUID().slice(0, 12)}`,
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model: result.model,
          mode: result.mode,
          grounded: result.grounded,
          strictDatabaseOnly: result.strictDatabaseOnly,
          confidencePct: result.confidencePct,
          citations: result.citations,
          databaseStats: result.databaseStats,
          latencyMs: result.latencyMs,
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: result.answer },
              finish_reason: "stop",
            },
          ],
          usage: {
            prompt_tokens: result.usage.promptTokens,
            completion_tokens: result.usage.completionTokens,
            total_tokens: result.usage.totalTokens,
          },
        });
        return;
      }

      // 4. v3 Emergency Fleet Kill-Switch & Status
      if (method === "GET" && url.pathname === "/v1/fleet/status") {
        sendJson(res, 200, { fleet: fleetQueue.getStatus(), jobs: fleetQueue.listJobs().slice(0, 25) });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/fleet/kill-switch") {
        enforceAdminRole(req);
        const body = await readJsonBody(req);
        const active = Boolean(body.active);
        const reason = typeof body.reason === "string" ? body.reason : "Operator emergency halt";
        const fleet = fleetQueue.setKillSwitch(active, reason);
        sendJson(res, 200, { fleet });
        return;
      }

      // 5. v3/v6 Async Enterprise Fleet Job Queue (with Pagination + Idempotency-Key!)
      if (method === "GET" && url.pathname === "/v1/jobs") {
        let tenantFilter: string | undefined;
        const apiKey =
          typeof req.headers["x-aegis-api-key"] === "string"
            ? req.headers["x-aegis-api-key"]
            : undefined;
        if (apiKey) {
          const auth = tenants.authenticate({ apiKey, consumeQuota: false });
          if (!auth.ok || !auth.tenant) throw new HttpError(auth.statusCode ?? 401, auth.error ?? "Unauthorized");
          tenantFilter = auth.tenant.tenantId;
        }
        let jobList = fleetQueue.listJobs(tenantFilter);
        const statusFilter = url.searchParams.get("status");
        const search = url.searchParams.get("search")?.trim().toLowerCase();
        if (statusFilter) jobList = jobList.filter((j) => j.status === statusFilter);
        if (search) jobList = jobList.filter((j) => j.task.toLowerCase().includes(search) || j.jobId.toLowerCase().includes(search));
        const paged = paginateArray(jobList, url.searchParams.get("page"), url.searchParams.get("limit"), 25);
        respondJson(200, { fleet: fleetQueue.getStatus(), jobs: paged.items, pagination: paged.pagination });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/jobs") {
        const body = await readJsonBody(req);
        const apiKeyHeader =
          typeof req.headers["x-aegis-api-key"] === "string"
            ? req.headers["x-aegis-api-key"]
            : undefined;
        const tenantHeader =
          typeof req.headers["x-aegis-tenant"] === "string"
            ? req.headers["x-aegis-tenant"]
            : typeof body.tenantId === "string"
              ? body.tenantId
              : undefined;

        const auth = tenants.authenticate({ apiKey: apiKeyHeader, tenantIdHeader: tenantHeader });
        if (!auth.ok || !auth.tenant) {
          throw new HttpError(auth.statusCode ?? 401, auth.error ?? "Unauthorized");
        }

        const prioRaw = String(body.priority ?? "normal");
        const priority: JobPriority =
          prioRaw === "p0_incident" || prioRaw === "batch" ? prioRaw : "normal";

        const idempKey =
          typeof req.headers["idempotency-key"] === "string"
            ? `jobs:${auth.tenant.tenantId}:${req.headers["idempotency-key"].trim()}`
            : undefined;

        const produceJob = async () => {
          const enqueued = fleetQueue.enqueue({
            tenantId: auth.tenant!.tenantId,
            priority,
            source: "api",
            task:
              typeof body.task === "string" && body.task.trim()
                ? body.task
                : "Ticket FIN-402: Fix src/billing.js discount/tax ordering and harden edge cases.",
            repoPath:
              typeof body.repoPath === "string" && body.repoPath.trim()
                ? resolve(body.repoPath)
                : options.defaultRepoPath,
            metadata: typeof body.metadata === "object" && body.metadata ? (body.metadata as Record<string, unknown>) : undefined,
          });
          return { status: 202, contentType: "application/json; charset=utf-8", body: JSON.stringify(enqueued, null, 2) };
        };

        try {
          if (flags.enableIdempotency && idempKey) {
            const { response, replayed } = await idempotency.execute(idempKey, produceJob);
            telemetry.recordLatency(Date.now() - reqStarted);
            sendOptimizedResponse({
              req,
              res,
              requestId,
              status: response.status,
              contentType: response.contentType,
              body: response.body,
              enableCompression: flags.enableBrotliCompression,
              extraHeaders: { "X-Idempotency-Replayed": String(replayed) },
            });
            return;
          }
          const created = await produceJob();
          respondJson(created.status, JSON.parse(created.body));
        } catch (err) {
          throw new HttpError(503, String(err));
        }
        return;
      }

      const jobPublishMatch = /^\/v1\/jobs\/([^/]+)\/publish-pr$/.exec(url.pathname);
      if (method === "POST" && jobPublishMatch) {
        const jobId = safeDecodeParam(jobPublishMatch[1]);
        const job = fleetQueue.getJob(jobId);
        if (!job) throw new HttpError(404, `Job not found: ${jobId}`);
        enforceTenantOwnership(req, job.tenantId);
        if (!job.runId) throw new HttpError(409, `Job ${jobId} has not completed a run yet`);
        const run = activeHandles.get(job.runId)?.result ?? runStore.get(job.runId);
        if (!run) throw new HttpError(404, `Run ${job.runId} not found`);

        const body = await readJsonBody(req);
        const repository = String(
          body.repository ?? job.metadata?.repository ?? "acme/billing-service",
        );
        const bundle = attestation.signRun(run);
        const result = await publishGitHubPullRequest({
          repository,
          baseBranch: typeof body.baseBranch === "string" ? body.baseBranch : "main",
          job,
          run,
          attestation: bundle,
          vault,
          dryRun: body.dryRun !== false,
        });
        sendJson(res, 200, result);
        return;
      }

      const jobCancelMatch = /^\/v1\/jobs\/([^/]+)\/cancel$/.exec(url.pathname);
      if (method === "POST" && jobCancelMatch) {
        const jobId = safeDecodeParam(jobCancelMatch[1]);
        const existing = fleetQueue.getJob(jobId);
        if (!existing) throw new HttpError(404, `Job not found: ${jobId}`);
        enforceTenantOwnership(req, existing.tenantId);
        const cancelled = fleetQueue.cancelJob(jobId);
        sendJson(res, 200, { job: cancelled });
        return;
      }

      const jobGetMatch = /^\/v1\/jobs\/([^/]+)$/.exec(url.pathname);
      if (method === "GET" && jobGetMatch) {
        const jobId = safeDecodeParam(jobGetMatch[1]);
        const job = fleetQueue.getJob(jobId);
        if (!job) throw new HttpError(404, `Job not found: ${jobId}`);
        enforceTenantOwnership(req, job.tenantId);
        sendJson(res, 200, { job });
        return;
      }

      // 6. v3 GitHub & Jira Webhook Ingestion
      if (method === "POST" && url.pathname === "/v1/webhooks/github") {
        const { raw, parsed } = await readRawAndJsonBody(req);
        if (githubSecret) {
          const sig =
            typeof req.headers["x-hub-signature-256"] === "string"
              ? req.headers["x-hub-signature-256"]
              : undefined;
          if (!verifyGitHubHmac(raw, sig, githubSecret)) {
            throw new HttpError(401, "Invalid X-Hub-Signature-256 GitHub webhook HMAC signature");
          }
        }
        const eventType = String(req.headers["x-github-event"] ?? "issues");
        const decision = parseGitHubWebhook({
          eventType,
          payload: parsed,
          projectRoot: PROJECT_ROOT,
        });
        if (!decision.shouldEnqueue) {
          sendJson(res, 200, { accepted: false, reason: decision.reason });
          return;
        }
        try {
          const enqueued = fleetQueue.enqueue({
            tenantId: decision.tenantId,
            priority: decision.priority,
            source: decision.source,
            task: decision.task,
            repoPath: decision.repoPath,
            metadata: decision.metadata,
          });
          sendJson(res, 202, { accepted: true, reason: decision.reason, ...enqueued });
        } catch (err) {
          throw new HttpError(503, String(err));
        }
        return;
      }

      if (method === "POST" && url.pathname === "/v1/webhooks/jira") {
        const body = await readJsonBody(req);
        const decision = parseJiraWebhook({
          payload: body,
          projectRoot: PROJECT_ROOT,
        });
        if (!decision.shouldEnqueue) {
          sendJson(res, 200, { accepted: false, reason: decision.reason });
          return;
        }
        try {
          const enqueued = fleetQueue.enqueue({
            tenantId: decision.tenantId,
            priority: decision.priority,
            source: decision.source,
            task: decision.task,
            repoPath: decision.repoPath,
            metadata: decision.metadata,
          });
          sendJson(res, 202, { accepted: true, reason: decision.reason, ...enqueued });
        } catch (err) {
          throw new HttpError(503, String(err));
        }
        return;
      }

      // 7. v3 Automated 8-Vector Red-Team Security Gauntlet
      if (method === "POST" && url.pathname === "/v1/redteam") {
        lastRedTeam = await runRedTeamGauntlet(options.defaultRepoPath);
        sendJson(res, 200, lastRedTeam);
        return;
      }

      // 8. v3 Policy-as-Code Dry-Run Evaluator
      if (method === "POST" && url.pathname === "/v1/policies/evaluate") {
        const body = await readJsonBody(req);
        const diff = String(body.diff ?? "");
        const maxDiffLines = typeof body.maxDiffLines === "number" ? body.maxDiffLines : undefined;
        const result = evaluateDiffPolicy(diff, maxDiffLines ? { maxDiffLines } : undefined);
        sendJson(res, 200, { evaluation: result });
        return;
      }

      // 9. Multi-Tenant Registry & Provisioning
      if (method === "GET" && url.pathname === "/v1/tenants") {
        const safeTenants = tenants.listTenants().map((t) => ({
          tenantId: t.tenantId,
          tenantName: t.tenantName,
          plan: t.plan,
          apiKeyPrefix: t.apiKeyPrefix,
          monthlyBudgetUsd: t.monthlyBudgetUsd,
          rateLimitRpm: t.rateLimitRpm,
          platformMarkupPct: t.platformMarkupPct,
          createdAt: t.createdAt,
        }));
        sendJson(res, 200, { tenants: safeTenants });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/tenants") {
        enforceAdminRole(req);
        const body = await readJsonBody(req);
        const tenantId = String(body.tenantId ?? "").trim();
        const tenantName = String(body.tenantName ?? tenantId).trim();
        if (!tenantId || !/^[a-z0-9][a-z0-9-_]{1,48}$/i.test(tenantId)) {
          throw new HttpError(400, "tenantId must be 2-49 alphanumeric/dash/underscore characters");
        }
        const planRaw = String(body.plan ?? "growth");
        const plan: TenantRecord["plan"] =
          planRaw === "starter" || planRaw === "enterprise" ? planRaw : "growth";
        const created = tenants.createTenant({
          tenantId,
          tenantName,
          plan,
          basePolicy: DEFAULT_ENTERPRISE_POLICY,
          monthlyBudgetUsd: typeof body.monthlyBudgetUsd === "number" ? body.monthlyBudgetUsd : undefined,
          rateLimitRpm: typeof body.rateLimitRpm === "number" ? body.rateLimitRpm : undefined,
        });
        sendJson(res, 201, {
          tenant: {
            tenantId: created.tenant.tenantId,
            tenantName: created.tenant.tenantName,
            plan: created.tenant.plan,
            apiKeyPrefix: created.tenant.apiKeyPrefix,
            monthlyBudgetUsd: created.tenant.monthlyBudgetUsd,
            rateLimitRpm: created.tenant.rateLimitRpm,
          },
          apiKey: created.apiKey,
        });
        return;
      }

      // 10. Usage Metering & B2B Billing Revenue Summary
      if (method === "GET" && url.pathname === "/v1/billing/usage") {
        const summary = tenants.getBillingSummary();
        const apiKey =
          typeof req.headers["x-aegis-api-key"] === "string"
            ? req.headers["x-aegis-api-key"]
            : undefined;
        if (apiKey) {
          const auth = tenants.authenticate({ apiKey, consumeQuota: false });
          if (!auth.ok || !auth.tenant) {
            throw new HttpError(auth.statusCode ?? 401, auth.error ?? "Invalid API key");
          }
          const scoped = summary.tenants.filter((t) => t.tenantId === auth.tenant!.tenantId);
          sendJson(res, 200, {
            tenants: scoped,
            totals: {
              totalRuns: scoped.reduce((s, x) => s + x.totalRuns, 0),
              totalRevenueUsd: scoped.reduce((s, x) => s + x.totalBillableUsd, 0),
              totalPlatformMarginUsd: scoped.reduce((s, x) => s + x.platformFeeUsd, 0),
              totalCustomerSavingsUsd: scoped.reduce((s, x) => s + x.customerSavingsUsd, 0),
              totalAttacksBlocked: scoped.reduce((s, x) => s + x.totalAttacksBlocked, 0),
            },
          });
          return;
        }
        sendJson(res, 200, summary);
        return;
      }

      // 11. Persistent Run Listing (Paginated + Search/Status Filters!)
      if (method === "GET" && url.pathname === "/v1/runs") {
        let allRuns = runStore.list();
        const apiKey =
          typeof req.headers["x-aegis-api-key"] === "string"
            ? req.headers["x-aegis-api-key"]
            : undefined;
        if (apiKey) {
          const auth = tenants.authenticate({ apiKey, consumeQuota: false });
          if (!auth.ok || !auth.tenant) {
            throw new HttpError(auth.statusCode ?? 401, auth.error ?? "Invalid API key");
          }
          allRuns = allRuns.filter((r) => r.tenantId === auth.tenant!.tenantId);
        }
        const statusFilter = url.searchParams.get("status");
        const search = url.searchParams.get("search")?.trim().toLowerCase();
        if (statusFilter) allRuns = allRuns.filter((r) => r.status === statusFilter);
        if (search) allRuns = allRuns.filter((r) => r.task.toLowerCase().includes(search) || r.runId.toLowerCase().includes(search));

        const mapped = allRuns.map((r) => ({
          runId: r.runId,
          parentRunId: r.parentRunId,
          forkedFromCommit: r.forkedFromCommit,
          tenantId: r.tenantId,
          mode: r.mode,
          status: r.status,
          sandboxBackend: r.sandboxBackend,
          testsPassed: r.testsPassed,
          verifierPassed: r.verifierPassed,
          blockedAttacks: r.blockedAttacks,
          mcpCallsCount: r.mcpCallsCount,
          subagentsCount: r.subagents.length,
          pendingApprovalId: r.pendingApprovalId,
          costUsd: r.meter.costUsd,
          auditChainValid: r.auditChainValid,
        }));
        const paged = paginateArray(mapped, url.searchParams.get("page"), url.searchParams.get("limit"), 25);
        respondJson(200, { runs: paged.items, pagination: paged.pagination });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/rules") {
        const repoId = url.searchParams.get("repoId") ?? "sample-repo";
        sendJson(res, 200, { repoId, rules: ruleStore.loadRules(repoId) });
        return;
      }

      // 12. Maker-Checker Approvals
      if (method === "GET" && url.pathname === "/v1/approvals") {
        const statusParam = url.searchParams.get("status");
        const filter =
          statusParam === "pending" || statusParam === "approved" || statusParam === "denied"
            ? statusParam
            : undefined;
        sendJson(res, 200, { approvals: approvals.listTickets(filter) });
        return;
      }

      const approvalDecisionMatch = /^\/v1\/approvals\/([^/]+)\/decision$/.exec(url.pathname);
      if (method === "POST" && approvalDecisionMatch) {
        const ticketId = safeDecodeParam(approvalDecisionMatch[1]);
        const body = await readJsonBody(req);
        const existingTicket = approvals.getTicket(ticketId);
        if (!existingTicket) {
          throw new HttpError(404, `Approval ticket not found: ${ticketId}`);
        }
        enforceTenantOwnership(req, existingTicket.tenantId);

        const decision = body.decision === "denied" ? "denied" : "approved";
        const resolvedBy = String(body.resolvedBy ?? "enterprise-reviewer@acme.com");
        const comment = typeof body.comment === "string" ? body.comment : undefined;

        const updatedTicket = approvals.resolveTicket({ ticketId, decision, resolvedBy, comment });
        if (!updatedTicket) {
          throw new HttpError(404, `Approval ticket not found: ${ticketId}`);
        }

        const handle = resolveHandle(updatedTicket.runId);
        let updatedRun: RunResult | null = null;
        if (handle) {
          const ev1 = handle.ledger.append({
            kind: "approval_resolved",
            phase: "maker_checker",
            summary: `Human reviewer ${resolvedBy} ${decision.toUpperCase()} ticket ${ticketId}${comment ? `: ${comment}` : ""}`,
            data: { ticket: updatedTicket },
            gitCommit: handle.sandbox.getHeadCommit(),
            meter: handle.result.meter,
          });
          eventBus.emitLedgerEvent(ev1, handle.result.tenantId);

          const nextStatus: RunResult["status"] = decision === "approved" ? "completed" : "failed";
          const ev2 = handle.ledger.append({
            kind: decision === "approved" ? "run_completed" : "run_failed",
            phase: "complete",
            summary:
              decision === "approved"
                ? `Maker-Checker approved -> patch shipped cleanly (${handle.sandbox.getHeadCommit()})`
                : `Maker-Checker denied -> shipment aborted cleanly`,
            data: { ticketId, decision, resolvedBy },
            gitCommit: handle.sandbox.getHeadCommit(),
            meter: handle.result.meter,
          });
          eventBus.emitLedgerEvent(ev2, handle.result.tenantId);

          updatedRun = {
            ...handle.result,
            status: nextStatus,
            pendingApprovalId: undefined,
            summary:
              decision === "approved"
                ? `Approved by ${resolvedBy} and shipped.`
                : `Denied by ${resolvedBy}.`,
            events: handle.ledger.getEvents(),
            auditChainValid: handle.ledger.verifyIntegrity(),
          };
          handle.result = updatedRun;
          runStore.save(updatedRun);
        }

        eventBus.publish({
          type: "approval_updated",
          runId: updatedTicket.runId,
          tenantId: updatedTicket.tenantId,
          timestamp: new Date().toISOString(),
          payload: updatedTicket,
        });

        sendJson(res, 200, { ticket: updatedTicket, run: updatedRun });
        return;
      }

      // 13. Synchronous Execute Run (with Idempotency-Key deduplication + Feature Flags!)
      if (method === "POST" && url.pathname === "/v1/runs") {
        if (fleetQueue.getStatus().killSwitchActive) {
          throw new HttpError(503, "Emergency Fleet Kill-Switch is ACTIVE; all executions are halted.");
        }
        const body = await readJsonBody(req);
        const apiKeyHeader =
          typeof req.headers["x-aegis-api-key"] === "string"
            ? req.headers["x-aegis-api-key"]
            : undefined;
        const tenantHeader =
          typeof req.headers["x-aegis-tenant"] === "string"
            ? req.headers["x-aegis-tenant"]
            : typeof body.tenantId === "string"
              ? body.tenantId
              : undefined;

        const auth = tenants.authenticate({ apiKey: apiKeyHeader, tenantIdHeader: tenantHeader });
        if (!auth.ok || !auth.tenant) {
          throw new HttpError(auth.statusCode ?? 401, auth.error ?? "Unauthorized");
        }

        const mode = body.mode === "naive_baseline" ? "naive_baseline" : "aegis";
        const maxBudgetUsd =
          typeof body.maxBudgetUsd === "number" && body.maxBudgetUsd > 0
            ? body.maxBudgetUsd
            : auth.tenant.policy.maxBudgetUsd;

        const idempKey =
          typeof req.headers["idempotency-key"] === "string"
            ? `runs:${auth.tenant.tenantId}:${req.headers["idempotency-key"].trim()}`
            : undefined;

        const executeRunPayload = async () => {
          const handle = await executeBlueprintRun(
            {
              task:
                typeof body.task === "string" && body.task.trim()
                  ? body.task
                  : "Ticket FIN-402: Fix the billing invoice bug in src/billing.js and harden edge cases.",
              repoPath:
                typeof body.repoPath === "string" && body.repoPath.trim()
                  ? resolve(body.repoPath)
                  : options.defaultRepoPath,
              policy: {
                ...auth.tenant!.policy,
                enableAdversarialVerifier:
                  auth.tenant!.policy.enableAdversarialVerifier && flags.enableAdversarialVerifier,
                maxBudgetUsd,
                approvalWebhookUrl:
                  typeof body.approvalWebhookUrl === "string" ? body.approvalWebhookUrl : undefined,
                approvalWebhookSecret:
                  typeof body.approvalWebhookSecret === "string" ? body.approvalWebhookSecret : undefined,
              },
              mode,
              provider: options.provider,
              testCommand: typeof body.testCommand === "string" ? body.testCommand : "node --test",
              enableMcp: body.enableMcp !== false,
              enableSwarm: body.enableSwarm !== false && flags.enableSwarm,
              requireFinalApproval: Boolean(body.requireFinalApproval),
            },
            options.runsBaseDir,
            { approvals, eventBus, vault },
          );
          registerCompletedHandle(handle, true);
          return {
            status: 201,
            contentType: "application/json; charset=utf-8",
            body: JSON.stringify({ run: handle.result }, null, 2),
          };
        };

        if (flags.enableIdempotency && idempKey) {
          const { response, replayed } = await idempotency.execute(idempKey, executeRunPayload);
          telemetry.recordLatency(Date.now() - reqStarted);
          sendOptimizedResponse({
            req,
            res,
            requestId,
            status: response.status,
            contentType: response.contentType,
            body: response.body,
            enableCompression: flags.enableBrotliCompression,
            extraHeaders: { "X-Idempotency-Replayed": String(replayed) },
          });
          return;
        }

        const fresh = await executeRunPayload();
        telemetry.recordLatency(Date.now() - reqStarted);
        sendOptimizedResponse({
          req,
          res,
          requestId,
          status: fresh.status,
          contentType: fresh.contentType,
          body: fresh.body,
          enableCompression: flags.enableBrotliCompression,
        });
        return;
      }

      // 14. Race & 3-Repo Eval
      if (method === "POST" && url.pathname === "/v1/race") {
        const report = await runBenchmarkRace({
          repoPath: options.defaultRepoPath,
          runsBaseDir: options.runsBaseDir,
          provider: options.provider,
          eventBus,
        });
        registerCompletedHandle(report.handles.baseline, false);
        registerCompletedHandle(report.handles.aegis, true);
        const serializable: Omit<BenchmarkRaceReport, "handles"> = {
          taskId: report.taskId,
          taskTitle: report.taskTitle,
          timestamp: report.timestamp,
          task: report.task,
          baseline: report.baseline,
          aegis: report.aegis,
          deltas: report.deltas,
        };
        lastRace = serializable;
        sendJson(res, 200, serializable);
        return;
      }

      if (method === "POST" && url.pathname === "/v1/eval") {
        const { report, handles } = await runMultiRepoEvalSuite({
          runsBaseDir: options.runsBaseDir,
          provider: options.provider,
          eventBus,
        });
        for (const h of handles) {
          registerCompletedHandle(h, h.result.mode === "aegis");
        }
        lastEval = report;
        if (report.tasks.length > 0) lastRace = report.tasks[0];
        sendJson(res, 200, report);
        return;
      }

      // 15. Attestation, OTLP Trace, Compliance Report, Get Run, Rewind, Fork
      const attestMatch = /^\/v1\/runs\/([^/]+)\/attestation$/.exec(url.pathname);
      if (method === "GET" && attestMatch) {
        const id = safeDecodeParam(attestMatch[1]);
        const run = activeHandles.get(id)?.result ?? runStore.get(id);
        if (!run) throw new HttpError(404, "Run not found");
        enforceTenantOwnership(req, run.tenantId);
        const bundle = attestation.signRun(run);
        sendJson(res, 200, bundle);
        return;
      }

      const merkleMatch = /^\/v1\/runs\/([^/]+)\/merkle-proof$/.exec(url.pathname);
      if (method === "GET" && merkleMatch) {
        const id = safeDecodeParam(merkleMatch[1]);
        const run = activeHandles.get(id)?.result ?? runStore.get(id);
        if (!run) throw new HttpError(404, "Run not found");
        enforceTenantOwnership(req, run.tenantId);
        const tree = buildMerkleTreeFromLedger(run.events);
        const rawIndex = Number(url.searchParams.get("index") ?? "0");
        const leafIndex =
          Number.isInteger(rawIndex) && rawIndex >= 0 && rawIndex < tree.leafCount ? rawIndex : 0;
        const proof = generateMerkleInclusionProof(tree, leafIndex);
        sendJson(res, 200, {
          runId: run.runId,
          merkleRoot: tree.merkleRoot,
          treeDepth: tree.depth,
          event: run.events[leafIndex] ?? null,
          proof,
        });
        return;
      }

      const causalMatch = /^\/v1\/runs\/([^/]+)\/causal-dag$/.exec(url.pathname);
      if (method === "GET" && causalMatch) {
        const id = safeDecodeParam(causalMatch[1]);
        const run = activeHandles.get(id)?.result ?? runStore.get(id);
        if (!run) throw new HttpError(404, "Run not found");
        enforceTenantOwnership(req, run.tenantId);
        const dag = buildCausalDagFromRun(run.events, run.subagents);
        sendJson(res, 200, { runId: run.runId, dag });
        return;
      }

      const traceMatch = /^\/v1\/runs\/([^/]+)\/trace$/.exec(url.pathname);
      if (method === "GET" && traceMatch) {
        const id = safeDecodeParam(traceMatch[1]);
        const run = activeHandles.get(id)?.result ?? runStore.get(id);
        if (!run) throw new HttpError(404, "Run not found");
        enforceTenantOwnership(req, run.tenantId);
        sendJson(res, 200, exportOpenTelemetryTrace(run));
        return;
      }

      const reportMatch = /^\/v1\/runs\/([^/]+)\/compliance-report$/.exec(url.pathname);
      if (method === "GET" && reportMatch) {
        const id = safeDecodeParam(reportMatch[1]);
        const run = activeHandles.get(id)?.result ?? runStore.get(id);
        if (!run) throw new HttpError(404, "Run not found");
        enforceTenantOwnership(req, run.tenantId);
        const markdown = generateComplianceAuditReport(run);
        res.writeHead(200, {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": `inline; filename="${id}-compliance-report.md"`,
        });
        res.end(markdown);
        return;
      }

      const runMatch = /^\/v1\/runs\/([^/]+)$/.exec(url.pathname);
      if (method === "GET" && runMatch) {
        const id = safeDecodeParam(runMatch[1]);
        const run = activeHandles.get(id)?.result ?? runStore.get(id);
        if (!run) throw new HttpError(404, "Run not found");
        enforceTenantOwnership(req, run.tenantId);
        sendJson(res, 200, { run });
        return;
      }

      const rewindMatch = /^\/v1\/runs\/([^/]+)\/rewind$/.exec(url.pathname);
      if (method === "POST" && rewindMatch) {
        const runId = safeDecodeParam(rewindMatch[1]);
        const handle = resolveHandle(runId);
        if (!handle) throw new HttpError(404, `Run not found for rewind: ${runId}`);
        enforceTenantOwnership(req, handle.result.tenantId);

        const body = await readJsonBody(req);
        let safeHash: string;
        try {
          safeHash = assertValidCommitHash(String(body.commitHash ?? ""));
        } catch (err) {
          throw new HttpError(400, String(err));
        }

        const rewound = handle.sandbox.rewindToCommit(safeHash);
        const ev = handle.ledger.append({
          kind: "rewound",
          phase: "time_travel",
          summary: `Time-Travel rewound workspace to checkpoint commit ${rewound.currentHead}`,
          data: { requestedCommit: safeHash, currentHead: rewound.currentHead },
          gitCommit: rewound.currentHead,
          meter: handle.result.meter,
        });
        eventBus.emitLedgerEvent(ev, handle.result.tenantId);

        const updated: RunResult = {
          ...handle.result,
          finalDiff: handle.sandbox.getFullDiff(),
          events: handle.ledger.getEvents(),
          auditChainValid: handle.ledger.verifyIntegrity(),
        };
        handle.result = updated;
        runStore.save(updated);
        sendJson(res, 200, { rewound, run: updated });
        return;
      }

      const forkMatch = /^\/v1\/runs\/([^/]+)\/fork$/.exec(url.pathname);
      if (method === "POST" && forkMatch) {
        const runId = safeDecodeParam(forkMatch[1]);
        const parent = resolveHandle(runId);
        if (!parent) throw new HttpError(404, `Parent run not found for forking: ${runId}`);
        enforceTenantOwnership(req, parent.result.tenantId);

        const body = await readJsonBody(req);
        let safeHash: string;
        try {
          safeHash = assertValidCommitHash(
            String(body.commitHash ?? parent.result.checkpoints[0]?.gitCommit ?? ""),
          );
        } catch (err) {
          throw new HttpError(400, String(err));
        }

        const forkedHandle = await forkBlueprintRun({
          parent,
          commitHash: safeHash,
          runsBaseDir: options.runsBaseDir,
          newTask: typeof body.task === "string" ? body.task : undefined,
          provider: options.provider,
          requireFinalApproval: Boolean(body.requireFinalApproval),
          deps: { approvals, eventBus },
        });
        registerCompletedHandle(forkedHandle, true);
        sendJson(res, 201, {
          parentRunId: parent.result.runId,
          forkedFromCommit: safeHash,
          run: forkedHandle.result,
        });
        return;
      }

      respondJson(404, { error: `Route not found: ${method} ${url.pathname}` });
    } catch (err) {
      const status = err instanceof HttpError ? err.statusCode : 500;
      const message = err instanceof HttpError ? err.message : String(err);
      telemetry.recordError({
        requestId,
        method: req.method ?? "GET",
        path: req.url ?? "/",
        statusCode: status,
        message,
      });
      logStructured(status >= 500 ? "error" : "warn", "http_error", {
        requestId,
        status,
        path: req.url ?? "/",
        message,
      });
      respondJson(status, { error: message, requestId });
    }
  });

  server.maxConnections = 1000;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 30_000;

  await new Promise<void>((resolveReady) => {
    server.listen(port, host, () => resolveReady());
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  return {
    server,
    url: `http://${host}:${actualPort}`,
    defaultApiKey: tenants.defaultApiKey,
    adminApiKey,
    close: async () => {
      fleetQueue.shutdown();
      for (const client of sseClients) {
        try {
          client.end();
        } catch {
          // ignore
        }
      }
      sseClients.clear();
      await new Promise<void>((resolveClose, rejectClose) => {
        server.close((err) => (err ? rejectClose(err) : resolveClose()));
      });
    },
  };
}

function safeDecodeParam(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    throw new HttpError(400, `Malformed URL path parameter: "${raw}"`);
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

async function readRawAndJsonBody(
  req: IncomingMessage,
): Promise<{ raw: string; parsed: Record<string, unknown> }> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > MAX_JSON_BODY_BYTES) {
      throw new HttpError(413, `Request payload exceeds ${MAX_JSON_BODY_BYTES} byte limit`);
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return { raw: "", parsed: {} };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new HttpError(400, "JSON request body must be an object");
    }
    return { raw, parsed: parsed as Record<string, unknown> };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, "Malformed JSON request body");
  }
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return (await readRawAndJsonBody(req)).parsed;
}
