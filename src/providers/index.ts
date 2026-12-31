import type { ProviderKind } from "../types.ts";
import { HttpLLMProvider, type LLMProvider } from "./http-providers.ts";
import { LiveSimulatorProvider } from "./simulator.ts";

export type { LLMProvider };

export function createProvider(kind: ProviderKind): LLMProvider {
  if (kind === "simulator") {
    return new LiveSimulatorProvider();
  }
  return new HttpLLMProvider();
}
