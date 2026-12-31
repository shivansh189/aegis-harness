import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve } from "node:path";

export interface SuspiciousLocation {
  file: string;
  symbol?: string;
  ochiai: number;
  tarantula: number;
  ef: number;
  nf: number;
  ep: number;
  np: number;
  inDegree: number;
  outDegree: number;
  inCycle: boolean;
  reasons: string[];
}

export interface FaultLocalizationReport {
  algorithm: "Ochiai + Tarantula SBFL + Tarjan SCC (1972/2005/2007)";
  repoPath: string;
  totalFilesAnalyzed: number;
  totalEdges: number;
  failingTests: number;
  passingTests: number;
  cycles: string[][];
  topSuspects: SuspiciousLocation[];
  renderedContext: string;
  durationMs: number;
}

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".aegis-runs",
  "dist",
  "build",
  "coverage",
  "__pycache__",
  ".venv",
]);

const CODE_EXTS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py"]);

function walkCodeFiles(root: string, dir: string, out: string[]): void {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    if (SKIP_DIRS.has(ent.name)) continue;
    const full = join(dir, ent.name);
    if (ent.isDirectory()) {
      walkCodeFiles(root, full, out);
    } else if (ent.isFile() && CODE_EXTS.has(extname(ent.name).toLowerCase())) {
      try {
        if (statSync(full).size <= 250_000) {
          out.push(relative(root, full).replace(/\\/g, "/"));
        }
      } catch {
        // ignore unreadable
      }
    }
  }
}

function resolveImportEdge(root: string, fromRel: string, spec: string, fileSet: Set<string>): string | null {
  if (!spec.startsWith(".")) return null;
  const baseDir = dirname(resolve(root, fromRel));
  const rawTarget = resolve(baseDir, spec);
  const candidates = [
    rawTarget,
    `${rawTarget}.ts`,
    `${rawTarget}.js`,
    `${rawTarget}.mjs`,
    `${rawTarget}.py`,
    join(rawTarget, "index.ts"),
    join(rawTarget, "index.js"),
  ];
  for (const c of candidates) {
    const rel = relative(root, c).replace(/\\/g, "/");
    if (fileSet.has(rel)) return rel;
  }
  return null;
}

function extractImports(content: string): string[] {
  const specs: string[] = [];
  const patterns = [
    /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
    /^\s*from\s+(\.[a-zA-Z0-9_.]*)\s+import\b/gm,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) {
      if (m[1]) specs.push(m[1]);
    }
  }
  return specs;
}

function extractSymbols(content: string): string[] {
  const syms: string[] = [];
  const patterns = [
    /\b(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g,
    /\b(?:export\s+)?class\s+([A-Za-z_][A-Za-z0-9_]*)\b/g,
    /\bdef\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) {
      if (m[1] && !syms.includes(m[1])) syms.push(m[1]);
    }
  }
  return syms;
}

/**
 * Tarjan's Strongly Connected Components Algorithm (Robert Tarjan, SIAM J. Comput. 1972).
 * Runs in O(|V| + |E|) time and detects all cyclic dependency clusters in the module graph.
 */
export function findTarjanSCC(adjacency: Map<string, string[]>): {
  components: string[][];
  cycles: string[][];
} {
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];

  function strongConnect(v: string): void {
    indices.set(v, index);
    lowlink.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);

    for (const w of adjacency.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const comp: string[] = [];
      while (true) {
        const w = stack.pop()!;
        onStack.delete(w);
        comp.push(w);
        if (w === v) break;
      }
      components.push(comp.sort());
    }
  }

  for (const node of Array.from(adjacency.keys()).sort()) {
    if (!indices.has(node)) strongConnect(node);
  }

  const cycles = components.filter((c) => {
    if (c.length > 1) return true;
    const only = c[0];
    return (adjacency.get(only) ?? []).includes(only);
  });

  return { components, cycles };
}

/**
 * Ochiai Suspiciousness Coefficient (Abreu et al., TAIC PART 2007).
 * Proven top-performing SBFL metric across Defects4J & SWE-bench fault localization.
 */
export function computeOchiai(ef: number, nf: number, ep: number): number {
  const denom = Math.sqrt((ef + nf) * (ef + ep));
  if (!Number.isFinite(denom) || denom <= 0) return 0;
  return Number((ef / denom).toFixed(4));
}

/**
 * Tarantula Suspiciousness Metric (Jones & Harrold, ASE 2005).
 */
export function computeTarantula(ef: number, nf: number, ep: number, np: number): number {
  const totalFailed = ef + nf;
  const totalPassed = ep + np;
  if (totalFailed <= 0) return 0;
  const failRatio = ef / totalFailed;
  const passRatio = totalPassed > 0 ? ep / totalPassed : 0;
  const denom = failRatio + passRatio;
  if (denom <= 0) return 0;
  return Number((failRatio / denom).toFixed(4));
}

function reachableClosure(start: string, adjacency: Map<string, string[]>): Set<string> {
  const visited = new Set<string>();
  const queue = [start];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (visited.has(cur)) continue;
    visited.add(cur);
    for (const next of adjacency.get(cur) ?? []) {
      if (!visited.has(next)) queue.push(next);
    }
  }
  return visited;
}

function isTestFile(relPath: string): boolean {
  return /(?:^|\/)(?:tests?|__tests__|spec)\/|\.(?:test|spec)\.[a-z]+$/i.test(relPath);
}

/**
 * Runs Spectrum-Based Fault Localization (Ochiai + Tarantula) combined with
 * Tarjan's SCC import-graph cycle detector on any repository.
 */
export function localizeRepositoryFaults(params: {
  repoPath: string;
  testCommand?: string;
  taskHint?: string;
  capturedTestOutput?: string;
  maxSuspects?: number;
}): FaultLocalizationReport {
  const t0 = Date.now();
  const root = resolve(params.repoPath);
  const files: string[] = [];
  if (existsSync(root)) walkCodeFiles(root, root, files);
  files.sort();
  const fileSet = new Set(files);

  const adjacency = new Map<string, string[]>();
  const inDegree = new Map<string, number>();
  const fileContents = new Map<string, string>();
  const fileSymbols = new Map<string, string[]>();
  let totalEdges = 0;

  for (const f of files) {
    adjacency.set(f, []);
    inDegree.set(f, 0);
  }

  for (const f of files) {
    let text = "";
    try {
      text = readFileSync(resolve(root, f), "utf8");
    } catch {
      continue;
    }
    fileContents.set(f, text);
    fileSymbols.set(f, extractSymbols(text));
    const targets = new Set<string>();
    for (const spec of extractImports(text)) {
      const target = resolveImportEdge(root, f, spec, fileSet);
      if (target) targets.add(target);
    }
    const list = Array.from(targets);
    adjacency.set(f, list);
    totalEdges += list.length;
    for (const t of list) {
      inDegree.set(t, (inDegree.get(t) ?? 0) + 1);
    }
  }

  // 1. Tarjan SCC circular dependency detection
  const { cycles } = findTarjanSCC(adjacency);
  const cycleNodes = new Set<string>();
  for (const c of cycles) for (const n of c) cycleNodes.add(n);

  // 2. Gather test spectrum (either captured output or fresh isolated test execution per test file)
  const testFiles = files.filter(isTestFile);
  const srcFiles = files.filter((f) => !isTestFile(f));
  let combinedOutput = params.capturedTestOutput ?? "";

  const testOutcomes: Array<{ testFile: string; passed: boolean; output: string }> = [];
  if (!params.capturedTestOutput && testFiles.length > 0 && (params.testCommand ?? "node --test").startsWith("node --test")) {
    for (const tf of testFiles.slice(0, 12)) {
      const res = spawnSync(process.execPath, ["--test", tf], {
        cwd: root,
        encoding: "utf8",
        timeout: 8000,
        env: { PATH: process.env.PATH ?? "", SYSTEMROOT: process.env.SYSTEMROOT ?? "" },
      });
      const out = `${res.stdout ?? ""}\n${res.stderr ?? ""}`;
      combinedOutput += `\n${out}`;
      testOutcomes.push({ testFile: tf, passed: res.status === 0, output: out });
    }
  } else if (testFiles.length > 0) {
    const failedHint = /(?:✖|not ok|FAIL|AssertionError|Error:)/i.test(combinedOutput);
    for (const tf of testFiles) {
      const mentionedFail =
        failedHint && (combinedOutput.includes(tf) || combinedOutput.includes(tf.split("/").pop() ?? tf));
      testOutcomes.push({
        testFile: tf,
        passed: !mentionedFail && !failedHint,
        output: combinedOutput,
      });
    }
  }

  // Parse individual test cases from node:test output if only 1 test file exists, to give finer spectrum counts
  const passLineCount = (combinedOutput.match(/^\s*(?:✔|ok \d+)/gm) ?? []).length;
  const failLineCount = (combinedOutput.match(/^\s*(?:✖|not ok \d+)/gm) ?? []).length;
  const failingTests = Math.max(
    testOutcomes.filter((t) => !t.passed).length,
    failLineCount,
  );
  const passingTests = Math.max(
    testOutcomes.filter((t) => t.passed).length,
    passLineCount,
  );

  // 3. Score every source file via Ochiai + Tarantula + Stack-Trace & Task Affinity
  const taskTokens = new Set(
    (params.taskHint ?? "")
      .toLowerCase()
      .split(/[^a-z0-9_]+/)
      .filter((w) => w.length >= 3),
  );

  const suspects: SuspiciousLocation[] = [];
  for (const sf of srcFiles) {
    let ef = 0;
    let nf = 0;
    let ep = 0;
    let np = 0;
    const reasons: string[] = [];

    for (const t of testOutcomes) {
      const closure = reachableClosure(t.testFile, adjacency);
      const covered = closure.has(sf);
      if (!t.passed) {
        if (covered) ef += 1;
        else nf += 1;
      } else {
        if (covered) ep += 1;
        else np += 1;
      }
    }

    // Fine-grained stack-trace / assertion boost from live failure output
    const baseName = sf.split("/").pop() ?? sf;
    const inStackTrace =
      (failingTests > 0 || /(?:Error|AssertionError|not ok|✖)/.test(combinedOutput)) &&
      (combinedOutput.includes(sf) || combinedOutput.includes(baseName));
    if (inStackTrace) {
      ef = Math.max(ef, Math.max(1, failLineCount));
      reasons.push("Appears in failing test stack trace");
    }
    if (ef > 0) {
      reasons.push(`Transitively executed by ${ef} failing test suite(s)`);
    }

    const syms = fileSymbols.get(sf) ?? [];
    let bestSymbol = syms[0];
    let symBoost = 0;
    for (const sym of syms) {
      if (combinedOutput.includes(sym) || taskTokens.has(sym.toLowerCase())) {
        bestSymbol = sym;
        symBoost = 0.08;
        reasons.push(`Symbol \`${sym}\` referenced in failure/task`);
        break;
      }
    }

    const rawOchiai = computeOchiai(ef, nf, ep);
    const rawTarantula = computeTarantula(ef, nf, ep, np);
    const taskMatch =
      Array.from(taskTokens).some((tok) => sf.toLowerCase().includes(tok)) ? 0.06 : 0;
    const inCycle = cycleNodes.has(sf);
    if (inCycle) reasons.push("Part of Tarjan SCC dependency cycle");

    const ochiai = Number(Math.min(1, rawOchiai + symBoost + taskMatch).toFixed(4));
    const tarantula = Number(Math.min(1, rawTarantula + symBoost * 0.5).toFixed(4));

    suspects.push({
      file: sf,
      symbol: bestSymbol,
      ochiai,
      tarantula,
      ef,
      nf,
      ep,
      np,
      inDegree: inDegree.get(sf) ?? 0,
      outDegree: (adjacency.get(sf) ?? []).length,
      inCycle,
      reasons: reasons.length > 0 ? reasons : ["Static import-graph candidate"],
    });
  }

  suspects.sort((a, b) => b.ochiai - a.ochiai || b.tarantula - a.tarantula || b.inDegree - a.inDegree);
  const topSuspects = suspects.slice(0, params.maxSuspects ?? 6);

  const lines = [
    `[SBFL FAULT LOCALIZATION — Ochiai + Tarantula + Tarjan SCC]`,
    `Analyzed ${files.length} files (${totalEdges} import edges) | Failing tests: ${failingTests} | Passing tests: ${passingTests} | Dependency cycles: ${cycles.length}`,
    ...topSuspects.map(
      (s, i) =>
        `#${i + 1} ${s.file}${s.symbol ? `::${s.symbol}` : ""} | Ochiai=${s.ochiai.toFixed(2)} Tarantula=${s.tarantula.toFixed(2)} (ef=${s.ef}, ep=${s.ep}, inDeg=${s.inDegree}) — ${s.reasons.join("; ")}`,
    ),
  ];
  if (cycles.length > 0) {
    lines.push(`Tarjan SCC Cycles Detected: ${cycles.map((c) => c.join(" -> ")).join(" | ")}`);
  }

  return {
    algorithm: "Ochiai + Tarantula SBFL + Tarjan SCC (1972/2005/2007)",
    repoPath: root,
    totalFilesAnalyzed: files.length,
    totalEdges,
    failingTests,
    passingTests,
    cycles,
    topSuspects,
    renderedContext: lines.join("\n"),
    durationMs: Math.max(1, Date.now() - t0),
  };
}
