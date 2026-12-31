/**
 * AegisHarness Enterprise Load Audit (Autocannon-equivalent: 100 concurrent users x 10s)
 * Runs strictly against our own local Control Plane instance, measures real HTTP/1.1
 * keep-alive throughput, latency percentiles (p50/p95/p99/max), errors, and event-loop lag.
 */
import http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { startControlPlaneServer } from "../src/server.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "..");
const SAMPLE_REPO = resolve(PROJECT_ROOT, "sample-repo");

export interface LoadScenarioResult {
  path: string;
  connections: number;
  durationSec: number;
  totalRequests: number;
  requestsPerSec: number;
  bytesRead: number;
  throughputMBps: number;
  status2xx: number;
  statusNon2xx: number;
  socketErrors: number;
  latencyMs: { avg: number; p50: number; p95: number; p99: number; max: number };
  eventLoopLagP99Ms: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

async function runLoadScenario(params: {
  baseUrl: string;
  path: string;
  connections: number;
  durationSec: number;
  headers?: Record<string, string>;
}): Promise<LoadScenarioResult> {
  const url = new URL(params.path, params.baseUrl);
  const agent = new http.Agent({
    keepAlive: true,
    maxSockets: params.connections,
    maxFreeSockets: params.connections,
  });

  const elMonitor = monitorEventLoopDelay({ resolution: 10 });
  elMonitor.enable();

  const latencies: number[] = [];
  let status2xx = 0;
  let statusNon2xx = 0;
  let socketErrors = 0;
  let bytesRead = 0;

  const startedAt = performance.now();
  const stopAt = startedAt + params.durationSec * 1000;

  const worker = async (): Promise<void> => {
    while (performance.now() < stopAt) {
      const t0 = performance.now();
      await new Promise<void>((resolveReq) => {
        const req = http.request(
          {
            hostname: url.hostname,
            port: url.port,
            path: url.pathname + url.search,
            method: "GET",
            agent,
            headers: {
              "Accept-Encoding": "br, gzip",
              Connection: "keep-alive",
              ...(params.headers ?? {}),
            },
          },
          (res) => {
            const code = res.statusCode ?? 0;
            if (code >= 200 && code < 300) status2xx += 1;
            else statusNon2xx += 1;
            res.on("data", (chunk: Buffer) => {
              bytesRead += chunk.length;
            });
            res.on("end", () => {
              latencies.push(performance.now() - t0);
              resolveReq();
            });
            res.on("error", () => {
              socketErrors += 1;
              resolveReq();
            });
          },
        );
        req.on("error", () => {
          socketErrors += 1;
          resolveReq();
        });
        req.end();
      });
    }
  };

  await Promise.all(Array.from({ length: params.connections }, () => worker()));
  const elapsedSec = Math.max(0.001, (performance.now() - startedAt) / 1000);
  elMonitor.disable();
  agent.destroy();

  latencies.sort((a, b) => a - b);
  const totalRequests = status2xx + statusNon2xx;
  const avg = latencies.length > 0 ? latencies.reduce((s, x) => s + x, 0) / latencies.length : 0;

  return {
    path: params.path,
    connections: params.connections,
    durationSec: round2(elapsedSec),
    totalRequests,
    requestsPerSec: Math.round(totalRequests / elapsedSec),
    bytesRead,
    throughputMBps: round2(bytesRead / (1024 * 1024) / elapsedSec),
    status2xx,
    statusNon2xx,
    socketErrors,
    latencyMs: {
      avg: round2(avg),
      p50: round2(percentile(latencies, 0.5)),
      p95: round2(percentile(latencies, 0.95)),
      p99: round2(percentile(latencies, 0.99)),
      max: round2(latencies[latencies.length - 1] ?? 0),
    },
    eventLoopLagP99Ms: round2(elMonitor.percentile(99) / 1e6),
  };
}

async function main(): Promise<void> {
  const connections = Number.parseInt(process.argv[2] ?? "100", 10) || 100;
  const durationSec = Number.parseInt(process.argv[3] ?? "10", 10) || 10;
  const runsDir = mkdtempSync(join(tmpdir(), "aegis-load-audit-"));

  const srv = await startControlPlaneServer({
    port: 0,
    defaultRepoPath: SAMPLE_REPO,
    runsBaseDir: runsDir,
    provider: "simulator",
  });

  try {
    console.log(`\n=== AegisHarness Load Audit (${connections} concurrent users x ${durationSec}s) ===`);
    console.log(`Target: ${srv.url} (own app only)\n`);

    const scenarios = ["/", "/v1/health", "/healthz"];
    const results: LoadScenarioResult[] = [];
    for (const path of scenarios) {
      const r = await runLoadScenario({
        baseUrl: srv.url,
        path,
        connections,
        durationSec,
      });
      results.push(r);
      console.log(
        `[${r.path.padEnd(10)}] ${String(r.requestsPerSec).padStart(6)} req/s | ` +
          `total=${r.totalRequests} | 2xx=${r.status2xx} non2xx=${r.statusNon2xx} err=${r.socketErrors} | ` +
          `p50=${r.latencyMs.p50}ms p95=${r.latencyMs.p95}ms p99=${r.latencyMs.p99}ms max=${r.latencyMs.max}ms | ` +
          `EL-p99=${r.eventLoopLagP99Ms}ms | ${r.throughputMBps} MB/s`,
      );
    }

    const failed = results.some((r) => r.statusNon2xx > 0 || r.socketErrors > 0);
    console.log(`\nLoad Verdict: ${failed ? "ISSUES DETECTED" : "ZERO ERRORS (0 non-2xx, 0 socket errors)"}\n`);
    process.exitCode = failed ? 1 : 0;
  } finally {
    await srv.close();
    rmSync(runsDir, { recursive: true, force: true });
  }
}

main();
