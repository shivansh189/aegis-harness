import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ModelTier, RunResult } from "./types.ts";

export interface ArmTelemetry {
  key: string;
  phase: string;
  tier: ModelTier;
  trials: number;
  successes: number;
  totalCostUsd: number;
  totalLatencyMs: number;
  avgReward: number;
}

export interface OptimizerStatsReport {
  totalObservations: number;
  arms: Array<
    ArmTelemetry & {
      successRatePct: number;
      avgCostUsd: number;
      ucbScore: number;
    }
  >;
  recommendations: Record<string, { recommendedTier: ModelTier; reason: string; ucbScore: number }>;
}

/**
 * Self-Optimizing Cost-Aware Contextual Bandit (UCB1) Model Router Telemetry Engine.
 *
 * Continuously learns from real completed runs which model tier (`fast`, `balanced`, `frontier`)
 * yields the best quality-per-dollar reward for each execution phase (`discovery`, `implementation`,
 * `repair`, `adversarial_verify`, `distill`).
 */
export class BanditRoutingOptimizer {
  private readonly storePath: string;
  private readonly arms = new Map<string, ArmTelemetry>();

  constructor(runsBaseDir: string) {
    mkdirSync(runsBaseDir, { recursive: true });
    this.storePath = resolve(runsBaseDir, "router-telemetry.json");
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (!existsSync(this.storePath)) return;
    try {
      const items = JSON.parse(readFileSync(this.storePath, "utf8")) as ArmTelemetry[];
      for (const item of items) {
        this.arms.set(item.key, item);
      }
    } catch {
      // start fresh
    }
  }

  private persist(): void {
    writeFileSync(
      this.storePath,
      JSON.stringify(Array.from(this.arms.values()), null, 2),
      "utf8",
    );
  }

  recordObservation(params: {
    phase: string;
    tier: ModelTier;
    succeeded: boolean;
    costUsd: number;
    latencyMs: number;
  }): void {
    const key = `${params.phase}::${params.tier}`;
    const existing = this.arms.get(key) ?? {
      key,
      phase: params.phase,
      tier: params.tier,
      trials: 0,
      successes: 0,
      totalCostUsd: 0,
      totalLatencyMs: 0,
      avgReward: 0,
    };

    const quality = params.succeeded ? 1.0 : 0.0;
    const costPenalty = Math.min(1, params.costUsd / 0.25) * 0.65;
    const latencyPenalty = Math.min(1, params.latencyMs / 15_000) * 0.05;
    const reward = Math.max(0, Math.round((quality - costPenalty - latencyPenalty) * 1000) / 1000);

    const nextTrials = existing.trials + 1;
    existing.avgReward =
      Math.round(((existing.avgReward * existing.trials + reward) / nextTrials) * 1000) / 1000;
    existing.trials = nextTrials;
    if (params.succeeded) existing.successes += 1;
    existing.totalCostUsd = round5(existing.totalCostUsd + params.costUsd);
    existing.totalLatencyMs += Math.max(1, Math.round(params.latencyMs));

    this.arms.set(key, existing);
    this.persist();
  }

  /**
   * Ingests every routing decision from a finished RunResult into the online bandit.
   */
  recordRun(run: RunResult): void {
    const routingEvents = run.events.filter((e) => e.kind === "model_routed");
    if (routingEvents.length === 0) return;

    const succeeded = run.status === "completed" && run.testsPassed && run.verifierPassed;
    const perStepCost = run.meter.costUsd / Math.max(1, routingEvents.length);
    const perStepLatency = run.meter.elapsedMs / Math.max(1, routingEvents.length);

    for (const ev of routingEvents) {
      const tierRaw = String(ev.data.tier ?? "balanced");
      const tier: ModelTier =
        tierRaw === "fast" || tierRaw === "frontier" ? tierRaw : "balanced";
      this.recordObservation({
        phase: ev.phase,
        tier,
        succeeded,
        costUsd: perStepCost,
        latencyMs: perStepLatency,
      });
    }
  }

  getStats(): OptimizerStatsReport {
    const all = Array.from(this.arms.values());
    const totalObservations = all.reduce((s, a) => s + a.trials, 0);
    const logN = Math.log(Math.max(2, totalObservations));

    const enriched = all.map((a) => {
      const successRatePct =
        a.trials > 0 ? Math.round((a.successes / a.trials) * 1000) / 10 : 0;
      const avgCostUsd = a.trials > 0 ? round5(a.totalCostUsd / a.trials) : 0;
      const exploration = Math.sqrt((0.5 * logN) / Math.max(1, a.trials));
      const ucbScore = Math.round((a.avgReward + exploration) * 1000) / 1000;
      return { ...a, successRatePct, avgCostUsd, ucbScore };
    });

    const phases = Array.from(new Set(enriched.map((a) => a.phase)));
    const recommendations: OptimizerStatsReport["recommendations"] = {};
    for (const phase of phases) {
      const candidates = enriched
        .filter((a) => a.phase === phase)
        .sort((x, y) => y.ucbScore - x.ucbScore);
      const best = candidates[0];
      if (best) {
        recommendations[phase] = {
          recommendedTier: best.tier,
          ucbScore: best.ucbScore,
          reason: `Empirical UCB1 winner: ${best.successRatePct}% pass rate at avg $${best.avgCostUsd.toFixed(5)}/step (${best.trials} trials)`,
        };
      }
    }

    return {
      totalObservations,
      arms: enriched.sort((a, b) => b.ucbScore - a.ucbScore),
      recommendations,
    };
  }
}

function round5(n: number): number {
  return Math.round(n * 100_000) / 100_000;
}
