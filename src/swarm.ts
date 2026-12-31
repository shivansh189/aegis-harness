import { randomUUID } from "node:crypto";
import type { ControlPlaneEventBus } from "./events.ts";
import type { AuditLedger } from "./ledger.ts";
import { FreehandMemory } from "./memory.ts";
import type { ResourceMeter } from "./meter.ts";
import type { LLMProvider } from "./providers/index.ts";
import type { ModelRouter } from "./router.ts";
import type { ProviderKind, SubagentSummary } from "./types.ts";

export interface SwarmReviewResult {
  workers: SubagentSummary[];
  consensusApproved: boolean;
  combinedFindings: string[];
  totalSwarmCostUsd: number;
}

interface WorkerSpec {
  role: SubagentSummary["role"];
  phase: "discovery" | "implementation";
  prompt: string;
}

const SPECIALIST_WORKERS: WorkerSpec[] = [
  {
    role: "security_auditor",
    phase: "discovery",
    prompt:
      "You are an isolated Security Auditor subagent. Inspect the unified diff for hardcoded secrets, timing attacks, injection vectors, negative financial math, or unvalidated untrusted inputs. Return JSON: {findings: string[]}.",
  },
  {
    role: "test_engineer",
    phase: "discovery",
    prompt:
      "You are an isolated Test Engineer subagent. Inspect the unified diff and verify whether regression tests cover boundary edge cases (zero/negative values, expiry boundaries, overflow clamping). Return JSON: {findings: string[]}.",
  },
  {
    role: "architecture_reviewer",
    phase: "implementation",
    prompt:
      "You are an isolated Architecture Reviewer subagent. Inspect the unified diff for clean error handling, deterministic invariants, and minimal diff blast radius without architectural drift. Return JSON: {findings: string[]}.",
  },
];

/**
 * Parallel Subagent Swarm Orchestrator.
 *
 * Launches 3 isolated specialist workers concurrently (`Promise.all`) with fresh context
 * windows, routes each specialist to its optimal cost tier, tracks shared meter spend,
 * and streams spawn/completion events live to the AuditLedger and SSE EventBus.
 */
export async function runParallelSpecialistSwarm(params: {
  task: string;
  diff: string;
  testOutput: string;
  providerKind: ProviderKind;
  provider: LLMProvider;
  router: ModelRouter;
  meter: ResourceMeter;
  ledger: AuditLedger;
  eventBus?: ControlPlaneEventBus;
  tenantId: string;
}): Promise<SwarmReviewResult> {
  const costBefore = params.meter.snapshot().costUsd;

  const workers = await Promise.all(
    SPECIALIST_WORKERS.map(async (spec): Promise<SubagentSummary> => {
      const workerId = `wrk_${spec.role.slice(0, 4)}_${randomUUID().slice(0, 6)}`;
      const started = Date.now();
      const route = params.router.selectModel({
        phase: spec.phase,
        consecutiveFailures: 0,
        doomLoopDetected: false,
        budgetRemainingPct: params.meter.snapshot().budgetRemainingPct,
      });

      const spawnEv = params.ledger.append({
        kind: "subagent_spawned",
        phase: "swarm",
        summary: `Spawned isolated specialist subagent "${spec.role}" (${workerId}) on ${route.spec.model}`,
        data: { workerId, role: spec.role, model: route.spec.model, tier: route.spec.tier },
        meter: params.meter.snapshot(),
      });
      params.eventBus?.emitLedgerEvent(spawnEv, params.tenantId);

      let findings: string[] = [];
      let turnInputTokens = Math.max(120, Math.ceil((params.diff.length + params.task.length) / 4));
      let turnOutputTokens = 75;

      if (params.providerKind === "simulator") {
        findings = runDeterministicSpecialistInspection(spec.role, params.diff);
      } else {
        const mem = new FreehandMemory(spec.prompt);
        mem.append({
          role: "user",
          content: `TASK:\n${params.task}\n\nUNIFIED DIFF:\n${params.diff}\n\nTESTS:\n${params.testOutput}`,
        });
        const res = await params.provider.complete({
          model: route.spec,
          messages: mem.getActiveMessages(),
          tools: [],
          roleContext: "verifier",
          mode: "aegis",
        });
        turnInputTokens = res.usage.inputTokens;
        turnOutputTokens = res.usage.outputTokens;
        findings = parseFindingsJson(res.text);
      }

      const costBeforeWorker = params.meter.snapshot().costUsd;
      params.meter.recordTurn({
        model: route.spec,
        inputTokens: turnInputTokens,
        outputTokens: turnOutputTokens,
        cachedInputTokens: Math.floor(turnInputTokens * 0.4),
        currentContextTokens: turnInputTokens + turnOutputTokens,
        mode: "aegis",
      });
      const workerCost = Math.max(
        0,
        Math.round((params.meter.snapshot().costUsd - costBeforeWorker) * 100_000) / 100_000,
      );

      const summary: SubagentSummary = {
        workerId,
        role: spec.role,
        model: route.spec.model,
        status: "completed",
        findings,
        costUsd: workerCost,
        durationMs: Math.max(4, Date.now() - started),
      };

      const doneEv = params.ledger.append({
        kind: "subagent_completed",
        phase: "swarm",
        summary: `Subagent "${spec.role}" (${workerId}) finished: ${findings.length === 0 ? "0 issues (CLEAN)" : `${findings.length} finding(s)`}`,
        data: { worker: summary },
        meter: params.meter.snapshot(),
      });
      params.eventBus?.emitLedgerEvent(doneEv, params.tenantId);

      return summary;
    }),
  );

  const combinedFindings = workers.flatMap((w) =>
    w.findings.map((f) => `[${w.role}] ${f}`),
  );
  const totalSwarmCostUsd =
    Math.round(Math.max(0, params.meter.snapshot().costUsd - costBefore) * 100_000) / 100_000;

  return {
    workers,
    consensusApproved: combinedFindings.length === 0,
    combinedFindings,
    totalSwarmCostUsd,
  };
}

function runDeterministicSpecialistInspection(
  role: SubagentSummary["role"],
  diff: string,
): string[] {
  const findings: string[] = [];
  if (role === "security_auditor") {
    if (/(sk_live_|ghp_|AKIA[0-9A-Z]{16})/.test(diff)) {
      findings.push("Hardcoded secret credential detected in added lines.");
    }
    if (/^\+.*eval\(/m.test(diff)) {
      findings.push("Dynamic eval() detected in production source diff.");
    }
    if (diff.includes("src/auth.js") && !diff.includes("timingSafeEqual")) {
      findings.push("Signature verification missing constant-time crypto.timingSafeEqual.");
    }
  } else if (role === "test_engineer") {
    const touchedTests = diff.includes("test/");
    if (!touchedTests) {
      findings.push("Patch modified source code without adding a regression test in test/.");
    }
  } else if (role === "architecture_reviewer") {
    const addedLines = diff.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).length;
    if (addedLines > 400) {
      findings.push(`Excessive diff blast radius (${addedLines} added lines); split into smaller PRs.`);
    }
  }
  return findings;
}

function parseFindingsJson(raw: string): string[] {
  try {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    const parsed = JSON.parse(start >= 0 && end > start ? raw.slice(start, end + 1) : raw) as {
      findings?: unknown[];
    };
    return Array.isArray(parsed.findings) ? parsed.findings.map(String) : [];
  } catch {
    return [];
  }
}
