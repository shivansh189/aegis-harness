import type { ModelSpec, ModelTier, ProviderKind } from "./types.ts";

const CATALOG: Record<ProviderKind, Record<ModelTier, ModelSpec>> = {
  simulator: {
    fast: {
      provider: "simulator",
      model: "aegis-sim/flash-router",
      tier: "fast",
      inputCostPer1M: 0.3,
      outputCostPer1M: 1.2,
      contextWindow: 1_000_000,
    },
    balanced: {
      provider: "simulator",
      model: "aegis-sim/sonnet-coder",
      tier: "balanced",
      inputCostPer1M: 3.0,
      outputCostPer1M: 15.0,
      contextWindow: 200_000,
    },
    frontier: {
      provider: "simulator",
      model: "aegis-sim/frontier-architect",
      tier: "frontier",
      inputCostPer1M: 15.0,
      outputCostPer1M: 75.0,
      contextWindow: 200_000,
    },
  },
  gemini: {
    fast: {
      provider: "gemini",
      model: process.env.AEGIS_GEMINI_FAST_MODEL ?? "gemini-2.5-flash",
      tier: "fast",
      inputCostPer1M: 0.3,
      outputCostPer1M: 2.5,
      contextWindow: 1_000_000,
    },
    balanced: {
      provider: "gemini",
      model: process.env.AEGIS_GEMINI_BALANCED_MODEL ?? "gemini-2.5-pro",
      tier: "balanced",
      inputCostPer1M: 1.25,
      outputCostPer1M: 10.0,
      contextWindow: 1_000_000,
    },
    frontier: {
      provider: "gemini",
      model: process.env.AEGIS_GEMINI_FRONTIER_MODEL ?? "gemini-2.5-pro",
      tier: "frontier",
      inputCostPer1M: 2.5,
      outputCostPer1M: 15.0,
      contextWindow: 1_000_000,
    },
  },
  openai: {
    fast: {
      provider: "openai",
      model: process.env.AEGIS_OPENAI_FAST_MODEL ?? "gpt-4.1-mini",
      tier: "fast",
      inputCostPer1M: 0.4,
      outputCostPer1M: 1.6,
      contextWindow: 1_000_000,
    },
    balanced: {
      provider: "openai",
      model: process.env.AEGIS_OPENAI_BALANCED_MODEL ?? "gpt-4.1",
      tier: "balanced",
      inputCostPer1M: 2.0,
      outputCostPer1M: 8.0,
      contextWindow: 1_000_000,
    },
    frontier: {
      provider: "openai",
      model: process.env.AEGIS_OPENAI_FRONTIER_MODEL ?? "o3",
      tier: "frontier",
      inputCostPer1M: 2.0,
      outputCostPer1M: 8.0,
      contextWindow: 200_000,
    },
  },
  deepseek: {
    fast: {
      provider: "deepseek",
      model: process.env.AEGIS_DEEPSEEK_FAST_MODEL ?? "deepseek-chat",
      tier: "fast",
      inputCostPer1M: 0.3,
      outputCostPer1M: 1.2,
      contextWindow: 128_000,
    },
    balanced: {
      provider: "deepseek",
      model: process.env.AEGIS_DEEPSEEK_BALANCED_MODEL ?? "deepseek-reasoner",
      tier: "balanced",
      inputCostPer1M: 1.32,
      outputCostPer1M: 3.96,
      contextWindow: 128_000,
    },
    frontier: {
      provider: "deepseek",
      model: process.env.AEGIS_DEEPSEEK_FRONTIER_MODEL ?? "deepseek-reasoner",
      tier: "frontier",
      inputCostPer1M: 1.32,
      outputCostPer1M: 3.96,
      contextWindow: 128_000,
    },
  },
  anthropic: {
    fast: {
      provider: "anthropic",
      model: process.env.AEGIS_ANTHROPIC_FAST_MODEL ?? "claude-3-5-haiku-latest",
      tier: "fast",
      inputCostPer1M: 0.8,
      outputCostPer1M: 4.0,
      contextWindow: 200_000,
    },
    balanced: {
      provider: "anthropic",
      model: process.env.AEGIS_ANTHROPIC_BALANCED_MODEL ?? "claude-sonnet-4-20250514",
      tier: "balanced",
      inputCostPer1M: 3.0,
      outputCostPer1M: 15.0,
      contextWindow: 200_000,
    },
    frontier: {
      provider: "anthropic",
      model: process.env.AEGIS_ANTHROPIC_FRONTIER_MODEL ?? "claude-opus-4-20250514",
      tier: "frontier",
      inputCostPer1M: 15.0,
      outputCostPer1M: 75.0,
      contextWindow: 200_000,
    },
  },
  openrouter: {
    fast: {
      provider: "openrouter",
      model: process.env.AEGIS_OPENROUTER_FAST_MODEL ?? "google/gemini-2.5-flash",
      tier: "fast",
      inputCostPer1M: 0.3,
      outputCostPer1M: 2.5,
      contextWindow: 1_000_000,
    },
    balanced: {
      provider: "openrouter",
      model: process.env.AEGIS_OPENROUTER_BALANCED_MODEL ?? "anthropic/claude-sonnet-4",
      tier: "balanced",
      inputCostPer1M: 3.0,
      outputCostPer1M: 15.0,
      contextWindow: 200_000,
    },
    frontier: {
      provider: "openrouter",
      model: process.env.AEGIS_OPENROUTER_FRONTIER_MODEL ?? "anthropic/claude-opus-4",
      tier: "frontier",
      inputCostPer1M: 15.0,
      outputCostPer1M: 75.0,
      contextWindow: 200_000,
    },
  },
  aegislm: {
    fast: {
      provider: "aegislm",
      model: process.env.AEGISLM_FAST_MODEL ?? "aegislm/3b-q4",
      tier: "fast",
      inputCostPer1M: 0.0,
      outputCostPer1M: 0.0,
      contextWindow: 32_768,
    },
    balanced: {
      provider: "aegislm",
      model: process.env.AEGISLM_BALANCED_MODEL ?? "aegislm/3b-q4",
      tier: "balanced",
      inputCostPer1M: 0.0,
      outputCostPer1M: 0.0,
      contextWindow: 32_768,
    },
    frontier: {
      provider: "aegislm",
      model: process.env.AEGISLM_FRONTIER_MODEL ?? "aegislm/7b-q4",
      tier: "frontier",
      inputCostPer1M: 0.0,
      outputCostPer1M: 0.0,
      contextWindow: 65_536,
    },
  },
  ollama: {
    fast: {
      provider: "ollama",
      model: process.env.AEGIS_OLLAMA_FAST_MODEL ?? "qwen2.5-coder:7b",
      tier: "fast",
      inputCostPer1M: 0.0,
      outputCostPer1M: 0.0,
      contextWindow: 32_768,
    },
    balanced: {
      provider: "ollama",
      model: process.env.AEGIS_OLLAMA_BALANCED_MODEL ?? "qwen2.5-coder:14b",
      tier: "balanced",
      inputCostPer1M: 0.0,
      outputCostPer1M: 0.0,
      contextWindow: 65_536,
    },
    frontier: {
      provider: "ollama",
      model: process.env.AEGIS_OLLAMA_FRONTIER_MODEL ?? "qwen2.5-coder:32b",
      tier: "frontier",
      inputCostPer1M: 0.0,
      outputCostPer1M: 0.0,
      contextWindow: 65_536,
    },
  },
};

export interface RoutingDecision {
  spec: ModelSpec;
  reason: string;
}

export class ModelRouter {
  private readonly provider: ProviderKind;
  private readonly enableDynamicRouting: boolean;

  constructor(provider: ProviderKind, enableDynamicRouting: boolean) {
    this.provider = provider;
    this.enableDynamicRouting = enableDynamicRouting;
  }

  selectModel(context: {
    phase: "discovery" | "implementation" | "repair" | "adversarial_verify" | "distill";
    consecutiveFailures: number;
    doomLoopDetected: boolean;
    budgetRemainingPct: number;
  }): RoutingDecision {
    const family = CATALOG[this.provider];

    // Naive baseline mode: always pays frontier prices for every turn
    if (!this.enableDynamicRouting) {
      return {
        spec: family.frontier,
        reason: "Dynamic routing disabled (single-vendor frontier lock-in)",
      };
    }

    // Emergency budget conservation mode
    if (context.budgetRemainingPct < 15 && context.phase !== "adversarial_verify") {
      return {
        spec: family.fast,
        reason: `Low budget (${context.budgetRemainingPct}% left) -> conserved via fast tier`,
      };
    }

    if (context.doomLoopDetected || context.consecutiveFailures >= 2) {
      return {
        spec: family.frontier,
        reason: `Auto-escalated to frontier (${context.doomLoopDetected ? "doom-loop recovery" : `${context.consecutiveFailures} gate failures`})`,
      };
    }

    switch (context.phase) {
      case "discovery":
      case "distill":
        return {
          spec: family.fast,
          reason: `Phase "${context.phase}" routed to fast tier (10-50x cheaper than frontier)`,
        };
      case "implementation":
        return {
          spec: family.balanced,
          reason: `Phase "implementation" routed to balanced coder tier`,
        };
      case "repair":
      case "adversarial_verify":
        return {
          spec: family.frontier,
          reason: `Phase "${context.phase}" routed to frontier reasoning tier`,
        };
    }
  }
}

export function detectAvailableProvider(preferred?: ProviderKind): ProviderKind {
  if (preferred) return preferred;
  if (process.env.AEGISLM_BASE_URL) return "aegislm";
  if (process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.OPENAI_API_KEY) return "openai";
  if (process.env.DEEPSEEK_API_KEY) return "deepseek";
  if (process.env.OPENROUTER_API_KEY) return "openrouter";
  if (process.env.OLLAMA_BASE_URL) return "ollama";
  return "simulator";
}
