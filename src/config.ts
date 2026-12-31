import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { scanRepository } from "./scanner.ts";
import type { ProviderKind, SandboxBackendKind } from "./types.ts";

export interface AegisRepoConfig {
  version: "1";
  projectName: string;
  testCommand: string;
  preferredProvider?: ProviderKind;
  sandboxBackend?: SandboxBackendKind;
  maxBudgetUsd: number;
  maxSteps: number;
  protectedPaths: string[];
  enableRepoMap: boolean;
  enableEpisodicReflexion: boolean;
  enableStepCritic: boolean;
  enableCamelTaintGuard: boolean;
  bestOfNDefault: number;
}

const CONFIG_FILENAME = "aegis.config.json";

export function loadRepoConfig(repoPath: string): AegisRepoConfig | null {
  const cfgPath = resolve(repoPath, CONFIG_FILENAME);
  if (!existsSync(cfgPath)) return null;
  try {
    return JSON.parse(readFileSync(cfgPath, "utf8")) as AegisRepoConfig;
  } catch {
    return null;
  }
}

/**
 * Deterministically inspects any repository ($0 LLM cost) and generates a tailored,
 * production-ready `aegis.config.json` so AegisHarness can be adopted in 1 command (`aegis init`).
 */
export function initRepoConfig(repoPath: string, overwrite = false): { path: string; config: AegisRepoConfig; created: boolean } {
  const absRepo = resolve(repoPath);
  const cfgPath = resolve(absRepo, CONFIG_FILENAME);
  if (existsSync(cfgPath) && !overwrite) {
    const existing = loadRepoConfig(absRepo);
    if (existing) return { path: cfgPath, config: existing, created: false };
  }

  const scan = scanRepository(absRepo);
  const config: AegisRepoConfig = {
    version: "1",
    projectName: scan.repoName,
    testCommand: scan.suggestedTestCommand,
    sandboxBackend: "auto",
    maxBudgetUsd: 1.5,
    maxSteps: 16,
    protectedPaths:
      scan.protectedPathsFound.length > 0
        ? scan.protectedPathsFound
        : ["src/auth", "migrations/", ".github/workflows/"],
    enableRepoMap: true,
    enableEpisodicReflexion: true,
    enableStepCritic: true,
    enableCamelTaintGuard: true,
    bestOfNDefault: 2,
  };

  writeFileSync(cfgPath, JSON.stringify(config, null, 2) + "\n", "utf8");
  return { path: cfgPath, config, created: true };
}
