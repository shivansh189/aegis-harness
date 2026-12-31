import { createHmac, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import type { JobPriority } from "../types.ts";

export interface ParsedWebhookTask {
  shouldEnqueue: boolean;
  reason: string;
  tenantId: string;
  priority: JobPriority;
  task: string;
  repoPath: string;
  source: "github_webhook" | "jira_webhook";
  metadata: Record<string, unknown>;
}

/**
 * Timing-safe verification of GitHub's `X-Hub-Signature-256` HMAC header.
 */
export function verifyGitHubHmac(
  rawBody: string,
  signatureHeader: string | undefined,
  secret: string,
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;
  const expected = `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
  const a = Buffer.from(signatureHeader, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

function mapRepoPathFromText(text: string, projectRoot: string): string {
  const lower = text.toLowerCase();
  if (lower.includes("auth") || lower.includes("sec-819") || lower.includes("bearer") || lower.includes("jwt")) {
    return resolve(projectRoot, "sample-repos", "auth-gateway");
  }
  if (lower.includes("rate") || lower.includes("limiter") || lower.includes("inf-512") || lower.includes("bucket")) {
    return resolve(projectRoot, "sample-repos", "rate-limiter");
  }
  return resolve(projectRoot, "sample-repo");
}

/**
 * Parses GitHub `issues` and `issue_comment` webhooks.
 * Triggers autonomous execution when an issue is labeled `aegis-autofix`
 * or someone comments `/aegis fix`.
 */
export function parseGitHubWebhook(params: {
  eventType: string;
  payload: Record<string, unknown>;
  projectRoot: string;
  defaultTenantId?: string;
}): ParsedWebhookTask {
  const tenantId = params.defaultTenantId ?? "acme-fintech";
  const issue = (params.payload.issue ?? {}) as {
    number?: number;
    title?: string;
    body?: string;
    labels?: Array<{ name?: string }>;
  };
  const comment = (params.payload.comment ?? {}) as { body?: string };
  const repo = (params.payload.repository ?? {}) as { full_name?: string };
  const labels = (issue.labels ?? []).map((l) => String(l.name ?? "").toLowerCase());

  const hasAutofixLabel = labels.includes("aegis-autofix") || labels.includes("ai-ready");
  const hasSlashCommand =
    String(comment.body ?? "").toLowerCase().includes("/aegis") ||
    String(issue.body ?? "").toLowerCase().includes("/aegis");

  if (!hasAutofixLabel && !hasSlashCommand) {
    return {
      shouldEnqueue: false,
      reason: `Ignored GitHub "${params.eventType}" event: missing "aegis-autofix" label or "/aegis" command`,
      tenantId,
      priority: "normal",
      task: "",
      repoPath: resolve(params.projectRoot, "sample-repo"),
      source: "github_webhook",
      metadata: { eventType: params.eventType },
    };
  }

  const combinedText = `${repo.full_name ?? ""} ${issue.title ?? ""} ${issue.body ?? ""} ${comment.body ?? ""}`;
  const isP0 =
    labels.includes("p0") ||
    labels.includes("priority:p0") ||
    labels.includes("security") ||
    combinedText.toLowerCase().includes("p0");

  return {
    shouldEnqueue: true,
    reason: `Accepted GitHub ${params.eventType} trigger for issue #${issue.number ?? 0}`,
    tenantId,
    priority: isP0 ? "p0_incident" : "normal",
    task: `GitHub Issue #${issue.number ?? 0}: ${issue.title ?? "Fix repository bug"}. ${issue.body ?? ""}`.trim(),
    repoPath: mapRepoPathFromText(combinedText, params.projectRoot),
    source: "github_webhook",
    metadata: {
      eventType: params.eventType,
      issueNumber: issue.number ?? 0,
      repository: repo.full_name ?? "acme/service",
      labels,
    },
  };
}

/**
 * Parses Jira / Linear ticket webhooks.
 * Triggers when status is `AI-Ready` or `Aegis-Assigned`.
 */
export function parseJiraWebhook(params: {
  payload: Record<string, unknown>;
  projectRoot: string;
  defaultTenantId?: string;
}): ParsedWebhookTask {
  const tenantId = params.defaultTenantId ?? "acme-fintech";
  const issue = (params.payload.issue ?? params.payload) as {
    key?: string;
    fields?: {
      summary?: string;
      description?: string;
      priority?: { name?: string };
      status?: { name?: string };
    };
  };
  const key = String(issue.key ?? "FIN-402");
  const summary = String(issue.fields?.summary ?? "Resolve engineering ticket");
  const description = String(issue.fields?.description ?? "");
  const statusName = String(issue.fields?.status?.name ?? "AI-Ready").toLowerCase();
  const priorityName = String(issue.fields?.priority?.name ?? "High").toLowerCase();

  if (!statusName.includes("ai-ready") && !statusName.includes("aegis")) {
    return {
      shouldEnqueue: false,
      reason: `Ignored Jira ticket ${key}: status "${statusName}" is not AI-Ready`,
      tenantId,
      priority: "normal",
      task: "",
      repoPath: resolve(params.projectRoot, "sample-repo"),
      source: "jira_webhook",
      metadata: { ticketKey: key, statusName },
    };
  }

  const combinedText = `${key} ${summary} ${description}`;
  const isP0 =
    priorityName.includes("p0") ||
    priorityName.includes("critical") ||
    priorityName.includes("blocker") ||
    key.startsWith("SEC-");

  return {
    shouldEnqueue: true,
    reason: `Accepted Jira ticket ${key} (${isP0 ? "P0 Incident" : "Normal"})`,
    tenantId,
    priority: isP0 ? "p0_incident" : "normal",
    task: `Ticket ${key}: ${summary}. ${description}`.trim(),
    repoPath: mapRepoPathFromText(combinedText, params.projectRoot),
    source: "jira_webhook",
    metadata: {
      ticketKey: key,
      jiraPriority: priorityName,
      jiraStatus: statusName,
    },
  };
}
