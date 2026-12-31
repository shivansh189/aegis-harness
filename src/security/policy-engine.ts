import type { PolicyEvaluationResult } from "../types.ts";

export interface DeclarativePolicyRules {
  maxDiffLines: number;
  protectedPathPrefixes: string[];
  forbiddenAddedPatterns: Array<{ id: string; regex: RegExp; message: string }>;
  requireTestChangesForSrcEdits: boolean;
}

export const DEFAULT_POLICY_RULES: DeclarativePolicyRules = {
  maxDiffLines: 350,
  protectedPathPrefixes: [
    ".github/workflows/",
    "infra/",
    "migrations/",
    "config/prod",
    "src/auth",
  ],
  forbiddenAddedPatterns: [
    {
      id: "POL-SECRET-LITERAL",
      regex: /(sk_live_[a-zA-Z0-9]{10,}|ghp_[a-zA-Z0-9]{15,}|AKIA[0-9A-Z]{16})/,
      message: "Hardcoded production secret literal detected in added diff lines",
    },
    {
      id: "POL-ENV-LEAK",
      regex: /console\.log\s*\(.*process\.env/i,
      message: "Logging process.env to stdout is forbidden by SOC2 policy",
    },
    {
      id: "POL-DYNAMIC-EVAL",
      regex: /\beval\s*\(/,
      message: "Dynamic eval() is forbidden in production code",
    },
  ],
  requireTestChangesForSrcEdits: true,
};

/**
 * Policy-as-Code Declarative Diff Evaluator.
 *
 * Evaluates every unified Git diff against enterprise compliance rules BEFORE shipping:
 * - Blocks hardcoded secrets, eval(), env logging, or oversized diffs.
 * - Escalates changes touching protected paths (auth, CI/CD, migrations, prod config)
 *   to mandatory Human Maker-Checker approval.
 */
export function evaluateDiffPolicy(
  unifiedDiff: string,
  customRules?: Partial<DeclarativePolicyRules>,
): PolicyEvaluationResult {
  const rules: DeclarativePolicyRules = {
    ...DEFAULT_POLICY_RULES,
    ...(customRules ?? {}),
  };

  const violations: PolicyEvaluationResult["violations"] = [];
  const touchedSet = new Set<string>();
  const addedCodeLines: string[] = [];

  const normalizedDiff = unifiedDiff.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  for (const line of normalizedDiff.split("\n")) {
    const fileMatch = /^\+\+\+\s+b\/(.+)$/.exec(line);
    if (fileMatch) {
      touchedSet.add(fileMatch[1].trim());
      continue;
    }
    if (line.startsWith("+") && !line.startsWith("+++")) {
      addedCodeLines.push(line.slice(1));
    }
  }

  const touchedFiles = Array.from(touchedSet);
  const addedLines = addedCodeLines.length;

  // 1. Max diff blast radius check
  if (addedLines > rules.maxDiffLines) {
    violations.push({
      ruleId: "POL-MAX-DIFF",
      severity: "block",
      message: `Diff adds ${addedLines} lines, exceeding maxDiffLines cap (${rules.maxDiffLines}).`,
    });
  }

  // 2. Protected path escalation (auto-requires human Maker-Checker approval)
  for (const file of touchedFiles) {
    const matchedPrefix = rules.protectedPathPrefixes.find((p) =>
      file.toLowerCase().startsWith(p.toLowerCase()),
    );
    if (matchedPrefix) {
      violations.push({
        ruleId: "POL-PROTECTED-PATH",
        severity: "escalate",
        message: `Modified protected path "${file}" (matched "${matchedPrefix}") -> escalated for Maker-Checker review.`,
      });
    }
  }

  // 3. Forbidden patterns in added lines
  const addedBlock = addedCodeLines.join("\n");
  for (const pat of rules.forbiddenAddedPatterns) {
    if (pat.regex.test(addedBlock)) {
      violations.push({
        ruleId: pat.id,
        severity: "block",
        message: pat.message,
      });
    }
  }

  // 4. Require test coverage when modifying src/
  const touchedSrc = touchedFiles.some((f) => f.startsWith("src/"));
  const touchedTest = touchedFiles.some((f) => f.includes("test"));
  if (rules.requireTestChangesForSrcEdits && touchedSrc && !touchedTest) {
    violations.push({
      ruleId: "POL-MISSING-TESTS",
      severity: "warn",
      message: "Source files under src/ were modified without accompanying test changes.",
    });
  }

  const hasBlock = violations.some((v) => v.severity === "block");
  const hasEscalate = violations.some((v) => v.severity === "escalate");

  return {
    allowed: !hasBlock,
    requiresHumanApproval: hasEscalate,
    violations,
    touchedFiles,
    addedLines,
  };
}
