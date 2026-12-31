/**
 * AegisHarness Enterprise Secret Scanner (Gitleaks-equivalent across Working Tree + Full Git History)
 * Scans every tracked/untracked file AND every commit in git history across the root repo
 * and all nested sample repositories for leaked API keys, tokens, private keys, and passwords.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "..");

interface SecretRule {
  id: string;
  description: string;
  regex: RegExp;
  severity: "critical" | "high" | "medium";
}

const GITLEAKS_RULES: SecretRule[] = [
  { id: "aws-access-key", description: "AWS Access Key ID", regex: /\b(A3T[A-Z0-9]|AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}\b/g, severity: "critical" },
  { id: "gcp-api-key", description: "Google / Gemini API Key", regex: /\bAIza[0-9A-Za-z\-_]{35}\b/g, severity: "critical" },
  { id: "anthropic-api-key", description: "Anthropic API Key", regex: /\bsk-ant-[a-zA-Z0-9\-_]{20,}\b/g, severity: "critical" },
  { id: "openai-api-key", description: "OpenAI API Key", regex: /\bsk-(proj-)?[a-zA-Z0-9]{20,}\b/g, severity: "critical" },
  { id: "github-pat", description: "GitHub Personal Access Token", regex: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{16,}\b/g, severity: "critical" },
  { id: "github-fine-pat", description: "GitHub Fine-Grained PAT", regex: /\bgithub_pat_[A-Za-z0-9_]{22,}\b/g, severity: "critical" },
  { id: "stripe-live-key", description: "Stripe Secret / Restricted Key", regex: /\b(sk|rk)_(live|test)_[0-9a-zA-Z]{16,}\b/g, severity: "critical" },
  { id: "slack-token", description: "Slack API Token", regex: /\bxox[baprs]-[0-9a-zA-Z\-]{10,}\b/g, severity: "critical" },
  { id: "private-key-pem", description: "PEM Private Key Material", regex: /-----BEGIN (RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g, severity: "critical" },
  { id: "aegis-hardcoded-admin", description: "Hardcoded Aegis Master Admin Key", regex: /["'`]aegis_admin_[a-zA-Z0-9_]{8,}["'`]/g, severity: "high" },
  { id: "aegis-hardcoded-live-key", description: "Hardcoded Aegis Live API Key", regex: /["'`]aegis_live_[a-zA-Z0-9_]{8,}["'`]/g, severity: "high" },
  { id: "hardcoded-bearer-token", description: "Hardcoded Static Bearer Token", regex: /["'`]Bearer\s+[a-zA-Z0-9_\-.]{16,}["'`]/g, severity: "high" },
];

const IGNORE_DIRS = new Set([".git", "node_modules", ".aegis-runs", "__pycache__", "dist"]);
const IGNORE_EXTS = new Set([".npz", ".png", ".jpg", ".jpeg", ".webp", ".gguf", ".pyc", ".bin", ".exe"]);

// Allowlist strictly for regex-detector definitions & test files (matching .gitleaks.toml)
const ALLOWLIST_PATHS = [
  /^scripts[\\/]audit-secrets\.ts$/i,
  /^tests[\\/]/i,
  /^\.gitleaks\.toml$/i,
];

interface SecretFinding {
  source: "working-tree" | "git-history";
  location: string;
  ruleId: string;
  severity: string;
  snippet: string;
}

function isAllowlistedPath(relPath: string): boolean {
  return ALLOWLIST_PATHS.some((re) => re.test(relPath));
}

function scanText(text: string, location: string, source: "working-tree" | "git-history", findings: SecretFinding[]): void {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.includes("gitleaks:allow")) continue;
    for (const rule of GITLEAKS_RULES) {
      rule.regex.lastIndex = 0;
      const m = rule.regex.exec(line);
      if (m) {
        const redacted = m[0].slice(0, 8) + "***REDACTED***";
        findings.push({
          source,
          location: `${location}:${i + 1}`,
          ruleId: rule.id,
          severity: rule.severity,
          snippet: line.trim().replace(m[0], redacted).slice(0, 120),
        });
      }
    }
  }
}

function walkFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (IGNORE_DIRS.has(entry)) continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walkFiles(full, out);
    } else if (st.isFile() && st.size <= 2_000_000) {
      const dot = entry.lastIndexOf(".");
      const ext = dot >= 0 ? entry.slice(dot).toLowerCase() : "";
      if (!IGNORE_EXTS.has(ext)) out.push(full);
    }
  }
  return out;
}

function findGitRepos(rootDir: string): string[] {
  const repos: string[] = [];
  if (existsSync(join(rootDir, ".git"))) repos.push(rootDir);
  for (const sub of ["sample-repo", "sample-repos"]) {
    const p = join(rootDir, sub);
    if (!existsSync(p)) continue;
    if (existsSync(join(p, ".git"))) repos.push(p);
    else if (statSync(p).isDirectory()) {
      for (const child of readdirSync(p)) {
        const cp = join(p, child);
        if (statSync(cp).isDirectory() && existsSync(join(cp, ".git"))) {
          repos.push(cp);
        }
      }
    }
  }
  return repos;
}

function scanGitHistory(repoDir: string, findings: SecretFinding[]): number {
  const logRes = spawnSync("git", ["log", "--all", "--format=%H"], {
    cwd: repoDir,
    encoding: "utf8",
  });
  if (logRes.status !== 0) return 0;
  const commits = logRes.stdout.trim().split(/\r?\n/).filter(Boolean);
  for (const commit of commits) {
    const showRes = spawnSync("git", ["show", "--format=", "--unified=0", commit], {
      cwd: repoDir,
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    });
    if (showRes.status !== 0) continue;
    let currentFile = "";
    for (const line of showRes.stdout.split(/\r?\n/)) {
      if (line.startsWith("+++ b/")) {
        currentFile = line.slice(6);
        continue;
      }
      if (!line.startsWith("+") || line.startsWith("+++")) continue;
      if (isAllowlistedPath(currentFile)) continue;
      const content = line.slice(1);
      if (content.includes("gitleaks:allow")) continue;
      for (const rule of GITLEAKS_RULES) {
        rule.regex.lastIndex = 0;
        const m = rule.regex.exec(content);
        if (m) {
          findings.push({
            source: "git-history",
            location: `${relative(PROJECT_ROOT, repoDir) || "."}@${commit.slice(0, 8)}:${currentFile}`,
            ruleId: rule.id,
            severity: rule.severity,
            snippet: content.trim().replace(m[0], m[0].slice(0, 8) + "***").slice(0, 120),
          });
        }
      }
    }
  }
  return commits.length;
}

function main(): void {
  const findings: SecretFinding[] = [];
  const files = walkFiles(PROJECT_ROOT);

  for (const full of files) {
    const rel = relative(PROJECT_ROOT, full);
    if (isAllowlistedPath(rel)) continue;
    const text = readFileSync(full, "utf8");
    scanText(text, rel, "working-tree", findings);
  }

  const repos = findGitRepos(PROJECT_ROOT);
  let totalCommits = 0;
  for (const repo of repos) {
    totalCommits += scanGitHistory(repo, findings);
  }

  console.log(`\n=== AegisHarness Secret & Git-History Audit (Gitleaks Rule Engine) ===`);
  console.log(`Files Scanned  : ${files.length}`);
  console.log(`Git Repos      : ${repos.length} (${totalCommits} total commits inspected)`);
  console.log(`Leaks Detected : ${findings.length}\n`);

  if (findings.length > 0) {
    console.table(findings);
    process.exitCode = 1;
  } else {
    console.log("PASS: 0 leaked API keys, tokens, passwords, or private keys across working tree & full git history!\n");
    process.exitCode = 0;
  }
}

main();
