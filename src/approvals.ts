import { createHmac, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ApprovalTicket } from "./types.ts";

export interface WebhookDispatchResult {
  delivered: boolean;
  statusCode?: number;
  signature?: string;
  error?: string;
}

/**
 * Durable Human-in-the-Loop Maker-Checker Approval Manager + HMAC-Signed Webhook Notifier.
 *
 * When an autonomous agent requests a gated enterprise action (git_push, deploy,
 * external_write, or high-risk MCP write tool), AegisHarness pauses execution,
 * creates a persistent ApprovalTicket, optionally notifies Slack / enterprise webhooks
 * with an HMAC-SHA256 signature, and resumes only after explicit human sign-off.
 */
export class ApprovalManager {
  private readonly storePath: string;
  private readonly tickets = new Map<string, ApprovalTicket>();

  constructor(runsBaseDir: string) {
    mkdirSync(runsBaseDir, { recursive: true });
    this.storePath = resolve(runsBaseDir, "approvals.json");
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (!existsSync(this.storePath)) return;
    try {
      const items = JSON.parse(readFileSync(this.storePath, "utf8")) as ApprovalTicket[];
      for (const item of items) {
        this.tickets.set(item.id, item);
      }
    } catch {
      // start fresh if corrupted
    }
  }

  private persist(): void {
    writeFileSync(
      this.storePath,
      JSON.stringify(Array.from(this.tickets.values()), null, 2),
      "utf8",
    );
  }

  async createTicket(params: {
    runId: string;
    tenantId: string;
    actionType: ApprovalTicket["actionType"];
    summary: string;
    payload: Record<string, unknown>;
    webhookUrl?: string;
    webhookSecret?: string;
  }): Promise<{ ticket: ApprovalTicket; webhook?: WebhookDispatchResult }> {
    const ticket: ApprovalTicket = {
      id: `apr_${randomUUID().slice(0, 8)}`,
      runId: params.runId,
      tenantId: params.tenantId,
      actionType: params.actionType,
      summary: params.summary,
      payload: params.payload,
      status: "pending",
      createdAt: new Date().toISOString(),
    };

    let webhook: WebhookDispatchResult | undefined;
    if (params.webhookUrl) {
      webhook = await dispatchSignedWebhook(
        params.webhookUrl,
        {
          event: "aegis.approval.requested",
          text: `[AegisHarness Maker-Checker] Approval required (${ticket.id}) for tenant ${ticket.tenantId}: ${ticket.summary}`,
          ticket,
        },
        params.webhookSecret,
      );
      ticket.webhookDelivered = webhook.delivered;
    }

    this.tickets.set(ticket.id, ticket);
    this.persist();
    return { ticket: structuredClone(ticket), webhook };
  }

  resolveTicket(params: {
    ticketId: string;
    decision: "approved" | "denied";
    resolvedBy: string;
    comment?: string;
  }): ApprovalTicket | null {
    const existing = this.tickets.get(params.ticketId);
    if (!existing) return null;
    if (existing.status !== "pending") return existing;

    existing.status = params.decision;
    existing.resolvedAt = new Date().toISOString();
    existing.resolvedBy = params.resolvedBy;
    existing.comment = params.comment;
    this.persist();
    return structuredClone(existing);
  }

  getTicket(ticketId: string): ApprovalTicket | undefined {
    return this.tickets.get(ticketId);
  }

  listTickets(filterStatus?: ApprovalTicket["status"]): ApprovalTicket[] {
    const all = Array.from(this.tickets.values()).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    return filterStatus ? all.filter((t) => t.status === filterStatus) : all;
  }
}

export async function dispatchSignedWebhook(
  url: string,
  payload: Record<string, unknown>,
  secret?: string,
): Promise<WebhookDispatchResult> {
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "AegisHarness-ControlPlane/1.0",
  };
  let signature: string | undefined;
  if (secret) {
    signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    headers["x-aegis-signature"] = signature;
  }

  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(4000),
    });
    return {
      delivered: res.ok,
      statusCode: res.status,
      signature,
      error: res.ok ? undefined : `HTTP ${res.status}`,
    };
  } catch (err) {
    return {
      delivered: false,
      signature,
      error: String(err),
    };
  }
}
