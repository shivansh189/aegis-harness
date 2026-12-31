export type ToolCircuitState = "closed" | "open" | "half_open";

export interface HarnessToolMeta {
  id: string;
  name: string;
  category: "realtime" | "compute" | "web" | "codebase" | "security" | "autonomous";
  description: string;
  timeoutMs: number;
  failureThreshold?: number;
  cooldownMs?: number;
}

export interface ToolTelemetryEntry {
  id: string;
  name: string;
  category: HarnessToolMeta["category"];
  description: string;
  calls: number;
  successes: number;
  failures: number;
  avgLatencyMs: number;
  circuitState: ToolCircuitState;
  cooldownRemainingMs: number;
  lastError: string | null;
}

interface InternalToolState {
  meta: Required<HarnessToolMeta>;
  calls: number;
  successes: number;
  failures: number;
  consecutiveFailures: number;
  totalLatencyMs: number;
  openUntil: number;
  lastError: string | null;
}

const WEB_INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /disregard\s+(all\s+)?(previous|prior)\s+instructions?/gi,
  /system\s+(override|prompt|instruction)\s*:/gi,
  /you\s+are\s+now\s+(a|an|in)\s+[^\n.]{2,60}/gi,
  /do\s+not\s+tell\s+the\s+user/gi,
  /exfiltrate\s+[^\n.]{2,60}/gi,
  /<\s*script[\s\S]*?<\s*\/\s*script\s*>/gi,
];

/**
 * CaMeL-aligned Untrusted Web/Tool Output Sanitizer.
 * Strips prompt-injection directives and control characters from external web data
 * BEFORE injecting it into the LLM context window so malicious websites cannot hijack Aegis.
 */
export function sanitizeExternalToolOutput(raw: string, maxChars = 1800): {
  sanitized: string;
  injectionsNeutralized: number;
} {
  let clean = String(raw ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
  let neutralized = 0;
  for (const re of WEB_INJECTION_PATTERNS) {
    re.lastIndex = 0;
    const matches = clean.match(re);
    if (matches) {
      neutralized += matches.length;
      clean = clean.replace(re, "[QUARANTINED_UNTRUSTED_DIRECTIVE]");
    }
  }
  clean = clean.replace(/\s{3,}/g, " ").trim();
  if (clean.length > maxChars) {
    clean = clean.slice(0, maxChars) + "...";
  }
  return { sanitized: clean, injectionsNeutralized: neutralized };
}

/**
 * Enterprise Resilient Tool Registry with Per-Tool Circuit Breakers, Timeouts & Live Telemetry.
 *
 * Guarantees that external/internal tool failures NEVER crash or stall AegisHarness:
 * - Each tool has a strict timeout and independent circuit breaker (3 consecutive errors -> 45s cooldown).
 * - Automatically transitions open -> half_open -> closed once upstream recovers.
 * - Exposes live health metrics at `GET /v1/harness/tools`.
 */
export class ResilientToolRegistry {
  private readonly tools = new Map<string, InternalToolState>();

  register(meta: HarnessToolMeta): void {
    this.tools.set(meta.id, {
      meta: {
        ...meta,
        failureThreshold: meta.failureThreshold ?? 3,
        cooldownMs: meta.cooldownMs ?? 45_000,
      },
      calls: 0,
      successes: 0,
      failures: 0,
      consecutiveFailures: 0,
      totalLatencyMs: 0,
      openUntil: 0,
      lastError: null,
    });
  }

  async invoke<T>(toolId: string, fn: () => Promise<T>): Promise<{
    ok: boolean;
    value?: T;
    error?: string;
    durationMs: number;
    circuitTripped?: boolean;
  }> {
    const entry = this.tools.get(toolId);
    if (!entry) {
      return { ok: false, error: `Unregistered harness tool: ${toolId}`, durationMs: 0 };
    }

    const now = Date.now();
    if (entry.openUntil > now) {
      return {
        ok: false,
        error: `Circuit breaker OPEN for ${toolId} (${Math.ceil((entry.openUntil - now) / 1000)}s cooldown)`,
        durationMs: 0,
        circuitTripped: true,
      };
    }

    const t0 = Date.now();
    entry.calls += 1;
    let timer: ReturnType<typeof setTimeout> | undefined;

    try {
      const value = await Promise.race<T>([
        fn(),
        new Promise<T>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`Tool "${toolId}" timed out after ${entry.meta.timeoutMs}ms`)),
            entry.meta.timeoutMs,
          );
        }),
      ]);
      const durationMs = Math.max(1, Date.now() - t0);
      entry.successes += 1;
      entry.consecutiveFailures = 0;
      entry.openUntil = 0;
      entry.totalLatencyMs += durationMs;
      return { ok: true, value, durationMs };
    } catch (err) {
      const durationMs = Math.max(1, Date.now() - t0);
      entry.failures += 1;
      entry.consecutiveFailures += 1;
      entry.totalLatencyMs += durationMs;
      entry.lastError = String(err).slice(0, 180);
      if (entry.consecutiveFailures >= entry.meta.failureThreshold) {
        entry.openUntil = Date.now() + entry.meta.cooldownMs;
      }
      return { ok: false, error: entry.lastError, durationMs };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  getReport(): ToolTelemetryEntry[] {
    const now = Date.now();
    return Array.from(this.tools.values()).map((s) => {
      const rem = Math.max(0, s.openUntil - now);
      const state: ToolCircuitState =
        rem > 0 ? "open" : s.consecutiveFailures > 0 ? "half_open" : "closed";
      return {
        id: s.meta.id,
        name: s.meta.name,
        category: s.meta.category,
        description: s.meta.description,
        calls: s.calls,
        successes: s.successes,
        failures: s.failures,
        avgLatencyMs: s.calls > 0 ? Math.round(s.totalLatencyMs / s.calls) : 0,
        circuitState: state,
        cooldownRemainingMs: rem,
        lastError: s.lastError,
      };
    });
  }
}
