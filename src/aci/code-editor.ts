import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { extname, isAbsolute, join, relative, resolve } from "node:path";

export interface ViewFileResult {
  ok: boolean;
  path: string;
  startLine: number;
  endLine: number;
  totalLines: number;
  content: string;
  error?: string;
}

export interface SearchCodeHit {
  path: string;
  line: number;
  snippet: string;
}

export interface SearchCodeResult {
  ok: boolean;
  query: string;
  hits: SearchCodeHit[];
  truncated: boolean;
}

export interface EditFileResult {
  ok: boolean;
  path: string;
  replacements: number;
  syntaxChecked: boolean;
  rolledBack: boolean;
  message: string;
}

const FORBIDDEN_SECRET_FILES = [/\.env($|\.)/i, /vault-master\.key/i, /\.pem$/i, /\.key$/i, /id_rsa/i];

/**
 * Safely resolves a relative path inside workspaceRoot, defeating `../`, null bytes,
 * absolute path escapes, and sibling-prefix bypasses.
 */
export function resolveSafeWorkspacePath(workspaceRoot: string, userPath: string): string {
  if (typeof userPath !== "string" || userPath.trim().length === 0) {
    throw new RangeError("File path must be a non-empty string");
  }
  if (userPath.includes("\0")) {
    throw new RangeError("Null byte detected in file path");
  }
  if (isAbsolute(userPath) || /^[a-zA-Z]:/.test(userPath)) {
    throw new RangeError(`Absolute path outside sandbox is forbidden: ${userPath}`);
  }
  const base = resolve(workspaceRoot);
  const full = resolve(base, userPath);
  const rel = relative(base, full);
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new RangeError(`Path escapes sandbox workspace: ${userPath}`);
  }
  if (FORBIDDEN_SECRET_FILES.some((re) => re.test(rel))) {
    throw new RangeError(`Access to protected credential file is forbidden: ${rel}`);
  }
  return full;
}

/**
 * SWE-agent / Claude-Code-grade Agent-Computer Interface (ACI) for Safe Code Inspection & Editing.
 *
 * Key research-backed protections (SWE-agent NeurIPS 2024 + Aider):
 * 1. Windowed line-numbered `viewFile` prevents context overflow from huge files.
 * 2. Bounded `searchCode` locates exact line numbers without shell escaping hazards.
 * 3. Surgical `editFile` with automatic post-edit syntax verification (`node --check`,
 *    `python -m py_compile`, `JSON.parse`) and ATOMIC ROLLBACK on syntax errors!
 */
export class SafeCodeACI {
  private readonly workspaceRoot: string;

  constructor(workspaceRoot: string) {
    this.workspaceRoot = resolve(workspaceRoot);
  }

  viewFile(params: { path: string; startLine?: number; endLine?: number }): ViewFileResult {
    try {
      const full = resolveSafeWorkspacePath(this.workspaceRoot, params.path);
      if (!existsSync(full)) {
        return { ok: false, path: params.path, startLine: 0, endLine: 0, totalLines: 0, content: "", error: `File not found: ${params.path}` };
      }
      const lines = readFileSync(full, "utf8").split(/\r?\n/);
      const totalLines = lines.length;
      const start = Math.max(1, params.startLine ?? 1);
      const end = Math.min(totalLines, params.endLine ?? Math.min(totalLines, start + 199));
      const numbered = lines
        .slice(start - 1, end)
        .map((text, idx) => `${String(start + idx).padStart(4, " ")} | ${text}`)
        .join("\n");
      return {
        ok: true,
        path: relative(this.workspaceRoot, full).replace(/\\/g, "/"),
        startLine: start,
        endLine: end,
        totalLines,
        content: numbered,
      };
    } catch (err) {
      return { ok: false, path: params.path, startLine: 0, endLine: 0, totalLines: 0, content: "", error: String(err) };
    }
  }

  searchCode(params: { query: string; maxHits?: number }): SearchCodeResult {
    const q = String(params.query ?? "").trim();
    const maxHits = Math.max(1, Math.min(50, params.maxHits ?? 25));
    if (!q) return { ok: false, query: "", hits: [], truncated: false };

    const qLower = q.toLowerCase();
    const hits: SearchCodeHit[] = [];
    let truncated = false;

    const walk = (dir: string): void => {
      if (truncated || !existsSync(dir)) return;
      for (const entry of readdirSync(dir)) {
        if (truncated) break;
        if (entry === ".git" || entry === "node_modules" || entry === ".aegis-runs") continue;
        const full = join(dir, entry);
        let st;
        try {
          st = statSync(full);
        } catch {
          continue;
        }
        if (st.isDirectory()) {
          walk(full);
        } else if (st.isFile() && st.size <= 512_000) {
          const rel = relative(this.workspaceRoot, full).replace(/\\/g, "/");
          if (FORBIDDEN_SECRET_FILES.some((re) => re.test(rel))) continue;
          const lines = readFileSync(full, "utf8").split(/\r?\n/);
          for (let i = 0; i < lines.length; i += 1) {
            if (lines[i].toLowerCase().includes(qLower)) {
              hits.push({ path: rel, line: i + 1, snippet: lines[i].trim().slice(0, 140) });
              if (hits.length >= maxHits) {
                truncated = true;
                break;
              }
            }
          }
        }
      }
    };

    walk(this.workspaceRoot);
    return { ok: true, query: q, hits, truncated };
  }

  editFile(params: { path: string; target: string; replacement: string }): EditFileResult {
    let full: string;
    try {
      full = resolveSafeWorkspacePath(this.workspaceRoot, params.path);
    } catch (err) {
      return { ok: false, path: params.path, replacements: 0, syntaxChecked: false, rolledBack: false, message: String(err) };
    }
    if (!existsSync(full)) {
      return { ok: false, path: params.path, replacements: 0, syntaxChecked: false, rolledBack: false, message: `File not found: ${params.path}` };
    }

    const original = readFileSync(full, "utf8");
    const normOrig = original.replace(/\r\n/g, "\n");
    const normTarget = params.target.replace(/\r\n/g, "\n");
    const normReplacement = params.replacement.replace(/\r\n/g, "\n");

    if (!normTarget || !normOrig.includes(normTarget)) {
      return {
        ok: false,
        path: params.path,
        replacements: 0,
        syntaxChecked: false,
        rolledBack: false,
        message: "Target block not found verbatim in file. Call view_file first to inspect exact lines.",
      };
    }

    const occurrences = normOrig.split(normTarget).length - 1;
    if (occurrences > 1) {
      return {
        ok: false,
        path: params.path,
        replacements: 0,
        syntaxChecked: false,
        rolledBack: false,
        message: `Target block matched ${occurrences} locations. Include more surrounding lines so the edit is unique.`,
      };
    }

    const updated = normOrig.replace(normTarget, normReplacement);
    writeFileSync(full, updated, "utf8");

    // Automatic Post-Edit Syntax Linter Gate + Atomic Rollback (SWE-agent NeurIPS 2024!)
    const syntaxCheck = verifyFileSyntax(full, updated);
    if (!syntaxCheck.valid) {
      writeFileSync(full, original, "utf8");
      return {
        ok: false,
        path: params.path,
        replacements: 0,
        syntaxChecked: true,
        rolledBack: true,
        message: `Syntax error detected after edit — atomically rolled back! Fix and retry:\n${syntaxCheck.error}`,
      };
    }

    return {
      ok: true,
      path: relative(this.workspaceRoot, full).replace(/\\/g, "/"),
      replacements: 1,
      syntaxChecked: syntaxCheck.checked,
      rolledBack: false,
      message: syntaxCheck.checked
        ? "Edit applied cleanly and passed post-edit syntax verification."
        : "Edit applied cleanly.",
    };
  }
}

function verifyFileSyntax(fullPath: string, content: string): { checked: boolean; valid: boolean; error?: string } {
  const ext = extname(fullPath).toLowerCase();
  if (ext === ".json") {
    try {
      JSON.parse(content);
      return { checked: true, valid: true };
    } catch (err) {
      return { checked: true, valid: false, error: String(err) };
    }
  }
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs" || ext === ".ts") {
    const res = spawnSync(process.execPath, ["--check", fullPath], { encoding: "utf8", timeout: 5000 });
    if (res.status === 0) return { checked: true, valid: true };
    return { checked: true, valid: false, error: (res.stderr || res.stdout || "Syntax check failed").slice(0, 400) };
  }
  if (ext === ".py") {
    const res = spawnSync("python", ["-m", "py_compile", fullPath], { encoding: "utf8", timeout: 5000 });
    if (res.status === 0) return { checked: true, valid: true };
    if (res.error) return { checked: false, valid: true };
    return { checked: true, valid: false, error: (res.stderr || res.stdout || "Python syntax error").slice(0, 400) };
  }
  return { checked: false, valid: true };
}
