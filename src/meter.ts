import { createHash } from "node:crypto";
import type { MeterSnapshot, ModelSpec, TenantPolicy } from "./types.ts";

// Baseline frontier pricing used to calculate cost savings vs. single-frontier bloated harnesses
const BASELINE_FRONTIER_INPUT_PER_1M = 15.0;
const BASELINE_FRONTIER_OUTPUT_PER_1M = 75.0;
const BLOATED_HARNESS_PROMPT_OVERHEAD_TOKENS = 11_500;

function safeNonNeg(n: number): number {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0;
}

export class ResourceMeter {
  private readonly policy: TenantPolicy;
  private readonly startedAt: number;
  private step = 0;
  private totalInputTokens = 0;
  private totalOutputTokens = 0;
  private cachedTokens = 0;
  private costUsd = 0;
  private baselineEstimatedCostUsd = 0;
  private contextTokens = 0;
  private contextWindow = 200_000;
  private recentActionHashes: string[] = [];
  private doomLoopWarnings = 0;

  constructor(policy: TenantPolicy) {
    this.policy = policy;
    this.startedAt = Date.now();
  }

  recordTurn(params: {
    model: ModelSpec;
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens?: number;
    currentContextTokens: number;
    mode: "aegis" | "naive_baseline";
  }): void {
    this.step += 1;
    const inputTokens = safeNonNeg(params.inputTokens);
    const outputTokens = safeNonNeg(params.outputTokens);
    const cached = Math.min(inputTokens, safeNonNeg(params.cachedInputTokens ?? 0));
    const billableInput = Math.max(0, inputTokens - cached * 0.9);

    this.totalInputTokens += inputTokens;
    this.totalOutputTokens += outputTokens;
    this.cachedTokens += cached;
    this.contextTokens = safeNonNeg(params.currentContextTokens);
    this.contextWindow = Math.max(1, safeNonNeg(params.model.contextWindow) || 200_000);

    const turnCost =
      (billableInput / 1_000_000) * safeNonNeg(params.model.inputCostPer1M) +
      (outputTokens / 1_000_000) * safeNonNeg(params.model.outputCostPer1M);
    this.costUsd += turnCost;

    // Estimate what a standard bloated frontier-only harness would have spent on this turn
    const baselineInput =
      params.mode === "naive_baseline"
        ? inputTokens
        : inputTokens + BLOATED_HARNESS_PROMPT_OVERHEAD_TOKENS;
    const baselineTurnCost =
      (baselineInput / 1_000_000) * BASELINE_FRONTIER_INPUT_PER_1M +
      (outputTokens / 1_000_000) * BASELINE_FRONTIER_OUTPUT_PER_1M;
    this.baselineEstimatedCostUsd += baselineTurnCost;
  }

  recordToolSignature(toolName: string, args: Record<string, unknown>, failed: boolean): {
    isDoomLoop: boolean;
    message?: string;
  } {
    const sig = createHash("sha1")
      .update(`${toolName}:${JSON.stringify(args)}:${failed ? "err" : "ok"}`)
      .digest("hex")
      .slice(0, 12);

    this.recentActionHashes.push(sig);
    if (this.recentActionHashes.length > 8) {
      this.recentActionHashes.shift();
    }

    const repeats = this.recentActionHashes.filter((h) => h === sig).length;
    if (repeats >= 2) {
      this.doomLoopWarnings += 1;
      return {
        isDoomLoop: true,
        message: `Doom-loop detected: identical tool call "${toolName}" repeated ${repeats} times. Change strategy or escalate tier.`,
      };
    }
    return { isDoomLoop: false };
  }

  checkLimits(): { ok: true } | { ok: false; reason: string } {
    const elapsedMs = Date.now() - this.startedAt;
    if (this.costUsd >= this.policy.maxBudgetUsd) {
      return {
        ok: false,
        reason: `Hard budget kill-switch triggered ($${this.costUsd.toFixed(4)} >= $${this.policy.maxBudgetUsd.toFixed(4)})`,
      };
    }
    if (this.step >= this.policy.maxSteps) {
      return {
        ok: false,
        reason: `Max steps reached (${this.step}/${this.policy.maxSteps})`,
      };
    }
    if (this.doomLoopWarnings >= 4) {
      return {
        ok: false,
        reason: `Hard doom-loop circuit breaker triggered (${this.doomLoopWarnings} repeated identical tool loops)`,
      };
    }
    if (elapsedMs >= this.policy.maxDurationMs) {
      return {
        ok: false,
        reason: `Max duration exceeded (${elapsedMs}ms >= ${this.policy.maxDurationMs}ms)`,
      };
    }
    return { ok: true };
  }

  snapshot(): MeterSnapshot {
    const elapsedMs = Math.max(1, Date.now() - this.startedAt);
    const budgetRemainingPct = Math.max(
      0,
      Math.round(((this.policy.maxBudgetUsd - this.costUsd) / Math.max(0.0001, this.policy.maxBudgetUsd)) * 1000) / 10,
    );
    const contextFillPct = Math.min(
      100,
      Math.round((this.contextTokens / Math.max(1, this.contextWindow)) * 1000) / 10,
    );
    const savingsPct =
      this.baselineEstimatedCostUsd > 0
        ? Math.max(
            0,
            Math.round(((this.baselineEstimatedCostUsd - this.costUsd) / this.baselineEstimatedCostUsd) * 1000) / 10,
          )
        : 0;

    return {
      step: this.step,
      maxSteps: this.policy.maxSteps,
      elapsedMs,
      maxDurationMs: this.policy.maxDurationMs,
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      cachedTokens: this.cachedTokens,
      costUsd: Math.round(this.costUsd * 100_000) / 100_000,
      budgetUsd: this.policy.maxBudgetUsd,
      budgetRemainingPct,
      contextTokens: this.contextTokens,
      contextWindow: this.contextWindow,
      contextFillPct,
      baselineEstimatedCostUsd: Math.round(this.baselineEstimatedCostUsd * 100_000) / 100_000,
      savingsPct,
      doomLoopWarnings: this.doomLoopWarnings,
    };
  }

  /**
   * Freehand-inspired live telemetry banner injected into the agent's observation
   * so the model self-regulates context, speed, and budget without rigid cages.
   */
  formatLiveBanner(): string {
    const s = this.snapshot();
    return (
      `[AEGIS METER | step=${s.step}/${s.maxSteps} | ` +
      `cost=$${s.costUsd.toFixed(4)}/$${s.budgetUsd.toFixed(2)} (${s.budgetRemainingPct}% left) | ` +
      `ctx=${s.contextTokens}/${s.contextWindow} (${s.contextFillPct}%) | ` +
      `elapsed=${(s.elapsedMs / 1000).toFixed(1)}s | savings_vs_frontier=${s.savingsPct}%]`
    );
  }
}
