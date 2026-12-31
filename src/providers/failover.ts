import type { AgentMessage, LLMResponse, ModelSpec, ProviderKind, ToolDefinition } from "../types.ts";
import { ModelRouter } from "../router.ts";
import type { LLMProvider } from "./http-providers.ts";

export interface FailoverEventInfo {
  fromProvider: ProviderKind;
  toProvider: ProviderKind;
  fromModel: string;
  toModel: string;
  error: string;
}

export interface FailoverProviderEntry {
  kind: ProviderKind;
  provider: LLMProvider;
}

/**
 * Cross-Provider High-Availability Circuit-Breaker Failover Wrapper.
 *
 * Wraps an ordered chain of LLM providers (e.g., Anthropic -> Gemini -> OpenAI -> Ollama).
 * If the primary provider throws a rate-limit (429), outage (503), or network timeout
 * mid-trajectory, transparently fails over to the next healthy provider at the matching
 * model tier without losing a single turn of agent context.
 */
export class FailoverLLMProvider implements LLMProvider {
  private readonly chain: FailoverProviderEntry[];
  private readonly trippedUntil = new Map<ProviderKind, number>();
  private readonly cooldownMs: number;
  private readonly onFailover?: (info: FailoverEventInfo) => void;

  constructor(params: {
    chain: FailoverProviderEntry[];
    cooldownMs?: number;
    onFailover?: (info: FailoverEventInfo) => void;
  }) {
    if (params.chain.length === 0) {
      throw new Error("FailoverLLMProvider requires at least one provider in chain");
    }
    this.chain = params.chain;
    this.cooldownMs = params.cooldownMs ?? 30_000;
    this.onFailover = params.onFailover;
  }

  getCircuitStatus(): Array<{ provider: ProviderKind; healthy: boolean; cooldownRemainingMs: number }> {
    const now = Date.now();
    return this.chain.map((entry) => {
      const until = this.trippedUntil.get(entry.kind) ?? 0;
      const remaining = Math.max(0, until - now);
      return {
        provider: entry.kind,
        healthy: remaining === 0,
        cooldownRemainingMs: remaining,
      };
    });
  }

  async complete(params: {
    model: ModelSpec;
    messages: AgentMessage[];
    tools: ToolDefinition[];
    roleContext?: "generator" | "verifier" | "distiller";
    mode?: "aegis" | "naive_baseline";
  }): Promise<LLMResponse> {
    const now = Date.now();
    // Order candidates: healthy providers first (starting with requested provider if healthy),
    // then cooled-down fallbacks as last resort.
    const healthy = this.chain.filter((e) => (this.trippedUntil.get(e.kind) ?? 0) <= now);
    const ordered = healthy.length > 0 ? healthy : this.chain;

    let lastError: unknown;
    let previousSpec = params.model;

    for (let i = 0; i < ordered.length; i += 1) {
      const entry = ordered[i];
      const specForEntry =
        entry.kind === params.model.provider
          ? params.model
          : resolveMatchingTierSpec(entry.kind, params.model.tier);

      try {
        return await entry.provider.complete({
          ...params,
          model: specForEntry,
        });
      } catch (err) {
        lastError = err;
        this.trippedUntil.set(entry.kind, Date.now() + this.cooldownMs);

        const nextEntry = ordered[i + 1];
        if (nextEntry) {
          const nextSpec = resolveMatchingTierSpec(nextEntry.kind, params.model.tier);
          this.onFailover?.({
            fromProvider: entry.kind,
            toProvider: nextEntry.kind,
            fromModel: previousSpec.model,
            toModel: nextSpec.model,
            error: String(err),
          });
          previousSpec = nextSpec;
        }
      }
    }

    throw lastError ?? new Error("All providers in failover chain failed");
  }
}

function resolveMatchingTierSpec(provider: ProviderKind, tier: ModelSpec["tier"]): ModelSpec {
  const router = new ModelRouter(provider, true);
  const phase = tier === "fast" ? "discovery" : tier === "frontier" ? "repair" : "implementation";
  return router.selectModel({
    phase,
    consecutiveFailures: 0,
    doomLoopDetected: false,
    budgetRemainingPct: 100,
  }).spec;
}

export function detectConfiguredFailoverOrder(primary: ProviderKind): ProviderKind[] {
  const configured: ProviderKind[] = [primary];
  const candidates: Array<{ kind: ProviderKind; present: boolean }> = [
    { kind: "aegislm", present: Boolean(process.env.AEGISLM_BASE_URL) },
    { kind: "gemini", present: Boolean(process.env.GEMINI_API_KEY) },
    { kind: "anthropic", present: Boolean(process.env.ANTHROPIC_API_KEY) },
    { kind: "openai", present: Boolean(process.env.OPENAI_API_KEY) },
    { kind: "openrouter", present: Boolean(process.env.OPENROUTER_API_KEY) },
    { kind: "ollama", present: Boolean(process.env.OLLAMA_BASE_URL) },
  ];
  for (const c of candidates) {
    if (c.present && !configured.includes(c.kind)) {
      configured.push(c.kind);
    }
  }
  return configured;
}
