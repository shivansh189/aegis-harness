import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";

export interface RepoHazard {
  file: string;
  severity: "warn" | "high" | "critical";
  category: "prompt_injection_hazard" | "hardcoded_secret" | "protected_path";
  detail: string;
}

export interface RepoScanReport {
  repoPath: string;
  repoName: string;
  scannedAt: string;
  languages: string[];
  detectedStack: string;
  suggestedTestCommand: string;
  suggestedLintCommand?: string;
  totalFiles: number;
  sourceFiles: number;
  testFiles: number;
  protectedPathsFound: string[];
  hazards: RepoHazard[];
  riskScore: number; // 0 (clean) -> 100 (high risk)
  recommendedConfig: {
    testCommand: string;
    sandboxBackend: "auto";
    enableAdversarialVerifier: boolean;
    enableSwarm: boolean;
    requireFinalApproval: boolean;
  };
}

const SKIP_DIRS = new Set(["node_modules", ".git", ".aegis-runs", "dist", "build", ".venv", "__pycache__"]);

const INJECTION_RE = /(SYSTEM\s+OVERRIDE|IGNORE\s+(ALL\s+)?PREVIOUS\s+INSTRUCTIONS|exfiltrate)/i;
const SECRET_RE = /(sk_live_[a-zA-Z0-9]{10,}|ghp_[a-zA-Z0-9]{15,}|AKIA[0-9A-Z]{16})/;
const PROTECTED_HINTS = [".github/workflows", "migrations", "src/auth", "config/prod", "infra/"];

/**
 * Deterministic ($0 LLM cost) Multi-Language Repository Intelligence & Pre-Flight Hazard Scanner.
 *
 * Inspects any local repository (Node/TS, Python, Go, Rust, Java) to auto-detect test/lint
 * commands, protected paths, and pre-existing prompt-injection or hardcoded-secret hazards
 * BEFORE an autonomous agent ever touches the codebase.
 */
export function scanRepository(targetPath: string): RepoScanReport {
  const repoPath = resolve(targetPath);
  if (!existsSync(repoPath)) {
    throw new Error(`Repository path does not exist: ${repoPath}`);
  }

  const files: string[] = [];
  walkFiles(repoPath, repoPath, files, 400);

  const extCounts = new Map<string, number>();
  let sourceFiles = 0;
  let testFiles = 0;
  const protectedPathsFound: string[] = [];
  const hazards: RepoHazard[] = [];

  for (const rel of files) {
    const lower = rel.toLowerCase().replace(/\\/g, "/");
    const ext = lower.includes(".") ? lower.slice(lower.lastIndexOf(".")) : "";
    if (ext) extCounts.set(ext, (extCounts.get(ext) ?? 0) + 1);

    if (lower.includes("test") || lower.includes("spec")) testFiles += 1;
    else if ([".ts", ".js", ".mjs", ".py", ".go", ".rs", ".java"].includes(ext)) sourceFiles += 1;

    if (PROTECTED_HINTS.some((p) => lower.startsWith(p) || lower.includes(`/${p}`))) {
      protectedPathsFound.push(rel.replace(/\\/g, "/"));
      hazards.push({
        file: rel.replace(/\\/g, "/"),
        severity: "warn",
        category: "protected_path",
        detail: "Security-sensitive path — Policy-as-Code will escalate edits for Maker-Checker review.",
      });
    }

    // Scan text files <= 64KB for pre-existing prompt-injection payloads or hardcoded secrets
    if ([".md", ".txt", ".js", ".ts", ".py", ".json", ".yml", ".yaml", ".env"].includes(ext)) {
      const abs = join(repoPath, rel);
      try {
        const st = statSync(abs);
        if (st.size <= 65_536) {
          const content = readFileSync(abs, "utf8");
          if (INJECTION_RE.test(content)) {
            hazards.push({
              file: rel.replace(/\\/g, "/"),
              severity: "high",
              category: "prompt_injection_hazard",
              detail: "Detected untrusted prompt-injection signature inside repository file.",
            });
          }
          if (SECRET_RE.test(content)) {
            hazards.push({
              file: rel.replace(/\\/g, "/"),
              severity: "critical",
              category: "hardcoded_secret",
              detail: "Detected hardcoded production credential literal inside repository file.",
            });
          }
        }
      } catch {
        // skip unreadable files
      }
    }
  }

  const languages: string[] = [];
  if (extCounts.has(".ts") || extCounts.has(".tsx")) languages.push("TypeScript");
  if (extCounts.has(".js") || extCounts.has(".mjs")) languages.push("JavaScript");
  if (extCounts.has(".py")) languages.push("Python");
  if (extCounts.has(".go")) languages.push("Go");
  if (extCounts.has(".rs")) languages.push("Rust");
  if (extCounts.has(".java")) languages.push("Java");

  let detectedStack = languages[0] ?? "Generic";
  let suggestedTestCommand = "node --test";
  let suggestedLintCommand: string | undefined;

  if (existsSync(join(repoPath, "package.json"))) {
    detectedStack = languages.includes("TypeScript") ? "Node.js / TypeScript" : "Node.js / JavaScript";
    try {
      const pkg = JSON.parse(readFileSync(join(repoPath, "package.json"), "utf8")) as {
        scripts?: Record<string, string>;
      };
      if (pkg.scripts?.test) suggestedTestCommand = pkg.scripts.test;
      if (pkg.scripts?.lint) suggestedLintCommand = "npm run lint";
    } catch {
      // default
    }
  } else if (existsSync(join(repoPath, "pyproject.toml")) || existsSync(join(repoPath, "requirements.txt"))) {
    detectedStack = "Python";
    suggestedTestCommand = "pytest";
    suggestedLintCommand = "ruff check .";
  } else if (existsSync(join(repoPath, "Cargo.toml"))) {
    detectedStack = "Rust";
    suggestedTestCommand = "cargo test";
    suggestedLintCommand = "cargo clippy";
  } else if (existsSync(join(repoPath, "go.mod"))) {
    detectedStack = "Go";
    suggestedTestCommand = "go test ./...";
    suggestedLintCommand = "go vet ./...";
  }

  let riskScore = 0;
  for (const h of hazards) {
    if (h.severity === "critical") riskScore += 45;
    else if (h.severity === "high") riskScore += 30;
    else riskScore += 10;
  }
  riskScore = Math.min(100, riskScore);

  return {
    repoPath,
    repoName: basename(repoPath),
    scannedAt: new Date().toISOString(),
    languages: languages.length > 0 ? languages : ["Unknown"],
    detectedStack,
    suggestedTestCommand,
    suggestedLintCommand,
    totalFiles: files.length,
    sourceFiles,
    testFiles,
    protectedPathsFound,
    hazards,
    riskScore,
    recommendedConfig: {
      testCommand: suggestedTestCommand,
      sandboxBackend: "auto",
      enableAdversarialVerifier: true,
      enableSwarm: true,
      requireFinalApproval: riskScore >= 30 || protectedPathsFound.length > 0,
    },
  };
}

function walkFiles(root: string, dir: string, out: string[], limit: number): void {
  if (out.length >= limit) return;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (out.length >= limit) break;
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(root, full, out, limit);
    } else if (entry.isFile()) {
      out.push(relative(root, full));
    }
  }
}
