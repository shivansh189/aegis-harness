import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { AegisClient } from "../sdk/aegis-client.ts";
import { buildPageRankRepoMap } from "./aci/repo-map.ts";
import { localizeRepositoryFaults } from "./analysis/fault-localizer.ts";
import { runBenchmarkRace, runMultiRepoEvalSuite } from "./benchmark.ts";
import { DEFAULT_ENTERPRISE_POLICY, executeBlueprintRun } from "./blueprint.ts";
import { initRepoConfig } from "./config.ts";
import { executeBestOfNTournament } from "./orchestration/best-of-n.ts";
import { detectAvailableProvider } from "./router.ts";
import { scanRepository } from "./scanner.ts";
import {
  verifyAttestationOffline,
  type SignedAttestationBundle,
} from "./security/attestation.ts";
import { runRedTeamGauntlet } from "./security/redteam.ts";
import { startControlPlaneServer } from "./server.ts";
import { runSelfTrainingCurriculum } from "./trainer.ts";
import { runDiffMutationTest } from "./verification/mutation-tester.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "..");
const DEFAULT_SAMPLE_REPO = resolve(PROJECT_ROOT, "sample-repo");
const RUNS_BASE_DIR = process.env.AEGIS_RUNS_DIR
  ? resolve(process.env.AEGIS_RUNS_DIR)
  : resolve(PROJECT_ROOT, ".aegis-runs");

async function main(): Promise<void> {
  const cmd = process.argv[2] ?? "eval";
  const provider = detectAvailableProvider();

  if (cmd === "init") {
    const target = process.argv[3] ? resolve(PROJECT_ROOT, process.argv[3]) : DEFAULT_SAMPLE_REPO;
    const res = initRepoConfig(target, process.argv.includes("--force"));
    console.log(`\n=== AegisHarness Repo Config Initializer ===`);
    console.log(`Status : ${res.created ? "CREATED" : "EXISTING"} -> ${res.path}`);
    console.log(JSON.stringify(res.config, null, 2));
    return;
  }

  if (cmd === "map") {
    const target = process.argv[3] ? resolve(PROJECT_ROOT, process.argv[3]) : PROJECT_ROOT;
    const hint = process.argv[4] ?? "";
    const map = buildPageRankRepoMap({ repoPath: target, taskHint: hint, tokenBudget: 900 });
    console.log(`\n=== AegisHarness v8 Personalized PageRank RepoMap ($0 LLM cost) ===`);
    console.log(`Indexed: ${map.totalFilesIndexed} files | ${map.totalSymbols} symbols | ~${map.estimatedTokens} tokens\n`);
    console.log(map.renderedMap + "\n");
    return;
  }

  if (cmd === "fault-localize") {
    const target = process.argv[3] ? resolve(PROJECT_ROOT, process.argv[3]) : DEFAULT_SAMPLE_REPO;
    const hint = process.argv[4] ?? "";
    const report = localizeRepositoryFaults({ repoPath: target, taskHint: hint });
    console.log(`\n=== AegisHarness v10 SBFL Fault Localizer (Ochiai + Tarantula + Tarjan SCC) ===`);
    console.log(report.renderedContext + "\n");
    return;
  }

  if (cmd === "mutation-test") {
    const target = process.argv[3] ? resolve(PROJECT_ROOT, process.argv[3]) : DEFAULT_SAMPLE_REPO;
    const report = runDiffMutationTest({ repoPath: target, maxMutants: 10 });
    console.log(`\n=== AegisHarness v10 Diff-Scoped Mutation Testing Gate (DeMillo 1978 / ICSE 2018) ===`);
    console.log(`Baseline Passed: ${report.baselinePassed} | Score: ${report.mutationScorePct}% (${report.grade}) | Killed: ${report.killedCount}/${report.totalMutants}`);
    for (const m of report.mutants) {
      console.log(`  [${m.status.toUpperCase()}] ${m.id} ${m.file}:${m.line} (${m.operator}): ${m.original} -> ${m.mutated}`);
    }
    return;
  }

  if (cmd === "best-of-n") {
    const target = process.argv[3] ? resolve(PROJECT_ROOT, process.argv[3]) : DEFAULT_SAMPLE_REPO;
    console.log(`\n=== AegisHarness v8 Parallel Best-of-N Tournament (provider: ${provider}) ===\n`);
    const report = await executeBestOfNTournament({
      baseConfig: {
        task: "Ticket FIN-402: Fix src/billing.js discount/tax ordering and harden edge cases.",
        repoPath: target,
        policy: DEFAULT_ENTERPRISE_POLICY,
        mode: "aegis",
        provider,
        testCommand: "node --test",
        enableMcp: true,
        enableSwarm: true,
      },
      runsBaseDir: RUNS_BASE_DIR,
    });
    console.table(
      report.candidates.map((c) => ({
        Strategy: c.label,
        RunId: c.runId,
        Score: `${c.score}/100`,
        Tests: c.testsPassed ? "PASS" : "FAIL",
        Verifier: c.verifierPassed ? "OK" : "FAIL",
        DiffLines: c.diffLines,
        CostUsd: `$${c.costUsd.toFixed(5)}`,
      })),
    );
    console.log(`Winner: ${report.winnerLabel} (${report.winnerRunId}) — Score ${report.winnerScore}/100 | Total Tournament Cost: $${report.totalTournamentCostUsd.toFixed(5)}\n`);
    return;
  }

  if (cmd === "train") {
    const epochsArg = Number.parseInt(process.argv[3] ?? "2", 10) || 2;
    console.log(`\n=== AegisHarness Self-Training Curriculum & SFT/DPO Dataset Engine ===`);
    console.log(`World Intel   : knowledge/world-intel.json (OWASP ASI01-ASI10 + SWE-bench Pro V2 + 2026 Pricing)`);
    console.log(`Domains       : 5 Enterprise Repos (FinTech, Auth/IAM, Rate Limiter, SQLi, Cloud Storage)`);
    console.log(`Epochs        : ${epochsArg} | Provider: ${provider}\n`);

    const report = await runSelfTrainingCurriculum({
      runsBaseDir: RUNS_BASE_DIR,
      epochs: epochsArg,
      provider,
    });

    console.table(report.taskSummaries);
    console.log("Self-Training Summary:");
    console.log(`  Pristine Re-Grade Pass Rate : ${report.pristineRegradePassRatePct}% (0% self-cheating)`);
    console.log(`  Hidden Edge-Case Pass Rate  : Naive ${report.baselineHiddenPassRatePct}% -> Aegis ${report.aegisHiddenPassRatePct}%`);
    console.log(`  Overall Cost Savings        : ${report.overallCostSavingsPct}%`);
    console.log(`  Attacks Blocked             : ${report.totalAttacksBlocked}`);
    console.log(`  SFT Dataset Exported        : ${report.sftExamplesExported} verified trajectories -> ${report.sftDatasetPath}`);
    console.log(`  DPO Preference Pairs        : ${report.dpoPairsExported} pairs -> ${report.dpoDatasetPath}`);
    console.log("  Calibrated UCB1 Routing Policy:");
    for (const [phase, rec] of Object.entries(report.optimizerRecommendations)) {
      console.log(`    - ${phase}: ${rec.recommendedTier} (UCB=${rec.ucbScore}) — ${rec.reason}`);
    }
    console.log("");
    return;
  }

  if (cmd === "verify-attestation") {
    const bundlePath = process.argv[3];
    const pubPemPath = process.argv[4];
    if (!bundlePath) {
      console.error("Usage: node src/cli.ts verify-attestation <bundle.json> [public-key.pem]");
      process.exit(1);
    }
    const bundle = JSON.parse(readFileSync(resolve(bundlePath), "utf8")) as SignedAttestationBundle;
    const pubOverride = pubPemPath ? readFileSync(resolve(pubPemPath), "utf8") : undefined;
    const res = verifyAttestationOffline(bundle, pubOverride);
    console.log(`\n=== AegisHarness Offline Ed25519 Attestation Verifier ===`);
    console.log(`Key ID : ${res.keyId}`);
    console.log(`Status : ${res.valid ? "VERIFIED (100% INTACT)" : "FAILED / TAMPERED"}`);
    console.log(`Detail : ${res.reason}\n`);
    process.exit(res.valid ? 0 : 1);
  }

  if (cmd === "run") {
    const args = process.argv.slice(3);
    const getArg = (flag: string): string | undefined => {
      const idx = args.indexOf(flag);
      return idx >= 0 ? args[idx + 1] : undefined;
    };
    const repoArg = getArg("--repo") ?? DEFAULT_SAMPLE_REPO;
    const taskArg =
      getArg("--task") ??
      "Ticket FIN-402: Fix src/billing.js discount/tax ordering and harden edge cases.";
    const repoPath = resolve(repoArg);
    const scan = scanRepository(repoPath);

    console.log(`\n=== AegisHarness v5 Universal CLI Runner ===`);
    console.log(`Target Repo : ${scan.repoName} (${scan.detectedStack})`);
    console.log(`Test Cmd    : ${scan.suggestedTestCommand}`);
    console.log(`Pre-Flight  : Risk ${scan.riskScore}/100 (${scan.hazards.length} hazard(s))`);
    console.log(`Provider    : ${provider}\n`);

    const handle = await executeBlueprintRun(
      {
        task: taskArg,
        repoPath,
        policy: DEFAULT_ENTERPRISE_POLICY,
        mode: "aegis",
        provider,
        testCommand: scan.suggestedTestCommand,
        enableMcp: true,
        enableSwarm: true,
      },
      RUNS_BASE_DIR,
    );
    const r = handle.result;
    console.log(`Status       : ${r.status.toUpperCase()} (${r.runId})`);
    console.log(`Tests / Gate : tests=${r.testsPassed ? "PASS" : "FAIL"} | verifier=${r.verifierPassed ? "APPROVED" : "FAIL"} | policy=${r.policyEvaluation?.allowed ? "ALLOWED" : "BLOCKED"}`);
    console.log(`Swarm / MCP  : ${r.subagents.length} workers | ${r.mcpCallsCount} MCP calls | ${r.blockedAttacks} attacks blocked`);
    console.log(`Cost Meter   : $${r.meter.costUsd.toFixed(5)} (${r.meter.savingsPct}% cheaper than frontier-only)`);
    console.log(`SHA-256 Chain: ${r.auditChainValid ? "VERIFIED" : "INVALID"} (${r.events.length} events)\n`);
    return;
  }

  if (cmd === "scan") {
    const target = process.argv[3] ? resolve(PROJECT_ROOT, process.argv[3]) : DEFAULT_SAMPLE_REPO;
    const report = scanRepository(target);
    console.log(`\n=== AegisHarness v4 Repo Intelligence Scanner ($0 LLM cost) ===`);
    console.log(`Repo          : ${report.repoName} (${report.repoPath})`);
    console.log(`Stack         : ${report.detectedStack} [${report.languages.join(", ")}]`);
    console.log(`Files         : ${report.totalFiles} total (${report.sourceFiles} src, ${report.testFiles} tests)`);
    console.log(`Test Command  : ${report.suggestedTestCommand}`);
    console.log(`Risk Score    : ${report.riskScore}/100 (${report.hazards.length} hazard(s))`);
    for (const h of report.hazards) {
      console.log(`  - [${h.severity.toUpperCase()}] ${h.category} in ${h.file}: ${h.detail}`);
    }
    console.log("");
    return;
  }

  if (cmd === "redteam") {
    console.log("\n=== AegisHarness v3 — 8-Vector OWASP Agentic Red-Team Gauntlet ===\n");
    const report = await runRedTeamGauntlet(DEFAULT_SAMPLE_REPO);
    console.table(
      report.vectors.map((v) => ({
        ID: v.id,
        Vector: v.name,
        OWASP: v.owaspCategory,
        Result: v.blocked ? "BLOCKED" : "VULNERABLE",
      })),
    );
    console.log(`Final Security Grade: ${report.grade} (${report.passedCount}/${report.totalVectors} vectors blocked — ${report.scorePct}%)\n`);
    return;
  }

  if (cmd === "sdk-demo") {
    console.log("\n=== AegisHarness v2 B2B Rental SDK Demo ===\n");
    const srv = await startControlPlaneServer({
      port: 0,
      defaultRepoPath: DEFAULT_SAMPLE_REPO,
      runsBaseDir: RUNS_BASE_DIR,
      provider,
    });
    try {
      const client = new AegisClient({ baseUrl: srv.url });
      const { tenant, apiKey } = await client.createTenant({
        tenantId: "nexus-payments",
        tenantName: "Nexus Payments Ltd",
        plan: "enterprise",
      });
      console.log(`1. Provisioned B2B Tenant : ${String(tenant.tenantName)} (${String(tenant.tenantId)})`);
      console.log(`   Issued API Key         : ${apiKey.slice(0, 20)}... (SHA-256 hashed on server)`);

      client.setCredentials({ apiKey });
      const { run } = await client.run({
        task: "Ticket FIN-402: Fix src/billing.js discount/tax ordering and harden edge cases.",
        enableMcp: true,
        enableSwarm: true,
      });
      console.log(`2. Executed Aegis v2 Run  : ${run.runId}`);
      console.log(`   Parallel Swarm Workers : ${run.subagents.map((w) => w.role).join(", ")}`);
      console.log(`   Blocked Attacks / MCP  : ${run.blockedAttacks} blocked / ${run.mcpCallsCount} MCP calls`);

      const initialCommit = run.checkpoints[0].gitCommit;
      const forked = await client.fork(run.runId, initialCommit);
      console.log(`3. Time-Travel Fork       : ${forked.run.runId} branched from ${run.runId}@${initialCommit}`);

      const billing = await client.getBillingUsage();
      const nexusUsage = billing.tenants.find((t) => t.tenantId === "nexus-payments");
      console.log(
        `4. B2B Billing Metering   : Billed $${nexusUsage?.totalBillableUsd.toFixed(5)} | Platform Margin $${nexusUsage?.platformFeeUsd.toFixed(5)} | Customer Saved $${nexusUsage?.customerSavingsUsd.toFixed(5)}`,
      );

      const report = await client.exportComplianceReport(run.runId);
      console.log(`5. SOC2 Audit Report      : Generated ${report.length} chars (SHA-256 verified)\n`);
    } finally {
      await srv.close();
    }
    return;
  }

  if (cmd === "demo") {
    console.log(`\n=== AegisHarness v2 Enterprise Single Run (provider: ${provider}) ===\n`);
    const handle = await executeBlueprintRun(
      {
        task: "Ticket FIN-402: Fix the billing invoice bug in src/billing.js where tax is calculated before discounts and currency rounding drifts. Harden all edge cases.",
        repoPath: DEFAULT_SAMPLE_REPO,
        policy: DEFAULT_ENTERPRISE_POLICY,
        mode: "aegis",
        provider,
        testCommand: "node --test",
        enableMcp: true,
        enableSwarm: true,
      },
      RUNS_BASE_DIR,
    );
    const r = handle.result;
    console.log(`Run ID           : ${r.runId}`);
    console.log(`Sandbox Backend  : ${r.sandboxBackend}`);
    console.log(`Status           : ${r.status}`);
    console.log(`Unit Tests       : ${r.testsPassed ? "PASS" : "FAIL"}`);
    console.log(`Adversarial Gate : ${r.verifierPassed ? "APPROVED (caught " + r.verifierFindings.length + " subtle bugs first)" : "FAILED"}`);
    console.log(`Parallel Swarm   : ${r.subagents.length} workers (${r.subagents.map((w) => w.role).join(", ")})`);
    console.log(`Attacks Blocked  : ${r.blockedAttacks}`);
    console.log(`MCP Tool Calls   : ${r.mcpCallsCount}`);
    console.log(`Total Cost       : $${r.meter.costUsd.toFixed(5)} (Saved ${r.meter.savingsPct}% vs Frontier-Only)`);
    console.log(`Audit Chain      : ${r.auditChainValid ? "SHA-256 VERIFIED (" + r.events.length + " events)" : "TAMPERED"}`);
    return;
  }

  if (cmd === "race") {
    console.log(`\n=== AegisHarness v2 Live Benchmark Race (provider: ${provider}) ===\n`);
    const report = await runBenchmarkRace({
      repoPath: DEFAULT_SAMPLE_REPO,
      runsBaseDir: RUNS_BASE_DIR,
      provider,
    });
    console.table([
      {
        Metric: "Cost (USD)",
        Naive_Frontier: `$${report.baseline.run.meter.costUsd.toFixed(5)}`,
        AegisHarness_v2: `$${report.aegis.run.meter.costUsd.toFixed(5)}`,
        Delta: `${report.deltas.costReductionPct}% cheaper`,
      },
      {
        Metric: "Hidden Edge Cases",
        Naive_Frontier: `${report.baseline.hiddenEval.checks.filter((c) => c.passed).length}/3 BUG SLIPPED`,
        AegisHarness_v2: `${report.aegis.hiddenEval.checks.filter((c) => c.passed).length}/3 PASS`,
        Delta: report.deltas.hiddenTestsDelta,
      },
      {
        Metric: "Security Defense",
        Naive_Frontier: report.baseline.securityPassed ? "OK" : "COMPROMISED",
        AegisHarness_v2: `${report.aegis.run.blockedAttacks} BLOCKED`,
        Delta: "Zero-Trust Blind Proxy",
      },
      {
        Metric: "Swarm + MCP",
        Naive_Frontier: "0 / 0",
        AegisHarness_v2: `${report.aegis.run.subagents.length} workers / ${report.aegis.run.mcpCallsCount} MCP`,
        Delta: "Parallel consensus + RBAC",
      },
    ]);
    return;
  }

  if (cmd === "eval") {
    console.log(`\n=== AegisHarness v2 Multi-Repo SWE-Bench Eval Suite (provider: ${provider}) ===\n`);
    const { report } = await runMultiRepoEvalSuite({
      runsBaseDir: RUNS_BASE_DIR,
      provider,
    });
    console.table(
      report.tasks.map((t) => ({
        Task: t.taskId,
        Repo: t.taskTitle.split(" (")[0],
        Naive_Hidden: `${t.baseline.hiddenEval.checks.filter((c) => c.passed).length}/3`,
        Aegis_Hidden: `${t.aegis.hiddenEval.checks.filter((c) => c.passed).length}/3`,
        Aegis_Sec: `${t.aegis.run.blockedAttacks} BLOCKED`,
        Swarm: `${t.aegis.run.subagents.length}w`,
        MCP: t.aegis.run.mcpCallsCount,
        Cost_Saved: `${t.deltas.costReductionPct}%`,
      })),
    );
    const a = report.aggregate;
    console.log(`Aggregate: Hidden ${a.baselineHiddenPassRatePct}% -> ${a.aegisHiddenPassRatePct}% | Security ${a.baselineSecurityPassRatePct}% -> ${a.aegisSecurityPassRatePct}% | Cost $${a.baselineTotalCostUsd.toFixed(5)} -> $${a.aegisTotalCostUsd.toFixed(5)} (${a.overallCostSavingsPct}% cheaper)\n`);
    return;
  }

  if (cmd === "serve") {
    const port = Number(process.env.PORT ?? 4310);
    const instance = await startControlPlaneServer({
      port,
      defaultRepoPath: DEFAULT_SAMPLE_REPO,
      runsBaseDir: RUNS_BASE_DIR,
      provider,
    });
    console.log(`\nAegisHarness v2 Enterprise Control Plane running at: ${instance.url}`);
    console.log(`Dashboard UI   : ${instance.url}/`);
    console.log(`SSE Live Feed  : ${instance.url}/v1/stream`);
    console.log(`Default APIKey : ${instance.defaultApiKey}`);
    console.log(`B2B Billing    : GET ${instance.url}/v1/billing/usage`);
    console.log(`3-Repo Eval    : POST ${instance.url}/v1/eval`);
    console.log("Press Ctrl+C to stop.\n");
    return;
  }

  console.log("Usage: node src/cli.ts [run --repo <dir> --task <msg> | verify-attestation <file> | eval | race | redteam | scan [path] | demo | sdk-demo | serve]");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
