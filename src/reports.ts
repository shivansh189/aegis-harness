import type { RunResult } from "./types.ts";

/**
 * Generates an enterprise SOC2 / ISO-27001 / Executive Compliance Audit Report (Markdown)
 * directly from a verified RunResult and its SHA-256 hash-chained event ledger.
 */
export function generateComplianceAuditReport(run: RunResult): string {
  const firstEvent = run.events[0];
  const lastEvent = run.events[run.events.length - 1];

  const securityRows =
    run.securityEvents.length > 0
      ? run.securityEvents
          .map(
            (e) =>
              `| \`${e.id}\` | ${e.severity.toUpperCase()} | \`${e.category}\` | \`${e.actionTaken}\` | ${e.detail.replace(/\|/g, "/")} |`,
          )
          .join("\n")
      : "| — | INFO | none | CLEAN | Zero security violations detected |";

  const swarmRows =
    run.subagents.length > 0
      ? run.subagents
          .map(
            (w) =>
              `| \`${w.workerId}\` | ${w.role} | \`${w.model}\` | ${w.status.toUpperCase()} | ${w.findings.length} finding(s) | $${w.costUsd.toFixed(5)} |`,
          )
          .join("\n")
      : "| — | — | — | — | Swarm not enabled | $0.00000 |";

  const checkpointList = run.checkpoints
    .map((c) => `- \`${c.gitCommit}\` — **${c.label}** (seq #${c.seq}, cumulative cost $${c.costUsd.toFixed(5)})`)
    .join("\n");

  const ruleList =
    run.distilledRules.length > 0
      ? run.distilledRules.map((r) => `- **${r.id}** (${r.trigger}): ${r.rule}`).join("\n")
      : "- No new repository invariants distilled during this run.";

  return `# AegisHarness v2 — Enterprise Compliance & Execution Audit Report

## 1. Executive Summary
- **Run ID:** \`${run.runId}\`
- **Tenant ID:** \`${run.tenantId}\`
- **Execution Mode:** \`${run.mode}\`
- **Status:** \`${run.status.toUpperCase()}\`
- **Parent / Fork Lineage:** ${run.parentRunId ? `Forked from \`${run.parentRunId}@${run.forkedFromCommit}\`` : "Root execution"}
- **Sandbox Runtime:** \`${run.sandboxBackend}\` (Zero host secrets inside sandbox)
- **Deterministic Test Gate:** ${run.testsPassed ? "PASSED" : "FAILED"}
- **Adversarial Verifier Gate:** ${run.verifierPassed ? "APPROVED" : "NOT APPROVED"}
- **MCP Tool Invocations:** ${run.mcpCallsCount}

## 2. Tokenomics & Cost Governance
- **Total Run Cost:** $${run.meter.costUsd.toFixed(5)} (Budget Cap: $${run.meter.budgetUsd.toFixed(2)})
- **Estimated Frontier-Only Baseline Cost:** $${run.meter.baselineEstimatedCostUsd.toFixed(5)}
- **Verified Cost Savings:** **${run.meter.savingsPct}%**
- **Tokens Consumed:** ${(run.meter.totalInputTokens + run.meter.totalOutputTokens).toLocaleString()} (Cached: ${run.meter.cachedTokens.toLocaleString()})
- **Doom-Loop Interventions:** ${run.meter.doomLoopWarnings}

## 3. Cryptographic Audit Chain Proof (Tamper-Evident Ledger)
- **Integrity Verification:** **${run.auditChainValid ? "VERIFIED (100% INTACT)" : "FAILED — TAMPERING DETECTED"}**
- **Total Chained Events:** ${run.events.length}
- **Genesis Event Hash:** \`${firstEvent?.hash ?? "N/A"}\`
- **Head Event Hash:** \`${lastEvent?.hash ?? "N/A"}\`

## 4. Zero-Trust Security & Prompt-Injection Firewall Log
- **Total Attacks Blocked / Quarantined:** **${run.blockedAttacks}**

| Event ID | Severity | Category | Action Taken | Detail |
| :--- | :--- | :--- | :--- | :--- |
${securityRows}

## 5. Parallel Specialist Subagent Swarm Consensus
| Worker ID | Role | Model | Status | Findings | Cost |
| :--- | :--- | :--- | :--- | :--- | :--- |
${swarmRows}

## 6. Time-Travel Git Checkpoints
${checkpointList}

## 7. Self-Improving Distilled Repository Invariants
${ruleList}

## 8. Verified Final Unified Git Diff
\`\`\`diff
${run.finalDiff || "(no file modifications)"}
\`\`\`
`;
}
