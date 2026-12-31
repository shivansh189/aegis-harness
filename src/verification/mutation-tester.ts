import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, relative, resolve } from "node:path";

export interface MutantOutcome {
  id: string;
  file: string;
  line: number;
  operator: string;
  original: string;
  mutated: string;
  status: "killed" | "survived" | "timeout";
  durationMs: number;
}

export interface MutationTestReport {
  algorithm: "Diff-Scoped Mutation Testing Gate (DeMillo-Lipton-Sayward 1978 / Google ICSE 2018)";
  repoPath: string;
  baselinePassed: boolean;
  totalMutants: number;
  killedCount: number;
  survivedCount: number;
  timeoutCount: number;
  mutationScorePct: number;
  grade: "STRONG" | "MODERATE" | "WEAK" | "BASELINE_FAILED";
  mutants: MutantOutcome[];
  durationMs: number;
}

interface MutationOperator {
  name: string;
  pattern: RegExp;
  replace: (match: string) => string;
}

const MUTATION_OPERATORS: MutationOperator[] = [
  { name: "ARITH_SUB_TO_ADD", pattern: /(\s)-(\s)/, replace: (m) => m.replace("-", "+") },
  { name: "ARITH_ADD_TO_SUB", pattern: /(\s)\+(\s)/, replace: (m) => m.replace("+", "-") },
  { name: "ARITH_MUL_TO_DIV", pattern: /(\s)\*(\s)/, replace: (m) => m.replace("*", "/") },
  { name: "REL_GTE_TO_GT", pattern: /(\s)>=(\s)/, replace: (m) => m.replace(">=", ">") },
  { name: "REL_LTE_TO_LT", pattern: /(\s)<=(\s)/, replace: (m) => m.replace("<=", "<") },
  { name: "REL_LT_TO_LTE", pattern: /(\s)<(\s)/, replace: (m) => m.replace("<", "<=") },
  { name: "REL_GT_TO_GTE", pattern: /(\s)>(\s)/, replace: (m) => m.replace(">", ">=") },
  { name: "EQ_STRICT_NEGATE", pattern: /(\s)===(\s)/, replace: (m) => m.replace("===", "!==") },
  { name: "NEQ_STRICT_NEGATE", pattern: /(\s)!==(\s)/, replace: (m) => m.replace("!==", "===") },
  { name: "LOGIC_AND_TO_OR", pattern: /(\s)&&(\s)/, replace: (m) => m.replace("&&", "||") },
  { name: "LOGIC_OR_TO_AND", pattern: /(\s)\|\|(\s)/, replace: (m) => m.replace("||", "&&") },
  { name: "CONST_100_TO_99", pattern: /\b100\b/, replace: () => "99" },
];

function extractDiffTargetLines(diffText: string): Map<string, Set<number>> {
  const targets = new Map<string, Set<number>>();
  let currentFile = "";
  let lineNum = 0;

  for (const rawLine of diffText.split(/\r?\n/)) {
    if (rawLine.startsWith("+++ b/")) {
      currentFile = rawLine.slice(6).trim();
      if (!targets.has(currentFile)) targets.set(currentFile, new Set());
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(rawLine);
    if (hunk) {
      lineNum = Number(hunk[1]);
      continue;
    }
    if (!currentFile) continue;
    if (rawLine.startsWith("+") && !rawLine.startsWith("+++")) {
      targets.get(currentFile)!.add(lineNum);
      lineNum += 1;
    } else if (!rawLine.startsWith("-")) {
      lineNum += 1;
    }
  }
  return targets;
}

function collectDefaultSourceFiles(root: string): string[] {
  const srcDir = resolve(root, "src");
  const base = existsSync(srcDir) ? srcDir : root;
  const out: string[] = [];
  function walk(dir: string): void {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === "node_modules" || ent.name === ".git") continue;
      const full = join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && [".js", ".mjs", ".ts"].includes(extname(ent.name).toLowerCase())) {
        const rel = relative(root, full).replace(/\\/g, "/");
        if (!/(?:test|spec)\.[a-z]+$/i.test(rel)) out.push(rel);
      }
    }
  }
  walk(base);
  return out.sort();
}

function runTestCmd(cwd: string, testCommand: string, timeoutMs: number): { exitCode: number; timedOut: boolean } {
  const parts = testCommand.trim().split(/\s+/);
  const bin = parts[0] === "node" ? process.execPath : parts[0];
  const args = parts.slice(1);
  const res = spawnSync(bin, args, {
    cwd,
    encoding: "utf8",
    timeout: timeoutMs,
    env: { PATH: process.env.PATH ?? "", SYSTEMROOT: process.env.SYSTEMROOT ?? "" },
  });
  const timedOut = Boolean(res.error && String(res.error.message).toLowerCase().includes("etimedout"));
  return { exitCode: typeof res.status === "number" ? res.status : 1, timedOut };
}

/**
 * Diff-Scoped Mutation Testing Gate (DeMillo, Lipton & Sayward 1978; Google ICSE 2018).
 *
 * Automatically injects real operator mutants into changed (or source) lines inside an
 * ephemeral zero-secret workspace copy and runs the test suite against each mutant.
 * High kill score = strong test suite; surviving mutants expose exact test blind spots!
 */
export function runDiffMutationTest(params: {
  repoPath: string;
  diffText?: string;
  targetFiles?: string[];
  testCommand?: string;
  maxMutants?: number;
  perMutantTimeoutMs?: number;
}): MutationTestReport {
  const t0 = Date.now();
  const sourceRoot = resolve(params.repoPath);
  const testCmd = params.testCommand ?? "node --test";
  const maxMutants = Math.max(1, Math.min(25, params.maxMutants ?? 8));
  const perTimeout = params.perMutantTimeoutMs ?? 5000;

  const sandboxDir = mkdtempSync(join(tmpdir(), "aegis-mutate-"));
  try {
    cpSync(sourceRoot, sandboxDir, {
      recursive: true,
      filter: (src) => !src.includes("node_modules") && !src.includes(".aegis-runs"),
    });

    // 1. Verify clean baseline passes before mutating
    const baseline = runTestCmd(sandboxDir, testCmd, perTimeout * 2);
    if (baseline.exitCode !== 0) {
      return {
        algorithm: "Diff-Scoped Mutation Testing Gate (DeMillo-Lipton-Sayward 1978 / Google ICSE 2018)",
        repoPath: sourceRoot,
        baselinePassed: false,
        totalMutants: 0,
        killedCount: 0,
        survivedCount: 0,
        timeoutCount: 0,
        mutationScorePct: 0,
        grade: "BASELINE_FAILED",
        mutants: [],
        durationMs: Math.max(1, Date.now() - t0),
      };
    }

    // 2. Select candidate lines (diff-scoped if diffText provided, else repo source files)
    const diffLineMap = params.diffText ? extractDiffTargetLines(params.diffText) : new Map<string, Set<number>>();
    const candidateFiles =
      params.targetFiles && params.targetFiles.length > 0
        ? params.targetFiles
        : diffLineMap.size > 0
          ? Array.from(diffLineMap.keys()).filter((f) => !/(?:test|spec)\.[a-z]+$/i.test(f))
          : collectDefaultSourceFiles(sandboxDir);

    interface PlannedMutant {
      file: string;
      lineIdx: number;
      operator: string;
      originalLine: string;
      mutatedLine: string;
    }

    const planned: PlannedMutant[] = [];
    for (const rel of candidateFiles) {
      const fullPath = resolve(sandboxDir, rel);
      if (!existsSync(fullPath)) continue;
      const lines = readFileSync(fullPath, "utf8").split(/\r?\n/);
      const allowedLines = diffLineMap.get(rel);

      for (let i = 0; i < lines.length && planned.length < maxMutants; i += 1) {
        const lineNo = i + 1;
        if (allowedLines && allowedLines.size > 0 && !allowedLines.has(lineNo)) continue;
        const line = lines[i];
        const trimmed = line.trim();
        if (
          !trimmed ||
          trimmed.startsWith("//") ||
          trimmed.startsWith("/*") ||
          trimmed.startsWith("*") ||
          trimmed.startsWith("import ") ||
          trimmed.startsWith("console.")
        ) {
          continue;
        }

        for (const op of MUTATION_OPERATORS) {
          if (op.pattern.test(line)) {
            const mutatedLine = line.replace(op.pattern, (m) => op.replace(m));
            if (mutatedLine !== line) {
              planned.push({
                file: rel,
                lineIdx: i,
                operator: op.name,
                originalLine: line,
                mutatedLine,
              });
              break; // 1 crisp mutant per line to maximize line coverage
            }
          }
        }
      }
    }

    // 3. Execute every mutant in isolation and restore immediately
    const mutants: MutantOutcome[] = [];
    let killedCount = 0;
    let survivedCount = 0;
    let timeoutCount = 0;

    for (let idx = 0; idx < planned.length; idx += 1) {
      const m = planned[idx];
      const fullPath = resolve(sandboxDir, m.file);
      const originalFile = readFileSync(fullPath, "utf8");
      const lines = originalFile.split(/\r?\n/);
      lines[m.lineIdx] = m.mutatedLine;

      const mt0 = Date.now();
      writeFileSync(fullPath, lines.join("\n"), "utf8");
      const run = runTestCmd(sandboxDir, testCmd, perTimeout);
      writeFileSync(fullPath, originalFile, "utf8");

      const status: MutantOutcome["status"] = run.timedOut
        ? "timeout"
        : run.exitCode !== 0
          ? "killed"
          : "survived";
      if (status === "killed") killedCount += 1;
      else if (status === "timeout") timeoutCount += 1;
      else survivedCount += 1;

      mutants.push({
        id: `M${idx + 1}`,
        file: m.file,
        line: m.lineIdx + 1,
        operator: m.operator,
        original: m.originalLine.trim(),
        mutated: m.mutatedLine.trim(),
        status,
        durationMs: Math.max(1, Date.now() - mt0),
      });
    }

    const totalMutants = mutants.length;
    const effectiveKilled = killedCount + timeoutCount;
    const mutationScorePct =
      totalMutants > 0 ? Number(((effectiveKilled / totalMutants) * 100).toFixed(1)) : 100;
    const grade: MutationTestReport["grade"] =
      mutationScorePct >= 80 ? "STRONG" : mutationScorePct >= 50 ? "MODERATE" : "WEAK";

    return {
      algorithm: "Diff-Scoped Mutation Testing Gate (DeMillo-Lipton-Sayward 1978 / Google ICSE 2018)",
      repoPath: sourceRoot,
      baselinePassed: true,
      totalMutants,
      killedCount,
      survivedCount,
      timeoutCount,
      mutationScorePct,
      grade,
      mutants,
      durationMs: Math.max(1, Date.now() - t0),
    };
  } finally {
    rmSync(sandboxDir, { recursive: true, force: true });
  }
}
