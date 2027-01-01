import { execSync, spawnSync } from "node:child_process";
import type { SandboxBackendKind } from "../types.ts";

export interface BackendExecOptions {
  command: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
}

export interface BackendExecOutput {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface SandboxExecutionBackend {
  readonly kind: "worktree" | "docker";
  isAvailable(): boolean;
  exec(opts: BackendExecOptions): BackendExecOutput;
  describe(): Record<string, unknown>;
}

/**
 * Local Isolated Git-Worktree Process Backend (zero-dependency default on Windows/macOS/Linux).
 */
export class WorktreeProcessBackend implements SandboxExecutionBackend {
  readonly kind = "worktree" as const;

  isAvailable(): boolean {
    return true;
  }

  exec(opts: BackendExecOptions): BackendExecOutput {
    try {
      const stdout = execSync(opts.command, {
        cwd: opts.cwd,
        encoding: "utf8",
        timeout: opts.timeoutMs,
        env: opts.env,
        stdio: ["ignore", "pipe", "pipe"],
      });
      return { exitCode: 0, stdout, stderr: "" };
    } catch (err) {
      const e = err as { status?: number; stdout?: string; stderr?: string; message?: string };
      return {
        exitCode: typeof e.status === "number" ? e.status : 1,
        stdout: String(e.stdout ?? ""),
        stderr: String(e.stderr ?? e.message ?? "Command failed"),
      };
    }
  }

  describe(): Record<string, unknown> {
    return {
      kind: this.kind,
      isolation: "isolated_git_worktree + scrubbed_env + policy_firewall",
    };
  }
}

export interface DockerHardeningOptions {
  image: string;
  memoryLimit: string;
  cpuLimit: string;
  pidsLimit: number;
  disableNetwork: boolean;
}

/**
 * Hardened Ephemeral Docker Container Backend for VPC / Production Enterprise Deployments.
 *
 * Enforces:
 * - `--network=none` (zero direct internet egress; all external calls go through Host Blind Proxy)
 * - `--cap-drop=ALL` & `--security-opt=no-new-privileges`
 * - `--pids-limit`, `--memory`, `--cpus` (anti-fork-bomb & anti-cryptominer limits)
 * - Zero host secret environment variables passed into the container
 */
export class DockerContainerBackend implements SandboxExecutionBackend {
  readonly kind = "docker" as const;
  readonly options: DockerHardeningOptions;
  private cachedAvailability: boolean | null = null;

  constructor(options?: Partial<DockerHardeningOptions>) {
    this.options = {
      image: options?.image ?? "node:22-alpine",
      memoryLimit: options?.memoryLimit ?? "512m",
      cpuLimit: options?.cpuLimit ?? "1.0",
      pidsLimit: options?.pidsLimit ?? 128,
      disableNetwork: options?.disableNetwork ?? true,
    };
  }

  isAvailable(): boolean {
    if (this.cachedAvailability !== null) return this.cachedAvailability;
    const probe = spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"], {
      encoding: "utf8",
      timeout: 3000,
    });
    if (probe.status !== 0 || !probe.stdout.trim()) {
      this.cachedAvailability = false;
      return false;
    }
    // Verify the sandbox image is already cached locally so auto-detection never stalls pulling over the network
    const imgProbe = spawnSync("docker", ["image", "inspect", this.options.image], {
      encoding: "utf8",
      timeout: 3000,
    });
    this.cachedAvailability = imgProbe.status === 0;
    return this.cachedAvailability;
  }

  buildDockerArgs(cwd: string, command: string): string[] {
    const args = [
      "run",
      "--rm",
      "--cap-drop=ALL",
      "--security-opt=no-new-privileges",
      `--memory=${this.options.memoryLimit}`,
      `--cpus=${this.options.cpuLimit}`,
      `--pids-limit=${this.options.pidsLimit}`,
      "-e",
      "AEGIS_SANDBOX=1",
      "-e",
      "AEGIS_SECRET_POLICY=BLIND_CREDENTIAL_PROXY_ONLY",
      "-v",
      `${cwd}:/workspace`,
      "-w",
      "/workspace",
    ];
    if (this.options.disableNetwork) {
      args.push("--network=none");
    }
    args.push(this.options.image, "sh", "-lc", command);
    return args;
  }

  exec(opts: BackendExecOptions): BackendExecOutput {
    const args = this.buildDockerArgs(opts.cwd, opts.command);
    const res = spawnSync("docker", args, {
      encoding: "utf8",
      timeout: opts.timeoutMs,
    });
    return {
      exitCode: typeof res.status === "number" ? res.status : 1,
      stdout: res.stdout ?? "",
      stderr: res.stderr ?? (res.error ? String(res.error) : ""),
    };
  }

  describe(): Record<string, unknown> {
    return {
      kind: this.kind,
      image: this.options.image,
      network: this.options.disableNetwork ? "none" : "bridge",
      memoryLimit: this.options.memoryLimit,
      cpuLimit: this.options.cpuLimit,
      pidsLimit: this.options.pidsLimit,
      capabilities: "ALL_DROPPED + no-new-privileges",
      available: this.isAvailable(),
    };
  }
}

export function selectSandboxBackend(
  requested: SandboxBackendKind = "auto",
  dockerImage?: string,
): { backend: SandboxExecutionBackend; fallbackReason?: string } {
  const envOverride = (process.env.AEGIS_SANDBOX_BACKEND ?? "").trim().toLowerCase();
  const effectiveRequested: SandboxBackendKind =
    requested === "auto" && (envOverride === "worktree" || envOverride === "docker")
      ? (envOverride as SandboxBackendKind)
      : requested;

  if (effectiveRequested === "worktree") {
    return { backend: new WorktreeProcessBackend() };
  }

  const docker = new DockerContainerBackend({ image: dockerImage });

  if (effectiveRequested === "docker") {
    if (docker.isAvailable()) {
      return { backend: docker };
    }
    return {
      backend: new WorktreeProcessBackend(),
      fallbackReason: `Docker daemon or cached image "${docker.options.image}" unavailable on host; safely fell back to isolated Git worktree backend.`,
    };
  }

  if (effectiveRequested === "auto" && docker.isAvailable()) {
    return { backend: docker };
  }

  return {
    backend: new WorktreeProcessBackend(),
    fallbackReason:
      effectiveRequested === "auto"
        ? "Docker daemon or cached sandbox image not detected; using isolated Git worktree backend."
        : undefined,
  };
}
