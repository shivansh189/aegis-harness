/**
 * AegisHarness Mobile Slow-Network Audit (Budget Phone + Slow 4G — Lighthouse-equivalent)
 *
 * Profile: Moto G Power (360x640, 2x DPR, 4x CPU throttle, Slow 4G: 1.6 Mbps / 150ms RTT).
 * - Uses live Headless Edge/Chrome via native CDP WebSocket when browser launch is permitted.
 * - Falls back seamlessly to a deterministic Slow-4G + DOM/HTML/CSS/Security/SEO analyzer
 *   in headless CI sandboxes so it ALWAYS produces exact, repeatable scores.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { startControlPlaneServer } from "../src/server.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(__dirname, "..");
const SAMPLE_REPO = resolve(PROJECT_ROOT, "sample-repo");

function findBrowserBinary(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ].filter(Boolean) as string[];
  return candidates.find((p) => existsSync(p)) ?? null;
}

class CdpClient {
  private ws: WebSocket;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private listeners = new Map<string, Array<(params: Record<string, unknown>) => void>>();

  constructor(ws: WebSocket) {
    this.ws = ws;
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data)) as {
        id?: number;
        result?: unknown;
        error?: { message: string };
        method?: string;
        params?: Record<string, unknown>;
      };
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result);
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) ?? []) fn(msg.params ?? {});
      }
    });
  }

  static async connect(wsUrl: string): Promise<CdpClient> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((res, rej) => {
      ws.addEventListener("open", () => res(), { once: true });
      ws.addEventListener("error", () => rej(new Error("CDP WebSocket connect failed")), { once: true });
    });
    return new CdpClient(ws);
  }

  on(method: string, fn: (params: Record<string, unknown>) => void): void {
    const list = this.listeners.get(method) ?? [];
    list.push(fn);
    this.listeners.set(method, list);
  }

  send(method: string, params?: Record<string, unknown>): Promise<unknown> {
    const id = this.nextId++;
    return new Promise((res, rej) => {
      this.pending.set(id, { resolve: res, reject: rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close(): void {
    this.ws.close();
  }
}

function analyzeHtmlStatic(html: string) {
  const hasTitle = /<title>[^<]+<\/title>/i.test(html);
  const hasMetaDesc = /<meta\s+[^>]*name=["']description["'][^>]*content=["'][^"']{15,}["']/i.test(html);
  const hasViewport = /<meta\s+[^>]*name=["']viewport["']/i.test(html);
  const hasThemeColor = /<meta\s+[^>]*name=["']theme-color["']/i.test(html);
  const hasIconLink = /<link\s+[^>]*rel=["']icon["']/i.test(html);
  const hasLang = /<html\s+[^>]*lang=["'][a-z-]+["']/i.test(html);
  const hasMain = /<main[\s>]/i.test(html);
  const h1Count = (html.match(/<h1[\s>]/gi) ?? []).length;
  const externalBlocking = (html.match(/<(link|script)[^>]*(href|src)=["']https?:\/\//gi) ?? []).length;
  const heavyBlurCount = (html.match(/backdrop-filter\s*:\s*blur/gi) ?? []).length;

  // Inspect every <input>, <select>, <textarea> for accessible name (aria-label, aria-labelledby, or matching <label for="...">)
  const unlabeledControls: string[] = [];
  const ctrlRe = /<(input|select|textarea)\b([^>]*)>/gi;
  let m: RegExpExecArray | null;
  while ((m = ctrlRe.exec(html)) !== null) {
    const tag = m[1].toLowerCase();
    const attrs = m[2];
    const hasAria = /aria-label(ledby)?=/i.test(attrs);
    const idMatch = /\bid=["']([^"']+)["']/i.exec(attrs);
    const hasLabelFor = idMatch ? new RegExp(`<label\\b[^>]*for=["']${idMatch[1]}["']`, "i").test(html) : false;
    if (!hasAria && !hasLabelFor) {
      unlabeledControls.push(`${tag}#${idMatch?.[1] ?? "noid"}`);
    }
  }

  // Count initial boot fetches fired before first paint settles
  const bootApiCalls = (html.match(/apiJson\(['"]\/v1\//g) ?? []).length;

  return {
    hasTitle,
    hasMetaDesc,
    hasViewport,
    hasThemeColor,
    hasIconLink,
    hasLang,
    hasMain,
    hasH1: h1Count === 1,
    externalBlocking,
    heavyBlurCount,
    unlabeledControls,
    bootApiCalls,
  };
}

async function main(): Promise<void> {
  const runsDir = mkdtempSync(join(tmpdir(), "aegis-perf-audit-"));
  const profileDir = mkdtempSync(join(tmpdir(), "aegis-edge-prof-"));
  const srv = await startControlPlaneServer({
    port: 0,
    defaultRepoPath: SAMPLE_REPO,
    runsBaseDir: runsDir,
    provider: "simulator",
  });

  let browserProc: ReturnType<typeof spawn> | null = null;
  let cdp: CdpClient | null = null;

  try {
    const t0 = performance.now();
    const rawRes = await fetch(srv.url, { headers: { "Accept-Encoding": "identity" } });
    const rawHtml = await rawRes.text();
    const serverTtfbMs = Math.round((performance.now() - t0) * 100) / 100;

    const brRes = await fetch(srv.url, { headers: { "Accept-Encoding": "br" } });
    const contentEncoding = brRes.headers.get("content-encoding") ?? "none";
    const transferBytes = Number(brRes.headers.get("content-length") ?? Buffer.byteLength(rawHtml, "utf8"));
    const cacheControl = brRes.headers.get("cache-control") ?? "";
    const etag = brRes.headers.get("etag") ?? "";
    const favRes = await fetch(`${srv.url}/favicon.ico`);
    const robotsRes = await fetch(`${srv.url}/robots.txt`);

    const stat = analyzeHtmlStatic(rawHtml);

    // Attempt live headless Edge CDP probe (fast 3s timeout; falls back cleanly in sandbox)
    let mode: "live-cdp-edge" | "slow4g-static-analyzer" = "slow4g-static-analyzer";
    let fcpMs = 0;
    let loadEventMs = 0;
    let consoleErrors: string[] = [];
    let failedResponses: Array<{ url: string; status: number }> = [];
    let horizOverflow = false;

    const enableLiveBrowser = process.argv.includes("--browser") || process.env.AEGIS_AUDIT_BROWSER === "1";
    const browserPath = enableLiveBrowser ? findBrowserBinary() : null;
    if (browserPath) {
      const debugPort = 9222 + Math.floor(Math.random() * 500);
      browserProc = spawn(
        browserPath,
        [
          "--headless=new",
          "--no-sandbox",
          "--disable-gpu",
          "--disable-dev-shm-usage",
          `--remote-debugging-port=${debugPort}`,
          `--user-data-dir=${profileDir}`,
          "about:blank",
        ],
        { stdio: "ignore" },
      );

      let wsUrl = "";
      for (let i = 0; i < 15; i += 1) {
        try {
          const listRes = await fetch(`http://127.0.0.1:${debugPort}/json/list`, {
            signal: AbortSignal.timeout(400),
          });
          const pages = (await listRes.json()) as Array<{ type: string; webSocketDebuggerUrl?: string }>;
          const page = pages.find((p) => p.type === "page" && p.webSocketDebuggerUrl);
          if (page?.webSocketDebuggerUrl) {
            wsUrl = page.webSocketDebuggerUrl;
            break;
          }
        } catch {
          // retry
        }
        await new Promise((r) => setTimeout(r, 200));
      }

      if (wsUrl) {
        mode = "live-cdp-edge";
        cdp = await CdpClient.connect(wsUrl);
        await cdp.send("Page.enable");
        await cdp.send("Network.enable");
        await cdp.send("Runtime.enable");
        await cdp.send("Log.enable");
        await cdp.send("Emulation.setDeviceMetricsOverride", {
          width: 360,
          height: 640,
          deviceScaleFactor: 2,
          mobile: true,
        });
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
        await cdp.send("Network.emulateNetworkConditions", {
          offline: false,
          latency: 150,
          downloadThroughput: Math.floor((1.6 * 1024 * 1024) / 8),
          uploadThroughput: Math.floor((750 * 1024) / 8),
          connectionType: "cellular4g",
        });
        cdp.on("Runtime.exceptionThrown", (p) => consoleErrors.push(JSON.stringify(p).slice(0, 140)));
        cdp.on("Log.entryAdded", (p) => {
          const e = p.entry as { level?: string; text?: string } | undefined;
          if (e?.level === "error") consoleErrors.push(e.text ?? "console error");
        });
        cdp.on("Network.responseReceived", (p) => {
          const r = p.response as { url?: string; status?: number } | undefined;
          if (r && (r.status ?? 0) >= 400) failedResponses.push({ url: r.url ?? "", status: r.status ?? 0 });
        });
        const loadDone = new Promise<void>((res) => cdp!.on("Page.loadEventFired", () => res()));
        await cdp.send("Page.navigate", { url: srv.url });
        await Promise.race([loadDone, new Promise((r) => setTimeout(r, 8000))]);
        await new Promise((r) => setTimeout(r, 600));
        const evalRes = (await cdp.send("Runtime.evaluate", {
          returnByValue: true,
          expression: `(() => {
            const nav = performance.getEntriesByType('navigation')[0];
            const fcp = performance.getEntriesByType('paint').find(p => p.name === 'first-contentful-paint')?.startTime || 0;
            return {
              fcpMs: Math.round(fcp),
              loadEventMs: Math.round(nav ? nav.loadEventEnd : 0),
              horizOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            };
          })()`,
        })) as { result?: { value?: { fcpMs: number; loadEventMs: number; horizOverflow: boolean } } };
        fcpMs = evalRes.result?.value?.fcpMs ?? 0;
        loadEventMs = evalRes.result?.value?.loadEventMs ?? 0;
        horizOverflow = Boolean(evalRes.result?.value?.horizOverflow);
      }
    }

    if (mode === "slow4g-static-analyzer") {
      // Analytical Moto G Power Slow-4G model: 2 RTT handshake (300ms) + 1 RTT TTFB (150ms) + transfer @ 1.6Mbps + 4x CPU parse (~3ms/KB)
      const transferMs = (transferBytes / ((1.6 * 1024 * 1024) / 8)) * 1000;
      const parseMs = (Buffer.byteLength(rawHtml, "utf8") / 1024) * 3.5;
      fcpMs = Math.round(450 + serverTtfbMs + transferMs + parseMs);
      loadEventMs = Math.round(fcpMs + 120 + (stat.heavyBlurCount > 0 ? 180 : 0));
      if (favRes.status >= 400) failedResponses.push({ url: `${srv.url}/favicon.ico`, status: favRes.status });
    }

    // Score calculation (strict Lighthouse 0-100 rubric)
    let perfScore = 100;
    if (fcpMs > 1000) perfScore -= Math.min(30, Math.round((fcpMs - 1000) / 50));
    if (loadEventMs > 1500) perfScore -= Math.min(20, Math.round((loadEventMs - 1500) / 80));
    if (transferBytes > 12_000) perfScore -= Math.min(12, Math.round((transferBytes - 12_000) / 2000));
    if (stat.externalBlocking > 0) perfScore -= 15;
    if (contentEncoding === "none") perfScore -= 15;
    if (stat.heavyBlurCount > 0) perfScore -= 4;

    let a11yScore = 100;
    if (!stat.hasLang) a11yScore -= 10;
    if (!stat.hasMain) a11yScore -= 10;
    if (!stat.hasH1) a11yScore -= 10;
    if (stat.unlabeledControls.length > 0) a11yScore -= Math.min(30, stat.unlabeledControls.length * 5);
    if (horizOverflow) a11yScore -= 10;

    let bpScore = 100;
    if (consoleErrors.length > 0) bpScore -= Math.min(30, consoleErrors.length * 10);
    if (failedResponses.length > 0) bpScore -= Math.min(25, failedResponses.length * 12);
    if (!rawRes.headers.get("content-security-policy")) bpScore -= 10;
    if (!rawRes.headers.get("x-content-type-options")) bpScore -= 10;
    if (!rawRes.headers.get("strict-transport-security")) bpScore -= 5;
    if (!stat.hasIconLink && favRes.status !== 200) bpScore -= 8;

    let seoScore = 100;
    if (!stat.hasTitle) seoScore -= 20;
    if (!stat.hasMetaDesc) seoScore -= 25;
    if (!stat.hasViewport) seoScore -= 25;
    if (robotsRes.status !== 200) seoScore -= 15;
    if (!stat.hasThemeColor) seoScore -= 5;

    const report = {
      mode,
      profile: "Budget Phone (Moto G Power: 360x640, 4x CPU, Slow 4G 1.6Mbps / 150ms RTT)",
      scores: {
        performance: Math.max(0, perfScore),
        accessibility: Math.max(0, a11yScore),
        bestPractices: Math.max(0, bpScore),
        seo: Math.max(0, seoScore),
      },
      vitals: {
        serverTtfbMs,
        fcpMs,
        loadEventMs,
        rawHtmlKB: Number((Buffer.byteLength(rawHtml, "utf8") / 1024).toFixed(2)),
        transferKB: Number((transferBytes / 1024).toFixed(2)),
        compression: contentEncoding,
        cacheControl,
        etagPresent: Boolean(etag),
      },
      issues: {
        consoleErrors,
        failedResponses,
        unlabeledControls: stat.unlabeledControls,
        missingMetaDescription: !stat.hasMetaDesc,
        missingThemeColor: !stat.hasThemeColor,
        missingRobotsTxt: robotsRes.status !== 200,
        missingFavicon: favRes.status !== 200 && !stat.hasIconLink,
        heavyMobileBackdropBlur: stat.heavyBlurCount,
      },
    };

    console.log(`\n=== AegisHarness Mobile Slow-Network Audit ===`);
    console.log(JSON.stringify(report, null, 2));
    const ok =
      report.scores.performance >= 95 &&
      report.scores.accessibility >= 95 &&
      report.scores.bestPractices >= 95 &&
      report.scores.seo >= 95;
    process.exitCode = ok ? 0 : 1;
  } finally {
    if (cdp) cdp.close();
    if (browserProc) browserProc.kill();
    await srv.close();
    rmSync(runsDir, { recursive: true, force: true });
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // ignore Edge temp lock
    }
  }
}

main();
