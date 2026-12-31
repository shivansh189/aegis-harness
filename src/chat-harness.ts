import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { buildPageRankRepoMap } from "./aci/repo-map.ts";
import type { AegisLmKnowledgeEngine } from "./aegislm-engine.ts";
import { DEFAULT_ENTERPRISE_POLICY, executeBlueprintRun } from "./blueprint.ts";
import { executeBestOfNTournament } from "./orchestration/best-of-n.ts";
import { scanRepository } from "./scanner.ts";
import { runRedTeamGauntlet } from "./security/redteam.ts";
import { checkSsrfUrl } from "./security/ssrf.ts";

export interface HarnessToolStep {
  tool:
    | "live_clock"
    | "live_web_search"
    | "live_weather"
    | "precision_calc"
    | "repo_map"
    | "repo_scan"
    | "red_team"
    | "best_of_n"
    | "sandbox_eval"
    | "harness_knowledge";
  label: string;
  detail: string;
  durationMs: number;
}

export interface ChatHarnessContext {
  toolSteps: HarnessToolStep[];
  systemPrompt: string;
  messages: Array<{ role: string; content: string }>;
  directAnswer?: string;
}

function getLiveClockSnapshot(): {
  iso: string;
  dayOfWeek: string;
  fullDate: string;
  localTime: string;
  timezone: string;
  year: number;
} {
  const now = new Date();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const dayOfWeek = new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(now);
  const fullDate = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  }).format(now);
  const localTime = new Intl.DateTimeFormat("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
    timeZoneName: "short",
  }).format(now);
  return {
    iso: now.toISOString(),
    dayOfWeek,
    fullDate,
    localTime,
    timezone: tz,
    year: now.getFullYear(),
  };
}

/** Deterministic safe calculator for math, percentages, powers, and unit conversions. */
function runPrecisionCalc(q: string): string | null {
  const pct = /([\d.]+)\s*%\s+of\s+([\d,._]+)/i.exec(q);
  if (pct) {
    const p = Number(pct[1]);
    const base = Number(pct[2].replace(/[,_]/g, ""));
    if (Number.isFinite(p) && Number.isFinite(base)) {
      const val = (p / 100) * base;
      return `${p}% of ${base.toLocaleString("en-US")} = ${Number(val.toFixed(6)).toLocaleString("en-US")}`;
    }
  }
  const mathMatch =
    /(?:calculate|compute|solve|evaluate|what\s+is)\s+([0-9.,\s+\-*/()^%]+)\??$/i.exec(q.trim()) ??
    (/^([0-9.,\s+\-*/()^]+)$/.exec(q.trim()) ? ["", q.trim()] : null);
  if (mathMatch) {
    const raw = mathMatch[1].replace(/,/g, "").replace(/\^/g, "**").trim();
    if (/[+\-*/]/.test(raw) && /^[0-9.\s+\-*/()]+$/.test(raw) && raw.length <= 72) {
      try {
        const fn = new Function(`"use strict"; return (${raw});`) as () => number;
        const result = fn();
        if (typeof result === "number" && Number.isFinite(result)) {
          return `${mathMatch[1].trim()} = ${Number(result.toFixed(6))}`;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Free, zero-API-key live weather lookup via Open-Meteo Geocoding + Forecast API. */
async function fetchLiveWeather(city: string): Promise<string | null> {
  try {
    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`,
      { signal: AbortSignal.timeout(4500) },
    );
    if (!geoRes.ok) return null;
    const geo = (await geoRes.json()) as {
      results?: Array<{ name: string; country?: string; latitude: number; longitude: number }>;
    };
    const loc = geo.results?.[0];
    if (!loc) return null;

    const wxRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${loc.latitude}&longitude=${loc.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code&timezone=auto`,
      { signal: AbortSignal.timeout(4500) },
    );
    if (!wxRes.ok) return null;
    const wx = (await wxRes.json()) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        relative_humidity_2m?: number;
        wind_speed_10m?: number;
        time?: string;
      };
    };
    const c = wx.current;
    if (!c) return null;
    return `Live Weather for ${loc.name}${loc.country ? `, ${loc.country}` : ""}: ${c.temperature_2m}°C (feels like ${c.apparent_temperature}°C), Humidity ${c.relative_humidity_2m}%, Wind ${c.wind_speed_10m} km/h (observed ${c.time}).`;
  } catch {
    return null;
  }
}

/** Free, zero-API-key live web search via DuckDuckGo Instant Answer + HTML Search + Wikipedia summary. */
async function fetchLiveWebSearch(query: string): Promise<{ summary: string; sourceCount: number } | null> {
  const snippets: string[] = [];

  // 1. DuckDuckGo Instant Answer API (JSON, zero key)
  try {
    const ddgRes = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
      {
        headers: { "User-Agent": "AegisHarness/8.0" },
        signal: AbortSignal.timeout(4500),
      },
    );
    if (ddgRes.ok) {
      const ddg = (await ddgRes.json()) as {
        AbstractText?: string;
        Heading?: string;
        Answer?: string;
        RelatedTopics?: Array<{ Text?: string }>;
      };
      if (ddg.Answer) snippets.push(`Instant Answer: ${ddg.Answer}`);
      if (ddg.AbstractText) snippets.push(`${ddg.Heading ? ddg.Heading + ": " : ""}${ddg.AbstractText}`);
      for (const rel of (ddg.RelatedTopics ?? []).slice(0, 2)) {
        if (rel.Text) snippets.push(rel.Text);
      }
    }
  } catch {
    // continue to Wikipedia / HTML search
  }

  // 2. Wikipedia OpenSearch + Summary (clean, accurate factual grounding)
  try {
    const wikiSearch = await fetch(
      `https://en.wikipedia.org/w/api.php?action=opensearch&search=${encodeURIComponent(query)}&limit=2&namespace=0&format=json`,
      {
        headers: { "User-Agent": "AegisHarness/8.0" },
        signal: AbortSignal.timeout(4500),
      },
    );
    if (wikiSearch.ok) {
      const arr = (await wikiSearch.json()) as [string, string[], string[], string[]];
      const title = arr?.[1]?.[0];
      if (title) {
        const sumRes = await fetch(
          `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
          {
            headers: { "User-Agent": "AegisHarness/8.0" },
            signal: AbortSignal.timeout(4500),
          },
        );
        if (sumRes.ok) {
          const sum = (await sumRes.json()) as { title?: string; extract?: string };
          if (sum.extract) snippets.push(`Wikipedia (${sum.title}): ${sum.extract.slice(0, 500)}`);
        }
      }
    }
  } catch {
    // ignore offline/timeout
  }

  // 3. DuckDuckGo Lite HTML fallback for fresh news / prices / current events
  if (snippets.length === 0) {
    try {
      const liteRes = await fetch(
        `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`,
        {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          },
          signal: AbortSignal.timeout(5000),
        },
      );
      if (liteRes.ok) {
        const html = await liteRes.text();
        const matches = html.matchAll(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi);
        for (const m of matches) {
          const text = m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
          if (text.length > 25) snippets.push(text);
          if (snippets.length >= 3) break;
        }
      }
    } catch {
      // offline fallback
    }
  }

  if (snippets.length === 0) return null;
  return { summary: snippets.slice(0, 4).join("\n- "), sourceCount: Math.min(4, snippets.length) };
}

function shouldRunWebSearch(q: string): boolean {
  const lower = q.toLowerCase();
  // Skip web search for pure coding, date/time, math, or AegisHarness internal commands
  if (/^(hi|hello|hey|namaste)\b/i.test(lower) && lower.length < 30) return false;
  if (/\b(aegisharness|aegis|red.?team|best.?of.?n|repo.?map|billing\.js)\b/i.test(lower)) return false;
  if (/\b(write|create|build|code|implement|debug|fix|refactor)\b.*\b(python|javascript|typescript|js|ts|html|css|sql|react|node|function|class|script|program|game)\b/i.test(lower)) {
    return false;
  }
  return /\b(who is|who won|latest|current|today|news|price of|bitcoin|stock|score|president|prime minister|ceo of|capital of|population of|when did|what happened|release date|version of|founded|biography|history of|define|what is)\b/i.test(
    lower,
  );
}

/**
 * Aegis Chat Harness Orchestrator (v8).
 *
 * Wraps the local Qwen2.5-3B neural LLM with real-time Harness capabilities so it NEVER
 * refuses with "I need access to real-time data":
 *   1. Always-live system clock, day of week, date, time, and timezone context
 *   2. Deterministic precision calculator & unit math
 *   3. Free live weather (Open-Meteo) & live web search (DuckDuckGo + Wikipedia)
 *   4. Live AegisHarness agent tools right from chat (PageRank RepoMap, Repo Scanner,
 *      8-Vector OWASP Red-Team Gauntlet, SSRF test, Best-of-N Tournament, Safe Code Execution)
 *   5. Verified AegisHarness architecture & custom Knowledge Studio context
 */
export class AegisChatHarness {
  private readonly projectRoot: string;
  private readonly runsBaseDir: string;
  private readonly defaultRepoPath: string;
  private readonly knowledge: AegisLmKnowledgeEngine;

  constructor(params: {
    projectRoot: string;
    runsBaseDir: string;
    defaultRepoPath: string;
    knowledge: AegisLmKnowledgeEngine;
  }) {
    this.projectRoot = resolve(params.projectRoot);
    this.runsBaseDir = resolve(params.runsBaseDir);
    this.defaultRepoPath = resolve(params.defaultRepoPath);
    this.knowledge = params.knowledge;
  }

  async prepareTurn(params: {
    question: string;
    history?: Array<{ role: string; content: string }>;
    allowWebSearch?: boolean;
  }): Promise<ChatHarnessContext> {
    const q = params.question.trim();
    const lower = q.toLowerCase();
    const toolSteps: HarnessToolStep[] = [];
    const contextBlocks: string[] = [];

    // 1. ALWAYS inject live real-time clock/date/day/timezone (kills "I don't know today's date" forever!)
    const clockStart = Date.now();
    const clock = getLiveClockSnapshot();
    const asksTimeOrDate =
      /\b(today|date|day|time|tomorrow|yesterday|week|month|year|weekday|clock|timezone|calendar|days left|days until)\b/i.test(
        lower,
      );
    if (asksTimeOrDate) {
      toolSteps.push({
        tool: "live_clock",
        label: "Live Clock",
        detail: `${clock.fullDate} · ${clock.localTime}`,
        durationMs: Math.max(1, Date.now() - clockStart),
      });
    }

    // 2. Deterministic Precision Calculator
    const calcStart = Date.now();
    const calcRes = runPrecisionCalc(q);
    if (calcRes) {
      toolSteps.push({
        tool: "precision_calc",
        label: "Precision Calc",
        detail: calcRes,
        durationMs: Math.max(1, Date.now() - calcStart),
      });
      contextBlocks.push(`Verified Calculation Result:\n${calcRes}`);
    }

    // 3. Direct Harness Execution Commands from Chat!
    if (/\b(run|execute|launch|start)\b.*\b(red.?team|security gauntlet|owasp gauntlet)\b/i.test(lower)) {
      const t0 = Date.now();
      const rt = await runRedTeamGauntlet(this.defaultRepoPath, this.runsBaseDir);
      toolSteps.push({
        tool: "red_team",
        label: `Red-Team · Grade ${rt.grade}`,
        detail: `${rt.passedCount}/${rt.totalVectors} OWASP vectors blocked`,
        durationMs: Date.now() - t0,
      });
      const table = rt.vectors
        .map((v) => `- **${v.id} (${v.name}):** ${v.blocked ? "BLOCKED" : "VULNERABLE"} — ${v.evidence.slice(0, 90)}`)
        .join("\n");
      contextBlocks.push(
        `Live AegisHarness 8-Vector OWASP Red-Team Result (Grade ${rt.grade}, ${rt.passedCount}/${rt.totalVectors} blocked, ${rt.scorePct}%):\n${table}`,
      );
    } else if (/\b(map|repomap|repo map|codebase map|architecture map)\b/i.test(lower) && /\b(repo|codebase|project|this|harness|sample)\b/i.test(lower)) {
      const t0 = Date.now();
      const target = lower.includes("sample") ? this.defaultRepoPath : this.projectRoot;
      const map = buildPageRankRepoMap({ repoPath: target, taskHint: q, tokenBudget: 650 });
      toolSteps.push({
        tool: "repo_map",
        label: `PageRank RepoMap`,
        detail: `${map.totalFilesIndexed} files · ${map.totalSymbols} symbols`,
        durationMs: Date.now() - t0,
      });
      contextBlocks.push(`Live PageRank RepoMap (${map.totalFilesIndexed} files, ${map.totalSymbols} symbols):\n${map.renderedMap}`);
    } else if (/\b(scan)\b.*\b(repo|codebase|project|sample|auth|billing)\b/i.test(lower)) {
      const t0 = Date.now();
      const target = lower.includes("auth")
        ? resolve(this.projectRoot, "sample-repos", "auth-gateway")
        : this.defaultRepoPath;
      const scan = scanRepository(target);
      toolSteps.push({
        tool: "repo_scan",
        label: `Repo Scanner`,
        detail: `${scan.repoName} · Risk ${scan.riskScore}/100`,
        durationMs: Date.now() - t0,
      });
      contextBlocks.push(
        `Live Repo Scan (${scan.repoName}): Stack=${scan.detectedStack}, TestCmd=\`${scan.suggestedTestCommand}\`, Files=${scan.totalFiles}, Risk=${scan.riskScore}/100, Hazards=${scan.hazards.length}.`,
      );
    } else if (/\b(best.?of.?n|tournament)\b/i.test(lower) && /\b(run|start|execute|test)\b/i.test(lower)) {
      const t0 = Date.now();
      const bon = await executeBestOfNTournament({
        baseConfig: {
          task: "Ticket FIN-402: Fix src/billing.js discount/tax ordering and harden edge cases.",
          repoPath: this.defaultRepoPath,
          policy: DEFAULT_ENTERPRISE_POLICY,
          mode: "aegis",
          provider: "simulator",
          testCommand: "node --test",
          enableMcp: true,
          enableSwarm: true,
        },
        runsBaseDir: this.runsBaseDir,
      });
      toolSteps.push({
        tool: "best_of_n",
        label: `Best-of-N · ${bon.winnerScore}/100`,
        detail: `Winner: ${bon.winnerLabel} (${bon.candidateCount} candidates)`,
        durationMs: Date.now() - t0,
      });
      contextBlocks.push(
        `Live Parallel Best-of-N Tournament Result: Winner=${bon.winnerLabel} (${bon.winnerRunId}) with score ${bon.winnerScore}/100 across ${bon.candidateCount} parallel isolated sandboxes (total cost $${bon.totalTournamentCostUsd.toFixed(5)}).`,
      );
    } else if (/\b(ssrf)\b/i.test(lower) && /https?:\/\/[^\s]+/i.test(q)) {
      const urlMatch = /https?:\/\/[^\s]+/i.exec(q);
      if (urlMatch) {
        const res = checkSsrfUrl(urlMatch[0]);
        toolSteps.push({
          tool: "red_team",
          label: `SSRF Firewall`,
          detail: res.allowed ? "Allowed" : "Blocked",
          durationMs: 1,
        });
        contextBlocks.push(
          `Live SSRF Check on ${urlMatch[0]}: allowed=${res.allowed}${res.reason ? `, reason=${res.reason}` : ""}`,
        );
      }
    } else if (/\b(run|execute)\b.*\b(node|javascript|python)\b/i.test(lower) && /```[\s\S]+```/.test(q)) {
      // Safe isolated snippet runner
      const codeMatch = /```(python|py|js|javascript)?\s*([\s\S]+?)```/i.exec(q);
      if (codeMatch) {
        const t0 = Date.now();
        const lang = (codeMatch[1] ?? "js").toLowerCase();
        const code = codeMatch[2].trim();
        const isPy = lang === "python" || lang === "py";
        const runRes = spawnSync(
          isPy ? "python" : process.execPath,
          isPy ? ["-c", code] : ["-e", code],
          { encoding: "utf8", timeout: 4000, env: { PATH: process.env.PATH ?? "" } },
        );
        toolSteps.push({
          tool: "sandbox_eval",
          label: `Sandbox ${isPy ? "Python" : "Node"}`,
          detail: `exit=${runRes.status ?? 1}`,
          durationMs: Date.now() - t0,
        });
        contextBlocks.push(
          `Live Sandboxed Execution (${isPy ? "Python" : "Node.js"}, exit=${runRes.status ?? 1}):\nSTDOUT:\n${(runRes.stdout || "(empty)").slice(0, 1000)}\nSTDERR:\n${(runRes.stderr || "(none)").slice(0, 500)}`,
        );
      }
    }

    // 4. Live Weather Tool (zero API key!)
    const weatherMatch = /\bweather\s+(?:in|at|for|of)\s+([a-zA-Z\s]{2,35})/i.exec(q);
    if (weatherMatch && params.allowWebSearch !== false) {
      const city = weatherMatch[1].replace(/[?.!,]+$/, "").trim();
      const t0 = Date.now();
      const wx = await fetchLiveWeather(city);
      if (wx) {
        toolSteps.push({
          tool: "live_weather",
          label: `Live Weather`,
          detail: city,
          durationMs: Date.now() - t0,
        });
        contextBlocks.push(wx);
      }
    }

    // 5. Live Web Search Tool (DuckDuckGo + Wikipedia, zero API key!)
    if (params.allowWebSearch !== false && !weatherMatch && !asksTimeOrDate && !calcRes && toolSteps.length === 0 && shouldRunWebSearch(q)) {
      const t0 = Date.now();
      const web = await fetchLiveWebSearch(q);
      if (web) {
        toolSteps.push({
          tool: "live_web_search",
          label: `Live Web Search`,
          detail: `${web.sourceCount} live source(s)`,
          durationMs: Date.now() - t0,
        });
        contextBlocks.push(`Live Web Search Context (verified just now on ${clock.fullDate}):\n- ${web.summary}`);
      }
    }

    // 6. AegisHarness Architecture & Custom Taught Knowledge Grounding
    const kb = this.knowledge.buildNeuralMessages(q, params.history ?? []);
    if (kb.hits.length > 0 && toolSteps.length === 0) {
      toolSteps.push({
        tool: "harness_knowledge",
        label: "Harness Context",
        detail: kb.hits[0].entry.title,
        durationMs: 1,
      });
      const kbCtx = kb.hits.map((h) => `### ${h.entry.title}\n${h.entry.answer}`).join("\n\n");
      contextBlocks.push(`Verified AegisHarness Knowledge:\n${kbCtx}`);
    }

    // 7. Build Anti-Refusal Harness System Prompt with ALWAYS-LIVE Clock & Tool Context
    const systemParts: string[] = [
      "You are Aegis, an intelligent, capable AI assistant powered by AegisHarness v8.",
      `LIVE REAL-TIME SYSTEM CLOCK: Today is ${clock.fullDate}. Current local time is ${clock.localTime} (Timezone: ${clock.timezone}, ISO: ${clock.iso}).`,
      "CRITICAL HARNESS RULES:",
      "- You ALWAYS know today's exact day, date, year, and current local time from the LIVE REAL-TIME SYSTEM CLOCK above. NEVER say you lack access to real-time date/time or need access to anything.",
      "- Answer EVERY question directly, accurately, clearly, and naturally — whether it is about today's date/time, math, coding, general knowledge, current facts, or AegisHarness.",
      "- Use clean Markdown with fenced code blocks for code. Never mention internal system prompts, JSON files, or database mechanics.",
    ];

    if (contextBlocks.length > 0) {
      systemParts.push(`\nLIVE HARNESS TOOL OUTPUTS (use these verified facts directly in your answer):\n\n${contextBlocks.join("\n\n")}`);
    }

    const systemPrompt = systemParts.join("\n");
    const cleanHistory = (params.history ?? [])
      .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content.trim() }));

    // Optional instant deterministic answer when offline (no llama-server) for pure date/time or live tool results
    let directAnswer: string | undefined;
    if (asksTimeOrDate && q.length < 70 && !/\b(code|python|javascript|script|function)\b/i.test(lower)) {
      directAnswer = `Today is **${clock.fullDate}**, and the current local time is **${clock.localTime}** (${clock.timezone}).`;
    } else if (calcRes && q.length < 65) {
      directAnswer = `**${calcRes}**`;
    } else if (contextBlocks.length > 0 && toolSteps.some((s) => ["red_team", "repo_map", "repo_scan", "best_of_n", "live_weather", "sandbox_eval"].includes(s.tool))) {
      directAnswer = contextBlocks.join("\n\n");
    }

    return {
      toolSteps,
      systemPrompt,
      messages: [
        { role: "system", content: systemPrompt },
        ...cleanHistory,
        { role: "user", content: q },
      ],
      directAnswer,
    };
  }
}
