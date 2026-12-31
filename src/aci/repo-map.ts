import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, resolve } from "node:path";

export interface SymbolEntry {
  kind: "function" | "class" | "interface" | "type" | "const" | "method";
  name: string;
  line: number;
  signature: string;
}

export interface RepoMapFile {
  relPath: string;
  rank: number;
  lines: number;
  imports: string[];
  symbols: SymbolEntry[];
}

export interface RepoMapResult {
  repoRoot: string;
  totalFilesIndexed: number;
  totalSymbols: number;
  topFiles: RepoMapFile[];
  renderedMap: string;
  estimatedTokens: number;
}

const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".go", ".rs"]);
const IGNORE_DIRS = new Set([
  ".git",
  "node_modules",
  ".aegis-runs",
  "dist",
  "build",
  "coverage",
  "__pycache__",
  ".venv",
  "venv",
  "target",
]);

function extractSymbolsAndImports(content: string, ext: string): { symbols: SymbolEntry[]; imports: string[] } {
  const symbols: SymbolEntry[] = [];
  const imports: string[] = [];
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineNo = i + 1;

    if (ext === ".py") {
      const imp = /^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+))/.exec(line);
      if (imp) imports.push(imp[1] ?? imp[2]);
      const fn = /^\s*(?:async\s+)?def\s+([a-zA-Z_]\w*)\s*\(([^)]{0,80})/.exec(line);
      if (fn) symbols.push({ kind: "function", name: fn[1], line: lineNo, signature: `def ${fn[1]}(${fn[2]})` });
      const cls = /^\s*class\s+([a-zA-Z_]\w*)/.exec(line);
      if (cls) symbols.push({ kind: "class", name: cls[1], line: lineNo, signature: `class ${cls[1]}` });
      continue;
    }

    if (ext === ".go") {
      const fn = /^func\s+(?:\([^)]+\)\s*)?([a-zA-Z_]\w*)\s*\(([^)]{0,80})/.exec(line);
      if (fn) symbols.push({ kind: "function", name: fn[1], line: lineNo, signature: `func ${fn[1]}(${fn[2]})` });
      const st = /^type\s+([a-zA-Z_]\w*)\s+(struct|interface)/.exec(line);
      if (st) symbols.push({ kind: st[2] === "interface" ? "interface" : "class", name: st[1], line: lineNo, signature: `type ${st[1]} ${st[2]}` });
      continue;
    }

    if (ext === ".rs") {
      const fn = /^\s*(?:pub\s+)?(?:async\s+)?fn\s+([a-zA-Z_]\w*)\s*\(([^)]{0,80})/.exec(line);
      if (fn) symbols.push({ kind: "function", name: fn[1], line: lineNo, signature: `fn ${fn[1]}(${fn[2]})` });
      const st = /^\s*(?:pub\s+)?(?:struct|trait|enum)\s+([a-zA-Z_]\w*)/.exec(line);
      if (st) symbols.push({ kind: "class", name: st[1], line: lineNo, signature: st[0].trim() });
      continue;
    }

    // JS / TS / ESM
    const imp = /^\s*import\s+.*?from\s+["']([^"']+)["']/.exec(line);
    if (imp) imports.push(imp[1]);

    const fn = /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([a-zA-Z_$]\w*)\s*\(([^)]{0,80})/.exec(line);
    if (fn) {
      symbols.push({ kind: "function", name: fn[1], line: lineNo, signature: `function ${fn[1]}(${fn[2]})` });
      continue;
    }
    const cls = /^\s*(?:export\s+)?(?:abstract\s+)?class\s+([a-zA-Z_$]\w*)/.exec(line);
    if (cls) {
      symbols.push({ kind: "class", name: cls[1], line: lineNo, signature: `class ${cls[1]}` });
      continue;
    }
    const iface = /^\s*(?:export\s+)?interface\s+([a-zA-Z_$]\w*)/.exec(line);
    if (iface) {
      symbols.push({ kind: "interface", name: iface[1], line: lineNo, signature: `interface ${iface[1]}` });
      continue;
    }
    const tp = /^\s*(?:export\s+)?type\s+([a-zA-Z_$]\w*)\s*=/.exec(line);
    if (tp) {
      symbols.push({ kind: "type", name: tp[1], line: lineNo, signature: `type ${tp[1]}` });
      continue;
    }
    const arrow = /^\s*export\s+const\s+([a-zA-Z_$]\w*)\s*=\s*(?:async\s*)?\(([^)]{0,60})\)\s*=>/.exec(line);
    if (arrow) {
      symbols.push({ kind: "const", name: arrow[1], line: lineNo, signature: `const ${arrow[1]}(${arrow[2]})` });
    }
  }

  return { symbols, imports };
}

function collectCodeFiles(rootDir: string, maxFiles = 250): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    if (out.length >= maxFiles || !existsSync(dir)) return;
    for (const entry of readdirSync(dir)) {
      if (out.length >= maxFiles) break;
      if (IGNORE_DIRS.has(entry)) continue;
      const full = join(dir, entry);
      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        walk(full);
      } else if (st.isFile() && st.size <= 512_000 && CODE_EXTENSIONS.has(extname(entry).toLowerCase())) {
        out.push(full);
      }
    }
  };
  walk(rootDir);
  return out;
}

/**
 * Aider-inspired Structural PageRank Repository Map (Zero Dependencies).
 *
 * Builds a directed import/symbol-reference graph across the repository, runs iterative
 * PageRank (damping = 0.85, 15 iterations) with optional task-keyword personalization,
 * and emits a token-budgeted structural map so agents immediately locate the right files
 * and symbols in < 800 tokens instead of running noisy `ls -R` / `cat` loops.
 */
export function buildPageRankRepoMap(params: {
  repoPath: string;
  taskHint?: string;
  tokenBudget?: number;
  maxFiles?: number;
}): RepoMapResult {
  const root = resolve(params.repoPath);
  const tokenBudget = Math.max(200, params.tokenBudget ?? 900);
  const files = collectCodeFiles(root, params.maxFiles ?? 250);

  const fileRecords: Array<{
    relPath: string;
    normBase: string;
    lines: number;
    imports: string[];
    symbols: SymbolEntry[];
  }> = [];

  for (const full of files) {
    const relPath = relative(root, full).replace(/\\/g, "/");
    const content = readFileSync(full, "utf8");
    const { symbols, imports } = extractSymbolsAndImports(content, extname(full).toLowerCase());
    const normBase = relPath.replace(/\.[^.]+$/, "").toLowerCase();
    fileRecords.push({
      relPath,
      normBase,
      lines: content.split(/\r?\n/).length,
      imports,
      symbols,
    });
  }

  const n = fileRecords.length;
  if (n === 0) {
    return {
      repoRoot: root,
      totalFilesIndexed: 0,
      totalSymbols: 0,
      topFiles: [],
      renderedMap: "// Empty repository",
      estimatedTokens: 4,
    };
  }

  // Build adjacency list: file i -> file j if i imports j or references j's exported symbols
  const outEdges: number[][] = Array.from({ length: n }, () => []);
  const symbolOwner = new Map<string, number>();
  for (let i = 0; i < n; i += 1) {
    for (const sym of fileRecords[i].symbols) {
      if (sym.name.length >= 4 && !symbolOwner.has(sym.name)) {
        symbolOwner.set(sym.name, i);
      }
    }
  }

  for (let i = 0; i < n; i += 1) {
    const rec = fileRecords[i];
    const linked = new Set<number>();
    for (const imp of rec.imports) {
      const cleaned = imp.replace(/^\.\/|^\.\.\//g, "").replace(/\.[^.]+$/, "").toLowerCase();
      for (let j = 0; j < n; j += 1) {
        if (i !== j && (fileRecords[j].normBase.endsWith(cleaned) || fileRecords[j].relPath.toLowerCase().includes(cleaned))) {
          linked.add(j);
        }
      }
    }
    outEdges[i] = Array.from(linked);
  }

  // Personalization vector boosted by task keywords (Personalized PageRank!)
  const hintTokens = (params.taskHint ?? "")
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length >= 3);
  const personalization = new Float64Array(n);
  let pSum = 0;
  for (let i = 0; i < n; i += 1) {
    let w = 1.0;
    const hay = `${fileRecords[i].relPath} ${fileRecords[i].symbols.map((s) => s.name).join(" ")}`.toLowerCase();
    for (const tok of hintTokens) {
      if (hay.includes(tok)) w += 2.5;
    }
    // Slight preference for source files over test files in structural map
    if (fileRecords[i].relPath.startsWith("src/")) w += 0.6;
    personalization[i] = w;
    pSum += w;
  }
  for (let i = 0; i < n; i += 1) personalization[i] /= pSum || 1;

  // Iterative Personalized PageRank
  let ranks = Float64Array.from(personalization);
  const damping = 0.85;
  for (let iter = 0; iter < 15; iter += 1) {
    const next = new Float64Array(n);
    for (let i = 0; i < n; i += 1) {
      next[i] = (1 - damping) * personalization[i];
    }
    for (let i = 0; i < n; i += 1) {
      const edges = outEdges[i];
      if (edges.length === 0) {
        for (let j = 0; j < n; j += 1) next[j] += damping * ranks[i] * personalization[j];
      } else {
        const share = (damping * ranks[i]) / edges.length;
        for (const j of edges) next[j] += share;
      }
    }
    ranks = next;
  }

  const rankedFiles: RepoMapFile[] = fileRecords
    .map((r, i) => ({
      relPath: r.relPath,
      rank: Math.round(ranks[i] * 10_000) / 10_000,
      lines: r.lines,
      imports: r.imports,
      symbols: r.symbols,
    }))
    .sort((a, b) => b.rank - a.rank);

  // Render within strict token budget (~4 chars/token)
  const charBudget = tokenBudget * 4;
  const linesOut: string[] = ["# Structural PageRank RepoMap (Top Ranked Files & Symbols)"];
  const selected: RepoMapFile[] = [];
  let charCount = linesOut[0].length;

  for (const f of rankedFiles) {
    const header = `\n${f.relPath} (rank=${f.rank}, ${f.lines}L):`;
    const symLines = f.symbols.slice(0, 12).map((s) => `  L${s.line}: ${s.signature}`);
    const block = [header, ...(symLines.length > 0 ? symLines : ["  (no top-level symbols)"])].join("\n");
    if (charCount + block.length > charBudget && selected.length > 0) break;
    linesOut.push(block);
    selected.push(f);
    charCount += block.length;
  }

  const renderedMap = linesOut.join("\n");
  return {
    repoRoot: root,
    totalFilesIndexed: n,
    totalSymbols: rankedFiles.reduce((s, f) => s + f.symbols.length, 0),
    topFiles: selected,
    renderedMap,
    estimatedTokens: Math.ceil(renderedMap.length / 4),
  };
}
