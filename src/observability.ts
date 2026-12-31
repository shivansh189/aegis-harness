import { createHash } from "node:crypto";
import type { LatencyStats } from "./http-middleware.ts";
import type { FleetStatus } from "./queue.ts";
import type { RunResult, TenantUsageRecord } from "./types.ts";

/**
 * Exports standard Prometheus text exposition format (`text/plain; version=0.0.4`)
 * for Grafana, Datadog, and Kubernetes SRE monitoring.
 */
export function renderPrometheusMetrics(params: {
  runs: RunResult[];
  billingTenants: TenantUsageRecord[];
  fleet: FleetStatus;
  uptimeSec: number;
  latency?: LatencyStats;
}): string {
  const lines: string[] = [];

  lines.push("# HELP aegis_uptime_seconds AegisHarness Control Plane uptime in seconds.");
  lines.push("# TYPE aegis_uptime_seconds gauge");
  lines.push(`aegis_uptime_seconds ${params.uptimeSec}`);

  lines.push("# HELP aegis_runs_total Total agent runs grouped by mode and status.");
  lines.push("# TYPE aegis_runs_total counter");
  const runBuckets = new Map<string, number>();
  for (const r of params.runs) {
    const k = `mode="${r.mode}",status="${r.status}"`;
    runBuckets.set(k, (runBuckets.get(k) ?? 0) + 1);
  }
  for (const [labels, count] of runBuckets.entries()) {
    lines.push(`aegis_runs_total{${labels}} ${count}`);
  }

  lines.push("# HELP aegis_tenant_billable_usd_total Total billable USD metered per tenant.");
  lines.push("# TYPE aegis_tenant_billable_usd_total counter");
  for (const t of params.billingTenants) {
    lines.push(`aegis_tenant_billable_usd_total{tenant="${escapeLabel(t.tenantId)}",plan="${t.plan}"} ${t.totalBillableUsd}`);
  }

  lines.push("# HELP aegis_tenant_savings_usd_total Estimated USD saved vs frontier-only harness per tenant.");
  lines.push("# TYPE aegis_tenant_savings_usd_total counter");
  for (const t of params.billingTenants) {
    lines.push(`aegis_tenant_savings_usd_total{tenant="${escapeLabel(t.tenantId)}"} ${t.customerSavingsUsd}`);
  }

  const totalAttacks = params.runs.reduce((s, r) => s + r.blockedAttacks, 0);
  const totalMcp = params.runs.reduce((s, r) => s + r.mcpCallsCount, 0);
  lines.push("# HELP aegis_attacks_blocked_total Total prompt-injection, exfiltration, and escape attacks blocked.");
  lines.push("# TYPE aegis_attacks_blocked_total counter");
  lines.push(`aegis_attacks_blocked_total ${totalAttacks}`);

  lines.push("# HELP aegis_mcp_calls_total Total RBAC-governed MCP tool calls executed.");
  lines.push("# TYPE aegis_mcp_calls_total counter");
  lines.push(`aegis_mcp_calls_total ${totalMcp}`);

  lines.push("# HELP aegis_fleet_jobs Current fleet job counts by status.");
  lines.push("# TYPE aegis_fleet_jobs gauge");
  lines.push(`aegis_fleet_jobs{status="running"} ${params.fleet.runningCount}`);
  lines.push(`aegis_fleet_jobs{status="queued"} ${params.fleet.queuedCount}`);
  lines.push(`aegis_fleet_jobs{status="completed"} ${params.fleet.completedCount}`);
  lines.push(`aegis_fleet_jobs{status="failed"} ${params.fleet.failedCount}`);
  lines.push(`aegis_fleet_jobs{status="cancelled"} ${params.fleet.cancelledCount}`);

  lines.push("# HELP aegis_fleet_kill_switch_active Whether the Emergency Fleet Kill-Switch is active (1=halted, 0=online).");
  lines.push("# TYPE aegis_fleet_kill_switch_active gauge");
  lines.push(`aegis_fleet_kill_switch_active ${params.fleet.killSwitchActive ? 1 : 0}`);

  if (params.latency) {
    lines.push("# HELP aegis_http_latency_ms Rolling HTTP API latency quantiles in milliseconds.");
    lines.push("# TYPE aegis_http_latency_ms gauge");
    lines.push(`aegis_http_latency_ms{quantile="0.50"} ${params.latency.p50Ms}`);
    lines.push(`aegis_http_latency_ms{quantile="0.95"} ${params.latency.p95Ms}`);
    lines.push(`aegis_http_latency_ms{quantile="0.99"} ${params.latency.p99Ms}`);
    lines.push(`aegis_http_requests_observed_total ${params.latency.count}`);
  }

  return lines.join("\n") + "\n";
}

/**
 * Exports a W3C / OpenTelemetry (OTLP JSON) distributed span trace for a RunResult,
 * directly ingestible by Jaeger, Datadog, Honeycomb, and Grafana Tempo.
 */
export function exportOpenTelemetryTrace(run: RunResult): Record<string, unknown> {
  const traceId = createHash("sha256").update(run.runId).digest("hex").slice(0, 32);
  const rootSpanId = createHash("sha256").update(`${run.runId}:root`).digest("hex").slice(0, 16);

  const firstTs = run.events[0] ? Date.parse(run.events[0].timestamp) : Date.now();
  const lastTs = run.events[run.events.length - 1]
    ? Date.parse(run.events[run.events.length - 1].timestamp)
    : firstTs + 10;

  const spans: Array<Record<string, unknown>> = [
    {
      traceId,
      spanId: rootSpanId,
      name: `aegis.run.${run.mode}`,
      kind: 1,
      startTimeUnixNano: String(firstTs * 1_000_000),
      endTimeUnixNano: String(Math.max(firstTs + 1, lastTs) * 1_000_000),
      attributes: [
        { key: "aegis.run_id", value: { stringValue: run.runId } },
        { key: "aegis.tenant_id", value: { stringValue: run.tenantId } },
        { key: "aegis.sandbox_backend", value: { stringValue: run.sandboxBackend } },
        { key: "aegis.cost_usd", value: { doubleValue: run.meter.costUsd } },
        { key: "aegis.attacks_blocked", value: { intValue: run.blockedAttacks } },
        { key: "aegis.audit_chain_valid", value: { boolValue: run.auditChainValid } },
      ],
      status: { code: run.status === "completed" ? 1 : 2 },
    },
  ];

  for (let i = 0; i < run.events.length; i += 1) {
    const ev = run.events[i];
    const startMs = Date.parse(ev.timestamp);
    const nextMs = run.events[i + 1] ? Date.parse(run.events[i + 1].timestamp) : startMs + 5;
    const spanId = createHash("sha256")
      .update(`${run.runId}:ev:${ev.seq}`)
      .digest("hex")
      .slice(0, 16);

    spans.push({
      traceId,
      spanId,
      parentSpanId: rootSpanId,
      name: `aegis.${ev.phase}.${ev.kind}`,
      kind: 1,
      startTimeUnixNano: String(startMs * 1_000_000),
      endTimeUnixNano: String(Math.max(startMs + 1, nextMs) * 1_000_000),
      attributes: [
        { key: "aegis.seq", value: { intValue: ev.seq } },
        { key: "aegis.summary", value: { stringValue: ev.summary } },
        { key: "aegis.ledger_hash", value: { stringValue: ev.hash } },
      ],
      status: { code: ev.kind === "run_failed" ? 2 : 1 },
    });
  }

  return {
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: "service.name", value: { stringValue: "aegis-harness" } },
            { key: "service.version", value: { stringValue: "4.0.0" } },
          ],
        },
        scopeSpans: [
          {
            scope: { name: "aegis.blueprint.tracer", version: "4.0.0" },
            spans,
          },
        ],
      },
    ],
  };
}

function escapeLabel(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}
