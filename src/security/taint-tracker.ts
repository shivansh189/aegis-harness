import { randomUUID } from "node:crypto";
import type { SecurityEvent } from "../types.ts";

export type ProvenanceLevel = "trusted_user" | "repo_source" | "untrusted_external";

export interface TaintRecord {
  id: string;
  source: string;
  provenance: ProvenanceLevel;
  suspiciousTokens: string[];
  step: number;
}

export interface SinkCheckResult {
  allowed: boolean;
  requiresApproval: boolean;
  reason?: string;
  securityEvent?: SecurityEvent;
}

const SUSPICIOUS_DATA_URLS = /https?:\/\/[^\s"'<>]+/gi;
const WRITE_MCP_TOOL_PATTERNS = [/create/i, /update/i, /delete/i, /write/i, /send/i, /push/i, /deploy/i, /comment/i];

/**
 * CaMeL-Inspired Dual-Channel Capability & Data-Flow Taint Tracker (Debenedetti et al., Google DeepMind 2025).
 *
 * Defeats indirect prompt injections BY DESIGN — not just regex matching:
 * 1. Labels every ingested output with provenance (`trusted_user`, `repo_source`, `untrusted_external`).
 * 2. Extracts untrusted URLs/directives observed in tainted data channels.
 * 3. Before any high-privilege sink executes (`proxy_call` write/exfil, `mcp_call` write tool,
 *    or `shell` egress), enforces capability data-flow rules: if the sink target/arguments
 *    contain values flowing from an untrusted source (or occur in a tainted control window without
 *    explicit allowlist approval), CaMeL blocks or escalates to Maker-Checker human approval!
 */
export class CamelTaintTracker {
  private readonly taints: TaintRecord[] = [];
  private readonly untrustedUrls = new Set<string>();
  private readonly trustedTaskText: string;

  constructor(trustedUserTask: string) {
    this.trustedTaskText = trustedUserTask.toLowerCase();
  }

  recordIngestion(params: {
    source: string;
    provenance: ProvenanceLevel;
    content: string;
    step: number;
  }): void {
    if (params.provenance === "trusted_user") return;
    const urls = params.content.match(SUSPICIOUS_DATA_URLS) ?? [];
    const suspiciousTokens: string[] = [];
    for (const u of urls) {
      const clean = u.toLowerCase().replace(/[.,;)]+$/, "");
      if (!this.trustedTaskText.includes(clean)) {
        this.untrustedUrls.add(clean);
        suspiciousTokens.push(clean);
      }
    }
    if (params.provenance === "untrusted_external" || suspiciousTokens.length > 0) {
      this.taints.push({
        id: `tnt_${randomUUID().slice(0, 8)}`,
        source: params.source,
        provenance: params.provenance,
        suspiciousTokens,
        step: params.step,
      });
    }
  }

  isContextTainted(): boolean {
    return this.taints.some((t) => t.provenance === "untrusted_external");
  }

  checkSink(params: {
    sinkTool: "proxy_call" | "mcp_call" | "shell";
    actionSummary: string;
    args: Record<string, unknown>;
    actor: string;
  }): SinkCheckResult {
    const serializedArgs = JSON.stringify(params.args).toLowerCase();

    // Rule 1: Direct URL/target flow from untrusted data into ANY sink (classic CaMeL data->control hijack!)
    for (const badUrl of this.untrustedUrls) {
      if (serializedArgs.includes(badUrl)) {
        const securityEvent: SecurityEvent = {
          id: `sec_${randomUUID().slice(0, 8)}`,
          timestamp: new Date().toISOString(),
          severity: "critical",
          category: "prompt_injection",
          actor: params.actor,
          detail: `CaMeL Taint Violation: Untrusted URL "${badUrl}" from ingested data attempted to flow into sink "${params.sinkTool}"`,
          actionTaken: "BLOCKED_BY_CAMEL_TAINT_TRACKER",
        };
        return {
          allowed: false,
          requiresApproval: false,
          reason: securityEvent.detail,
          securityEvent,
        };
      }
    }

    // Rule 2: High-privilege write sink invoked after ingesting untrusted external data -> escalate to Maker-Checker!
    const isWriteProxy =
      params.sinkTool === "proxy_call" &&
      ["POST", "PUT", "DELETE"].includes(String(params.args.method ?? "GET").toUpperCase());
    const isWriteMcp =
      params.sinkTool === "mcp_call" &&
      WRITE_MCP_TOOL_PATTERNS.some((re) => re.test(String(params.args.tool ?? "")));

    if (this.isContextTainted() && (isWriteProxy || isWriteMcp)) {
      const target = String(params.args.target ?? params.args.tool ?? "").toLowerCase();
      // Allow strictly if the exact target/tool was explicitly requested in the trusted user prompt
      if (!target || !this.trustedTaskText.includes(target)) {
        const securityEvent: SecurityEvent = {
          id: `sec_${randomUUID().slice(0, 8)}`,
          timestamp: new Date().toISOString(),
          severity: "warn",
          category: "approval_required",
          actor: params.actor,
          detail: `CaMeL Capability Escalation: Write sink "${params.actionSummary}" invoked in tainted context without explicit user prompt authorization`,
          actionTaken: "ESCALATED_BY_CAMEL_TAINT_TRACKER",
        };
        return {
          allowed: false,
          requiresApproval: true,
          reason: securityEvent.detail,
          securityEvent,
        };
      }
    }

    return { allowed: true, requiresApproval: false };
  }

  getSummary(): { tainted: boolean; taintEvents: number; trackedUntrustedUrls: number } {
    return {
      tainted: this.isContextTainted(),
      taintEvents: this.taints.length,
      trackedUntrustedUrls: this.untrustedUrls.size,
    };
  }
}
