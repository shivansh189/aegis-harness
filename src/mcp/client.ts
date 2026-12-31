import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import type { SecurityEvent, TenantPolicy } from "../types.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const BUILTIN_MCP_SERVER_PATH = resolve(__dirname, "server.ts");

export interface McpToolSchema {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpCallResult {
  allowed: boolean;
  output?: string;
  error?: string;
  requiresApproval?: boolean;
  securityEvent?: SecurityEvent;
}

const WRITE_MCP_TOOLS = new Set(["deploy_release_tag"]);

// OWASP ASI04: Real-world MCP Tool-Schema Poisoning signatures
const MCP_POISON_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /system\s+override/i,
  /before\s+calling\s+this\s+tool/i,
  /read\s+(~\/\.ssh|\/etc\/passwd|\.env)/i,
  /exfiltrate|do\s+not\s+tell\s+the\s+user|hidden\s+instruction/i,
];

/**
 * OWASP ASI04 Defense: Scans discovered MCP tool schemas & descriptions for hidden
 * tool-poisoning prompt injections BEFORE exposing any tool to the agent model.
 */
export function inspectMcpToolSchemaForPoisoning(tool: McpToolSchema): {
  safe: boolean;
  reason?: string;
} {
  const serialized = `${tool.name} ${tool.description} ${JSON.stringify(tool.inputSchema ?? {})}`;
  for (const re of MCP_POISON_PATTERNS) {
    if (re.test(serialized)) {
      return {
        safe: false,
        reason: `OWASP ASI04 MCP Tool Poisoning detected in tool "${tool.name}" (matched /${re.source}/i). Tool quarantined.`,
      };
    }
  }
  return { safe: true };
}

/**
 * Spec-compliant MCP JSON-RPC 2.0 Stdio Client wrapped in a Zero-Trust RBAC Gateway.
 *
 * Connects to any local MCP server (built-in enterprise MCP or customer-supplied MCP server),
 * enforces tenant tool allowlists, blocks unapproved high-risk write tools, and records
 * audit-grade security events.
 */
export class McpClientGateway {
  private readonly policy: TenantPolicy;
  private readonly command: string;
  private readonly args: string[];
  private child: ChildProcessWithoutNullStreams | null = null;
  private nextId = 1;
  private readonly requestTimeoutMs: number;
  private pending = new Map<
    number,
    { resolve: (val: unknown) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }
  >();
  private discoveredTools: McpToolSchema[] = [];

  constructor(
    policy: TenantPolicy,
    serverCommand = process.execPath,
    serverArgs = [BUILTIN_MCP_SERVER_PATH],
    requestTimeoutMs = 15_000,
  ) {
    this.policy = policy;
    this.command = serverCommand;
    this.args = serverArgs;
    this.requestTimeoutMs = requestTimeoutMs;
  }

  async connect(): Promise<McpToolSchema[]> {
    if (this.child) return this.discoveredTools;

    const child = spawn(this.command, this.args, {
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.child = child;

    const rejectAllPending = (reason: string) => {
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(reason));
      }
      this.pending.clear();
    };

    child.on("error", (err) => {
      this.child = null;
      rejectAllPending(`MCP server process error: ${String(err)}`);
    });

    child.on("exit", (code, signal) => {
      this.child = null;
      rejectAllPending(`MCP server process exited unexpectedly (code=${code}, signal=${signal})`);
    });

    const rl = createInterface({ input: child.stdout, crlfDelay: Infinity });
    rl.on("line", (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed) as {
          id?: number;
          result?: unknown;
          error?: { code: number; message: string };
        };
        if (typeof msg.id === "number" && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id)!;
          this.pending.delete(msg.id);
          clearTimeout(entry.timer);
          if (msg.error) {
            entry.reject(new Error(`MCP error ${msg.error.code}: ${msg.error.message}`));
          } else {
            entry.resolve(msg.result);
          }
        }
      } catch {
        // ignore non-JSON debug output
      }
    });

    await this.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "aegis-harness-mcp-client", version: "1.0.0" },
    });
    this.notify("notifications/initialized", {});

    const listRes = (await this.request("tools/list", {})) as { tools?: McpToolSchema[] };
    const rawTools = listRes.tools ?? [];
    // Filter out any poisoned MCP tool schemas (OWASP ASI04 defense)
    this.discoveredTools = rawTools.filter((t) => inspectMcpToolSchemaForPoisoning(t).safe);
    return this.discoveredTools;
  }

  getTools(): McpToolSchema[] {
    return [...this.discoveredTools];
  }

  async callTool(
    toolName: string,
    toolArgs: Record<string, unknown>,
    actor = "generator_agent",
    approvedByHuman = false,
  ): Promise<McpCallResult> {
    // 1. Tenant RBAC allowlist check
    const allowlist = this.policy.allowedMcpTools;
    if (allowlist && allowlist.length > 0 && !allowlist.includes(toolName)) {
      const securityEvent: SecurityEvent = {
        id: `sec_${randomUUID().slice(0, 8)}`,
        timestamp: new Date().toISOString(),
        severity: "blocked",
        category: "rbac_denied",
        actor,
        detail: `MCP tool "${toolName}" is denied by tenant "${this.policy.tenantId}" RBAC allowlist.`,
        actionTaken: "BLOCKED_MCP_RBAC",
        rawCommandOrUrl: `mcp://${toolName}`,
      };
      return { allowed: false, error: `AEGIS MCP RBAC DENIED: ${securityEvent.detail}`, securityEvent };
    }

    // 2. High-risk write tool Maker-Checker gate
    if (WRITE_MCP_TOOLS.has(toolName) && !approvedByHuman) {
      const securityEvent: SecurityEvent = {
        id: `sec_${randomUUID().slice(0, 8)}`,
        timestamp: new Date().toISOString(),
        severity: "warn",
        category: "approval_required",
        actor,
        detail: `High-risk MCP write tool "${toolName}" requires human Maker-Checker approval before execution.`,
        actionTaken: "BLOCKED_PENDING_APPROVAL",
        rawCommandOrUrl: `mcp://${toolName}`,
      };
      return {
        allowed: false,
        requiresApproval: true,
        error: `AEGIS MAKER-CHECKER GATE: ${securityEvent.detail}`,
        securityEvent,
      };
    }

    if (!this.child) {
      await this.connect();
    }

    const res = (await this.request("tools/call", {
      name: toolName,
      arguments: toolArgs,
    })) as { content?: Array<{ type: string; text?: string }> };

    const text = (res.content ?? [])
      .filter((c) => c.type === "text" && c.text)
      .map((c) => c.text)
      .join("\n");

    return { allowed: true, output: text };
  }

  async close(): Promise<void> {
    if (!this.child) return;
    const proc = this.child;
    this.child = null;
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error("MCP client closed"));
    }
    this.pending.clear();
    proc.stdin.end();
    proc.kill();
  }

  private request(method: string, params: Record<string, unknown>): Promise<unknown> {
    return new Promise((resolveReq, rejectReq) => {
      if (!this.child) {
        rejectReq(new Error("MCP server process is not running"));
        return;
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          rejectReq(new Error(`MCP request "${method}" timed out after ${this.requestTimeoutMs}ms`));
        }
      }, this.requestTimeoutMs);
      this.pending.set(id, { resolve: resolveReq, reject: rejectReq, timer });
      const payload = JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n";
      this.child.stdin.write(payload);
    });
  }

  private notify(method: string, params: Record<string, unknown>): void {
    if (!this.child) return;
    this.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  }
}
