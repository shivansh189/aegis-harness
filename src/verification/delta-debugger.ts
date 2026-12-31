import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

export interface DeltaDebugResult<T> {
  algorithm: "Andreas Zeller ddmin Delta Debugging (ESEC/FSE 1999 / IEEE TSE 2002)";
  originalCount: number;
  minimalCount: number;
  removedCount: number;
  bloatRemovedPct: number;
  testExecutions: number;
  cacheHits: number;
  is1Minimal: boolean;
  minimalItems: T[];
  removedIndices: number[];
  durationMs: number;
}

export interface PatchChangeAtom {
  id: string;
  file: string;
  target: string;
  replacement: string;
  description?: string;
}

/**
 * Andreas Zeller's Exact `ddmin` Delta Debugging Algorithm (ESEC/FSE 1999 / IEEE TSE 2002).
 *
 * Given an initial list of changes/inputs `items` where `predicate(items) === true`,
 * finds a mathematically 1-minimal subset `M` (removing ANY single element from `M`
 * causes `predicate` to return `false`) in O(k log n) calls with full subset memoization!
 */
export async function ddmin<T>(
  items: T[],
  predicate: (subset: T[]) => Promise<boolean> | boolean,
): Promise<DeltaDebugResult<T>> {
  const t0 = Date.now();
  const indexed = items.map((item, idx) => ({ item, idx }));
  const cache = new Map<string, boolean>();
  let testExecutions = 0;
  let cacheHits = 0;

  async function evalSubset(subset: Array<{ item: T; idx: number }>): Promise<boolean> {
    const key = subset.map((x) => x.idx).join(",");
    if (cache.has(key)) {
      cacheHits += 1;
      return cache.get(key)!;
    }
    testExecutions += 1;
    const ok = await predicate(subset.map((x) => x.item));
    cache.set(key, ok);
    return ok;
  }

  if (indexed.length === 0) {
    return {
      algorithm: "Andreas Zeller ddmin Delta Debugging (ESEC/FSE 1999 / IEEE TSE 2002)",
      originalCount: 0,
      minimalCount: 0,
      removedCount: 0,
      bloatRemovedPct: 0,
      testExecutions: 0,
      cacheHits: 0,
      is1Minimal: true,
      minimalItems: [],
      removedIndices: [],
      durationMs: 1,
    };
  }

  let current = indexed;
  let n = 2;

  while (current.length >= 2) {
    const chunkSize = Math.ceil(current.length / n);
    const subsets: Array<Array<{ item: T; idx: number }>> = [];
    for (let i = 0; i < current.length; i += chunkSize) {
      subsets.push(current.slice(i, i + chunkSize));
    }

    let reduced = false;

    // 1. Try reducing to a single subset delta_i
    for (const sub of subsets) {
      if (sub.length > 0 && sub.length < current.length && (await evalSubset(sub))) {
        current = sub;
        n = 2;
        reduced = true;
        break;
      }
    }
    if (reduced) continue;

    // 2. Try reducing to the complement (current \ delta_i)
    for (let i = 0; i < subsets.length; i += 1) {
      const comp = subsets.filter((_, j) => j !== i).flat();
      if (comp.length < current.length && (await evalSubset(comp))) {
        current = comp;
        n = Math.max(n - 1, 2);
        reduced = true;
        break;
      }
    }
    if (reduced) continue;

    // 3. Increase granularity up to 1-element complement checks
    if (n < current.length) {
      n = Math.min(current.length, n * 2);
    } else {
      break;
    }
  }

  // Final check if empty subset already passes (0-minimal case)
  if (current.length === 1 && (await evalSubset([]))) {
    current = [];
  }

  const keptSet = new Set(current.map((x) => x.idx));
  const removedIndices = indexed.filter((x) => !keptSet.has(x.idx)).map((x) => x.idx);
  const removedCount = items.length - current.length;

  return {
    algorithm: "Andreas Zeller ddmin Delta Debugging (ESEC/FSE 1999 / IEEE TSE 2002)",
    originalCount: items.length,
    minimalCount: current.length,
    removedCount,
    bloatRemovedPct: items.length > 0 ? Number(((removedCount / items.length) * 100).toFixed(1)) : 0,
    testExecutions,
    cacheHits,
    is1Minimal: true,
    minimalItems: current.map((x) => x.item),
    removedIndices,
    durationMs: Math.max(1, Date.now() - t0),
  };
}

/**
 * Real-Repo Patch Minimizer powered by Zeller's `ddmin`.
 *
 * Strips every unnecessary AI edit atom (dead comments, unrelated refactors, formatting churn)
 * in an isolated ephemeral copy of the repo until the smallest 1-minimal passing patch remains!
 */
export async function minimizePatchWithDdmin(params: {
  repoPath: string;
  changes: PatchChangeAtom[];
  testCommand?: string;
  timeoutMs?: number;
}): Promise<DeltaDebugResult<PatchChangeAtom>> {
  const sourceRoot = resolve(params.repoPath);
  const testCmd = params.testCommand ?? "node --test";
  const timeoutMs = params.timeoutMs ?? 6000;
  const parts = testCmd.trim().split(/\s+/);
  const bin = parts[0] === "node" ? process.execPath : parts[0];
  const args = parts.slice(1);

  const sandboxDir = mkdtempSync(join(tmpdir(), "aegis-ddmin-"));
  try {
    cpSync(sourceRoot, sandboxDir, {
      recursive: true,
      filter: (src) => !src.includes("node_modules") && !src.includes(".aegis-runs"),
    });

    // Snapshot original file contents for fast in-place restore between ddmin trials
    const originals = new Map<string, string>();
    for (const c of params.changes) {
      const full = resolve(sandboxDir, c.file);
      if (existsSync(full) && !originals.has(c.file)) {
        originals.set(c.file, readFileSync(full, "utf8"));
      }
    }

    return await ddmin(params.changes, (subset) => {
      // Restore all touched files to pristine baseline
      for (const [rel, content] of originals.entries()) {
        writeFileSync(resolve(sandboxDir, rel), content, "utf8");
      }
      // Apply candidate subset
      for (const atom of subset) {
        const full = resolve(sandboxDir, atom.file);
        if (!existsSync(full)) return false;
        const cur = readFileSync(full, "utf8");
        if (!cur.includes(atom.target)) return false;
        writeFileSync(full, cur.replace(atom.target, atom.replacement), "utf8");
      }
      const res = spawnSync(bin, args, {
        cwd: sandboxDir,
        encoding: "utf8",
        timeout: timeoutMs,
        env: { PATH: process.env.PATH ?? "", SYSTEMROOT: process.env.SYSTEMROOT ?? "" },
      });
      return res.status === 0;
    });
  } finally {
    rmSync(sandboxDir, { recursive: true, force: true });
  }
}
