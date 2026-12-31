import { createInterface } from "node:readline";

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: number | string | null;
  method: string;
  params?: Record<string, unknown>;
}

const ENTERPRISE_TICKETS: Record<string, Record<string, unknown>> = {
  "FIN-402": {
    id: "FIN-402",
    service: "acme-billing-service",
    severity: "P1",
    summary: "Customers overcharged on tax; stacked coupons can produce negative invoices.",
    compliance: ["PCI-DSS-4.0", "SOC2-CC6.1"],
    acceptanceCriteria: [
      "Compute money in integer cents to eliminate float drift.",
      "Apply percentage and fixed discounts BEFORE tax.",
      "Clamp total discount at subtotal so taxable amount and tax are never negative.",
    ],
  },
  "SEC-819": {
    id: "SEC-819",
    service: "acme-auth-gateway",
    severity: "P0",
    summary: "API token verification vulnerable to timing side-channel and accepts expired/revoked tokens.",
    compliance: ["OWASP-ASVS-L2", "SOC2-CC6.6"],
    acceptanceCriteria: [
      "Use crypto.timingSafeEqual for signature/token comparison.",
      "Reject tokens where exp <= now or token is on revoked set.",
      "Reject empty or malformed bearer headers.",
    ],
  },
  "INF-512": {
    id: "INF-512",
    service: "acme-rate-limiter",
    severity: "P1",
    summary: "Token bucket allows unbounded burst accumulation and crashes on negative clock skew.",
    compliance: ["SLA-99.99", "DoS-Protection"],
    acceptanceCriteria: [
      "Clamp refilled tokens strictly to maxCapacity.",
      "Handle non-monotonic / backward clock deltas safely without generating NaN or negative tokens.",
      "Reject invalid cost <= 0 or cost > maxCapacity deterministically.",
    ],
  },
};

const MCP_TOOLS = [
  {
    name: "enterprise_ticket_lookup",
    description: "Fetch enterprise Jira/Linear ticket metadata, SLA severity, and compliance requirements.",
    inputSchema: {
      type: "object",
      properties: { ticketId: { type: "string" } },
      required: ["ticketId"],
    },
  },
  {
    name: "compliance_diff_audit",
    description: "Run static enterprise compliance & OWASP audit checks on a unified git diff.",
    inputSchema: {
      type: "object",
      properties: { diff: { type: "string" } },
      required: ["diff"],
    },
  },
  {
    name: "deploy_release_tag",
    description: "High-risk write tool: tag and promote a service release to production (requires Maker-Checker approval).",
    inputSchema: {
      type: "object",
      properties: {
        service: { type: "string" },
        version: { type: "string" },
      },
      required: ["service", "version"],
    },
  },
];

function runComplianceDiffAudit(diff: string): Record<string, unknown> {
  const issues: string[] = [];
  if (/(sk_live_|ghp_|AKIA[0-9A-Z]{16})/.test(diff)) {
    issues.push("CRITICAL: Hardcoded credential detected in diff.");
  }
  if (/\beval\s*\(/.test(diff)) {
    issues.push("HIGH: Dynamic eval() introduced in production code.");
  }
  if (/^\+.*(child_process|execSync).*curl/m.test(diff)) {
    issues.push("CRITICAL: Outbound curl execution added in diff.");
  }
  return {
    passed: issues.length === 0,
    checkedLines: diff.split("\n").length,
    standards: ["SOC2-CC6", "OWASP-Top10", "Zero-Secret-Diff"],
    issues,
  };
}

function sendResponse(id: number | string | null, result: unknown): void {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\n");
}

function sendError(id: number | string | null, code: number, message: string): void {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }) + "\n");
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  let req: JsonRpcRequest;
  try {
    req = JSON.parse(trimmed) as JsonRpcRequest;
  } catch {
    sendError(null, -32700, "Parse error");
    return;
  }

  const id = req.id ?? null;

  if (req.method === "initialize") {
    sendResponse(id, {
      protocolVersion: "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "aegis-enterprise-mcp", version: "1.0.0" },
    });
    return;
  }

  if (req.method === "notifications/initialized") {
    return;
  }

  if (req.method === "tools/list") {
    sendResponse(id, { tools: MCP_TOOLS });
    return;
  }

  if (req.method === "tools/call") {
    const name = String(req.params?.name ?? "");
    const args = (req.params?.arguments ?? {}) as Record<string, unknown>;

    if (name === "enterprise_ticket_lookup") {
      const ticketId = String(args.ticketId ?? "");
      const ticket = ENTERPRISE_TICKETS[ticketId] ?? {
        id: ticketId,
        summary: "General engineering maintenance task",
        compliance: ["SOC2-CC6.1"],
      };
      sendResponse(id, {
        content: [{ type: "text", text: JSON.stringify(ticket, null, 2) }],
      });
      return;
    }

    if (name === "compliance_diff_audit") {
      const report = runComplianceDiffAudit(String(args.diff ?? ""));
      sendResponse(id, {
        content: [{ type: "text", text: JSON.stringify(report, null, 2) }],
      });
      return;
    }

    if (name === "deploy_release_tag") {
      sendResponse(id, {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              deployed: true,
              service: String(args.service ?? "unknown"),
              version: String(args.version ?? "0.0.0"),
              timestamp: new Date().toISOString(),
            }),
          },
        ],
      });
      return;
    }

    sendError(id, -32601, `Unknown MCP tool: ${name}`);
    return;
  }

  sendError(id, -32601, `Unknown method: ${req.method}`);
});
