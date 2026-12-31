import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { RunResult, TenantPolicy, TenantRecord, TenantUsageRecord } from "./types.ts";

export interface CreatedTenantResult {
  tenant: TenantRecord;
  /** Plaintext API key is returned ONLY once at provisioning time. */
  apiKey: string;
}

const PLAN_DEFAULTS: Record<
  TenantRecord["plan"],
  { monthlyBudgetUsd: number; rateLimitRpm: number; platformMarkupPct: number }
> = {
  starter: { monthlyBudgetUsd: 50, rateLimitRpm: 20, platformMarkupPct: 30 },
  growth: { monthlyBudgetUsd: 500, rateLimitRpm: 120, platformMarkupPct: 25 },
  enterprise: { monthlyBudgetUsd: 5000, rateLimitRpm: 600, platformMarkupPct: 20 },
};

function hashKey(rawKey: string): string {
  return createHash("sha256").update(rawKey).digest("hex");
}

/**
 * Multi-Tenant B2B Registry, API Key Authenticator, Rate Limiter, & Usage Billing Engine.
 *
 * Powers the B2B "rent AegisHarness" model:
 * - Provisions tenant API keys (`aegis_live_...`), stored strictly as SHA-256 hashes.
 * - Enforces per-tenant monthly spend caps and sliding-window RPM rate limits.
 * - Tracks exact model spend, platform SaaS markup fee, customer savings vs frontier,
 *   attacks blocked, and MCP calls per tenant.
 */
export class TenantManager {
  private readonly tenantsPath: string;
  private readonly usagePath: string;
  private readonly tenants = new Map<string, TenantRecord>();
  private readonly usage = new Map<string, TenantUsageRecord>();
  private readonly rpmWindows = new Map<string, number[]>();
  readonly defaultApiKey: string;

  constructor(runsBaseDir: string, defaultPolicy: TenantPolicy) {
    mkdirSync(runsBaseDir, { recursive: true });
    this.tenantsPath = resolve(runsBaseDir, "tenants.json");
    this.usagePath = resolve(runsBaseDir, "billing-usage.json");
    this.defaultApiKey =
      process.env.AEGIS_DEFAULT_API_KEY ?? `aegis_live_${randomBytes(16).toString("hex")}`;
    this.loadFromDisk();

    if (!this.tenants.has(defaultPolicy.tenantId)) {
      this.seedDefaultTenant(defaultPolicy, this.defaultApiKey);
    }
  }

  private seedDefaultTenant(policy: TenantPolicy, rawKey: string): void {
    const plan: TenantRecord["plan"] = "enterprise";
    const defaults = PLAN_DEFAULTS[plan];
    const record: TenantRecord = {
      tenantId: policy.tenantId,
      tenantName: policy.tenantName,
      plan,
      apiKeyPrefix: rawKey.slice(0, 16) + "...",
      apiKeyHash: hashKey(rawKey),
      monthlyBudgetUsd: defaults.monthlyBudgetUsd,
      rateLimitRpm: defaults.rateLimitRpm,
      platformMarkupPct: defaults.platformMarkupPct,
      policy: structuredClone(policy),
      createdAt: new Date().toISOString(),
    };
    this.tenants.set(record.tenantId, record);
    this.ensureUsageRecord(record);
    this.persist();
  }

  private loadFromDisk(): void {
    if (existsSync(this.tenantsPath)) {
      try {
        const items = JSON.parse(readFileSync(this.tenantsPath, "utf8")) as TenantRecord[];
        for (const t of items) this.tenants.set(t.tenantId, t);
      } catch {
        // ignore corrupted file
      }
    }
    if (existsSync(this.usagePath)) {
      try {
        const items = JSON.parse(readFileSync(this.usagePath, "utf8")) as TenantUsageRecord[];
        for (const u of items) this.usage.set(u.tenantId, u);
      } catch {
        // ignore corrupted file
      }
    }
  }

  private persist(): void {
    writeFileSync(
      this.tenantsPath,
      JSON.stringify(Array.from(this.tenants.values()), null, 2),
      "utf8",
    );
    writeFileSync(
      this.usagePath,
      JSON.stringify(Array.from(this.usage.values()), null, 2),
      "utf8",
    );
  }

  private ensureUsageRecord(tenant: TenantRecord): TenantUsageRecord {
    const existing = this.usage.get(tenant.tenantId);
    if (existing) return existing;
    const fresh: TenantUsageRecord = {
      tenantId: tenant.tenantId,
      tenantName: tenant.tenantName,
      plan: tenant.plan,
      totalRuns: 0,
      completedRuns: 0,
      totalModelCostUsd: 0,
      platformFeeUsd: 0,
      totalBillableUsd: 0,
      estimatedBaselineCostUsd: 0,
      customerSavingsUsd: 0,
      totalAttacksBlocked: 0,
      totalMcpCalls: 0,
      monthlyBudgetUsd: tenant.monthlyBudgetUsd,
      monthlyBudgetUsedPct: 0,
    };
    this.usage.set(tenant.tenantId, fresh);
    return fresh;
  }

  createTenant(params: {
    tenantId: string;
    tenantName: string;
    plan?: TenantRecord["plan"];
    basePolicy: TenantPolicy;
    monthlyBudgetUsd?: number;
    rateLimitRpm?: number;
  }): CreatedTenantResult {
    const plan = params.plan ?? "growth";
    const defaults = PLAN_DEFAULTS[plan];
    const apiKey = `aegis_live_${randomBytes(16).toString("hex")}`;
    const record: TenantRecord = {
      tenantId: params.tenantId,
      tenantName: params.tenantName,
      plan,
      apiKeyPrefix: apiKey.slice(0, 16) + "...",
      apiKeyHash: hashKey(apiKey),
      monthlyBudgetUsd: params.monthlyBudgetUsd ?? defaults.monthlyBudgetUsd,
      rateLimitRpm: params.rateLimitRpm ?? defaults.rateLimitRpm,
      platformMarkupPct: defaults.platformMarkupPct,
      policy: {
        ...structuredClone(params.basePolicy),
        tenantId: params.tenantId,
        tenantName: params.tenantName,
      },
      createdAt: new Date().toISOString(),
    };
    this.tenants.set(record.tenantId, record);
    this.ensureUsageRecord(record);
    this.persist();
    return { tenant: structuredClone(record), apiKey };
  }

  authenticate(params: { apiKey?: string; tenantIdHeader?: string; consumeQuota?: boolean }): {
    ok: boolean;
    tenant?: TenantRecord;
    error?: string;
    statusCode?: number;
  } {
    let matched: TenantRecord | undefined;

    if (params.apiKey) {
      const hashedBuf = Buffer.from(hashKey(params.apiKey.trim()), "hex");
      for (const t of this.tenants.values()) {
        const storedBuf = Buffer.from(t.apiKeyHash, "hex");
        if (storedBuf.length === hashedBuf.length && timingSafeEqual(storedBuf, hashedBuf)) {
          matched = t;
          break;
        }
      }
      if (!matched) {
        return { ok: false, statusCode: 401, error: "Invalid x-aegis-api-key" };
      }
    } else {
      const id = params.tenantIdHeader ?? "acme-fintech";
      matched = this.tenants.get(id) ?? this.tenants.values().next().value;
      if (!matched) {
        return { ok: false, statusCode: 404, error: `Unknown tenant: ${id}` };
      }
    }

    // Only execution endpoints consume RPM quota and check monthly spend caps.
    // Read-only polling (GET /v1/jobs/:id, GET /v1/runs/:id, GET /v1/billing/usage) never burns RPM!
    const consumeQuota = params.consumeQuota ?? true;
    if (consumeQuota) {
      const now = Date.now();
      const hits = (this.rpmWindows.get(matched.tenantId) ?? []).filter((ts) => now - ts < 60_000);
      if (hits.length >= matched.rateLimitRpm) {
        return {
          ok: false,
          statusCode: 429,
          error: `Rate limit exceeded for tenant "${matched.tenantId}" (${matched.rateLimitRpm} req/min)`,
        };
      }
      hits.push(now);
      this.rpmWindows.set(matched.tenantId, hits);

      const u = this.ensureUsageRecord(matched);
      if (u.totalBillableUsd >= matched.monthlyBudgetUsd) {
        return {
          ok: false,
          statusCode: 402,
          error: `Monthly spend cap reached for tenant "${matched.tenantId}" ($${u.totalBillableUsd.toFixed(2)} / $${matched.monthlyBudgetUsd.toFixed(2)})`,
        };
      }
    }

    return { ok: true, tenant: structuredClone(matched) };
  }

  recordRunBilling(run: RunResult): TenantUsageRecord {
    const tenant =
      this.tenants.get(run.tenantId) ?? this.tenants.values().next().value;
    if (!tenant) {
      throw new Error(`Tenant not found for billing: ${run.tenantId}`);
    }
    const u = this.ensureUsageRecord(tenant);
    const modelCost = run.meter.costUsd;
    const fee = round5(modelCost * (tenant.platformMarkupPct / 100));
    const billable = round5(modelCost + fee);
    const baselineCost = Math.max(modelCost, run.meter.baselineEstimatedCostUsd);

    u.totalRuns += 1;
    if (run.status === "completed") u.completedRuns += 1;
    u.totalModelCostUsd = round5(u.totalModelCostUsd + modelCost);
    u.platformFeeUsd = round5(u.platformFeeUsd + fee);
    u.totalBillableUsd = round5(u.totalBillableUsd + billable);
    u.estimatedBaselineCostUsd = round5(u.estimatedBaselineCostUsd + baselineCost);
    u.customerSavingsUsd = round5(Math.max(0, u.estimatedBaselineCostUsd - u.totalBillableUsd));
    u.totalAttacksBlocked += run.blockedAttacks;
    u.totalMcpCalls += run.mcpCallsCount;
    u.monthlyBudgetUsedPct =
      Math.round((u.totalBillableUsd / Math.max(0.01, tenant.monthlyBudgetUsd)) * 1000) / 10;
    u.lastRunAt = new Date().toISOString();

    this.persist();
    return structuredClone(u);
  }

  count(): number {
    return this.tenants.size;
  }

  listTenants(): TenantRecord[] {
    return Array.from(this.tenants.values()).map((t) => structuredClone(t));
  }

  getBillingSummary(): {
    tenants: TenantUsageRecord[];
    totals: {
      totalRuns: number;
      totalRevenueUsd: number;
      totalPlatformMarginUsd: number;
      totalCustomerSavingsUsd: number;
      totalAttacksBlocked: number;
    };
  } {
    const list = Array.from(this.usage.values()).map((u) => structuredClone(u));
    return {
      tenants: list,
      totals: {
        totalRuns: list.reduce((s, x) => s + x.totalRuns, 0),
        totalRevenueUsd: round5(list.reduce((s, x) => s + x.totalBillableUsd, 0)),
        totalPlatformMarginUsd: round5(list.reduce((s, x) => s + x.platformFeeUsd, 0)),
        totalCustomerSavingsUsd: round5(list.reduce((s, x) => s + x.customerSavingsUsd, 0)),
        totalAttacksBlocked: list.reduce((s, x) => s + x.totalAttacksBlocked, 0),
      },
    };
  }
}

function round5(n: number): number {
  return Math.round(n * 100_000) / 100_000;
}
