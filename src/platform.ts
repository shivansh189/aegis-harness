import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface FeatureFlags {
  enableSwarm: boolean;
  enableAdversarialVerifier: boolean;
  enableBrotliCompression: boolean;
  enableSsrfProtection: boolean;
  enableIdempotency: boolean;
  enableBanditOptimizer: boolean;
}

export const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  enableSwarm: true,
  enableAdversarialVerifier: true,
  enableBrotliCompression: true,
  enableSsrfProtection: true,
  enableIdempotency: true,
  enableBanditOptimizer: true,
};

/**
 * Persistent Runtime Feature Flags Store (toggle capabilities live without restarting).
 */
export class FeatureFlagStore {
  private readonly storePath: string;
  private flags: FeatureFlags;

  constructor(runsBaseDir: string) {
    mkdirSync(runsBaseDir, { recursive: true });
    this.storePath = resolve(runsBaseDir, "feature-flags.json");
    this.flags = { ...DEFAULT_FEATURE_FLAGS };
    this.load();
  }

  private load(): void {
    if (!existsSync(this.storePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storePath, "utf8")) as Partial<FeatureFlags>;
      this.flags = { ...DEFAULT_FEATURE_FLAGS, ...parsed };
    } catch {
      // keep defaults
    }
  }

  getAll(): FeatureFlags {
    return { ...this.flags };
  }

  update(patch: Partial<FeatureFlags>): FeatureFlags {
    for (const key of Object.keys(DEFAULT_FEATURE_FLAGS) as Array<keyof FeatureFlags>) {
      if (typeof patch[key] === "boolean") {
        this.flags[key] = patch[key]!;
      }
    }
    writeFileSync(this.storePath, JSON.stringify(this.flags, null, 2), "utf8");
    return this.getAll();
  }
}

export interface BackupSnapshotInfo {
  backupId: string;
  createdAt: string;
  backupPath: string;
  filesBackedUp: string[];
  retainedSnapshots: number;
}

const BACKUP_TARGET_FILES = [
  "tenants.json",
  "billing-usage.json",
  "approvals.json",
  "runs-index.json",
  "fleet-jobs.json",
  "distilled-rules.json",
  "router-telemetry.json",
  "feature-flags.json",
  "secret-vault.enc.json",
];

/**
 * Automated Control-Plane State Backup & Old Snapshot Retention Archiver.
 */
export class BackupArchiveManager {
  private readonly runsBaseDir: string;
  private readonly backupsDir: string;
  private readonly maxRetained: number;
  private cachedBackups: string[] | null = null;

  constructor(runsBaseDir: string, maxRetained = 10) {
    this.runsBaseDir = resolve(runsBaseDir);
    this.backupsDir = resolve(runsBaseDir, "backups");
    this.maxRetained = Math.max(1, maxRetained);
    mkdirSync(this.backupsDir, { recursive: true });
  }

  createBackup(): BackupSnapshotInfo {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backupId = `bkp_${stamp}`;
    const destDir = join(this.backupsDir, backupId);
    mkdirSync(destDir, { recursive: true });

    const filesBackedUp: string[] = [];
    for (const name of BACKUP_TARGET_FILES) {
      const src = join(this.runsBaseDir, name);
      if (existsSync(src)) {
        cpSync(src, join(destDir, name));
        filesBackedUp.push(name);
      }
    }

    // Refresh cache and prune older snapshots beyond retention cap
    this.cachedBackups = null;
    const allDirs = this.listBackups();
    while (allDirs.length > this.maxRetained) {
      const oldest = allDirs.pop()!;
      rmSync(join(this.backupsDir, oldest), { recursive: true, force: true });
    }
    this.cachedBackups = allDirs;

    return {
      backupId,
      createdAt: new Date().toISOString(),
      backupPath: destDir,
      filesBackedUp,
      retainedSnapshots: allDirs.length,
    };
  }

  listBackups(): string[] {
    if (this.cachedBackups !== null) return [...this.cachedBackups];
    if (!existsSync(this.backupsDir)) {
      this.cachedBackups = [];
      return [];
    }
    this.cachedBackups = readdirSync(this.backupsDir)
      .filter((d) => d.startsWith("bkp_"))
      .sort()
      .reverse();
    return [...this.cachedBackups];
  }
}

export interface PaginatedPage<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

export function paginateArray<T>(
  items: T[],
  pageParam: string | null,
  limitParam: string | null,
  defaultLimit = 20,
): PaginatedPage<T> {
  const page = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);
  const limit = Math.max(1, Math.min(100, Number.parseInt(limitParam ?? String(defaultLimit), 10) || defaultLimit));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const start = (page - 1) * limit;
  const slice = items.slice(start, start + limit);

  return {
    items: slice,
    pagination: {
      page,
      limit,
      total,
      totalPages,
      hasNext: page < totalPages,
      hasPrev: page > 1,
    },
  };
}
