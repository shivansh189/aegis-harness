import { executeBlueprintRun, type ActiveRunHandle, type BlueprintRunConfig } from "../blueprint.ts";
import type { RunResult } from "../types.ts";

export interface CandidateStrategy {
  label: string;
  taskDirective?: string;
  enableSwarm?: boolean;
  provider?: BlueprintRunConfig["provider"];
}

export interface ScoredCandidate {
  label: string;
  runId: string;
  score: number; // 0..100 deterministic multi-signal verifier score
  breakdown: {
    tests: number;
    verifier: number;
    policy: number;
    swarm: number;
    diffMinimality: number;
    securityClean: number;
  };
  costUsd: number;
  testsPassed: boolean;
  verifierPassed: boolean;
  diffLines: number;
  result: RunResult;
}

export interface BestOfNReport {
  task: string;
  candidateCount: number;
  winnerLabel: string;
  winnerRunId: string;
  winnerScore: number;
  totalTournamentCostUsd: number;
  candidates: ScoredCandidate[];
  winnerHandle: ActiveRunHandle;
}

/**
 * Deterministic Multi-Signal Patch Verifier Rubric (Agentless + SWE-Search MCTS, ICLR 2025).
 * Scores candidate trajectories out of 100 without LLM-as-a-judge self-bias.
 */
export function scoreCandidateRun(label: string, result: RunResult): ScoredCandidate {
  const tests = result.testsPassed ? 40 : 0;
  const verifier = result.verifierPassed ? 25 : 0;
  const policy = result.policyEvaluation?.allowed ? 15 : 0;

  const swarmCompleted = result.subagents.filter((s) => s.status === "completed").length;
  const swarm =
    result.subagents.length > 0
      ? Math.round((swarmCompleted / result.subagents.length) * 10)
      : result.verifierPassed
        ? 8
        : 0;

  const diffLines = result.finalDiff
    ? result.finalDiff.split(/\r?\n/).filter((l) => (l.startsWith("+") || l.startsWith("-")) && !l.startsWith("+++") && !l.startsWith("---")).length
    : 0;
  // Reward concise, surgical patches (<= 80 changed lines) over bloated rewrites
  const diffMinimality = diffLines > 0 ? (diffLines <= 80 ? 5 : diffLines <= 160 ? 3 : 1) : 0;

  const securityClean = result.auditChainValid && result.status === "completed" ? 5 : 0;
  const score = tests + verifier + policy + swarm + diffMinimality + securityClean;

  return {
    label,
    runId: result.runId,
    score,
    breakdown: { tests, verifier, policy, swarm, diffMinimality, securityClean },
    costUsd: result.meter.costUsd,
    testsPassed: result.testsPassed,
    verifierPassed: result.verifierPassed,
    diffLines,
    result,
  };
}

/**
 * Parallel Best-of-N Trajectory Tournament Runner (SWE-Search / Agentless / CodeMonkeys).
 *
 * Launches N isolated candidate trajectories concurrently (each in its own Git worktree /
 * Docker sandbox with distinct problem-solving directives), evaluates every candidate using
 * the deterministic multi-signal rubric, and selects the single highest-scoring verified patch
 * (tie-breaking on lower diff size, then lower USD cost).
 */
export async function executeBestOfNTournament(params: {
  baseConfig: BlueprintRunConfig;
  runsBaseDir: string;
  strategies?: CandidateStrategy[];
}): Promise<BestOfNReport> {
  const strategies: CandidateStrategy[] = params.strategies ?? [
    {
      label: "surgical-minimal",
      taskDirective: "Strategy: Prefer the smallest, cleanest surgical diff with strict boundary regression tests.",
      enableSwarm: true,
    },
    {
      label: "defensive-hardened",
      taskDirective: "Strategy: Prioritize deep defensive input validation, security hardening, and edge-case coverage.",
      enableSwarm: true,
    },
  ];

  const handles = await Promise.all(
    strategies.map((strat) =>
      executeBlueprintRun(
        {
          ...params.baseConfig,
          task: strat.taskDirective
            ? `${params.baseConfig.task}\n\n[${strat.label}] ${strat.taskDirective}`
            : params.baseConfig.task,
          provider: strat.provider ?? params.baseConfig.provider,
          enableSwarm: strat.enableSwarm ?? params.baseConfig.enableSwarm,
        },
        params.runsBaseDir,
      ),
    ),
  );

  const scored = handles.map((h, i) => ({
    scored: scoreCandidateRun(strategies[i].label, h.result),
    handle: h,
  }));

  scored.sort((a, b) => {
    if (b.scored.score !== a.scored.score) return b.scored.score - a.scored.score;
    if (a.scored.diffLines !== b.scored.diffLines) return a.scored.diffLines - b.scored.diffLines;
    return a.scored.costUsd - b.scored.costUsd;
  });

  const winner = scored[0];
  const totalTournamentCostUsd =
    Math.round(scored.reduce((s, x) => s + x.scored.costUsd, 0) * 100_000) / 100_000;

  return {
    task: params.baseConfig.task,
    candidateCount: scored.length,
    winnerLabel: winner.scored.label,
    winnerRunId: winner.scored.runId,
    winnerScore: winner.scored.score,
    totalTournamentCostUsd,
    candidates: scored.map((x) => x.scored),
    winnerHandle: winner.handle,
  };
}
