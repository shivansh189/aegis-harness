import type { SignedAttestationBundle } from "../security/attestation.ts";
import type { EncryptedSecretVault } from "../security/vault.ts";
import type { FleetJob, RunResult } from "../types.ts";

export interface PublishPrRequest {
  repository: string; // e.g. "acme/billing-service"
  baseBranch?: string;
  job: FleetJob;
  run: RunResult;
  attestation: SignedAttestationBundle;
  vault?: EncryptedSecretVault;
  dryRun?: boolean;
}

export interface PublishPrResult {
  published: boolean;
  mode: "live_github" | "dry_run";
  endpoint: string;
  prUrl?: string;
  prNumber?: number;
  credentialSource: "aes256_vault" | "host_env" | "none_dry_run";
  prPayload: {
    title: string;
    head: string;
    base: string;
    body: string;
    draft: boolean;
  };
  attestationKeyId: string;
  error?: string;
}

/**
 * Host-Side Blind-Credential GitHub Pull Request Publisher.
 *
 * The agent inside the sandbox NEVER sees `GITHUB_TOKEN`. This host-side publisher
 * resolves `GITHUB_TOKEN` exclusively from the AES-256-GCM encrypted tenant vault
 * (or host env) and embeds an Ed25519 cryptographic attestation footer in the PR body.
 * Automatically operates in safe `dry_run` preview mode when no token is configured.
 */
export async function publishGitHubPullRequest(
  params: PublishPrRequest,
): Promise<PublishPrResult> {
  const repo = params.repository.trim();
  const endpoint = `https://api.github.com/repos/${repo}/pulls`;
  const branch = params.job.prDraft?.branchName ?? `aegis/${params.job.jobId}`;
  const title = params.job.prDraft?.title ?? `[AegisHarness] ${params.job.task.slice(0, 72)}`;

  const attestationFooter = [
    "",
    "---",
    "### Cryptographic Supply-Chain Attestation (Ed25519)",
    `- **Key ID:** \`${params.attestation.payload.keyId}\``,
    `- **Diff SHA-256:** \`${params.attestation.payload.diffSha256}\``,
    `- **Ledger Head Hash:** \`${params.attestation.payload.ledgerHeadHash}\``,
    `- **Ed25519 Signature:** \`${params.attestation.signatureBase64.slice(0, 44)}...\``,
    `- **Verify Offline:** \`node src/cli.ts verify-attestation aegis-attestation.json\``,
  ].join("\n");

  const body = (params.job.prDraft?.bodyMarkdown ?? params.run.summary) + attestationFooter;
  const prPayload = {
    title,
    head: branch,
    base: params.baseBranch ?? "main",
    body,
    draft: true,
  };

  // Resolve GITHUB_TOKEN strictly on host side (sandbox NEVER sees it)
  const vaultSecret = params.vault?.resolveForHostProxy(params.run.tenantId, "api.github.com");
  const envToken = process.env.GITHUB_TOKEN;
  const token = vaultSecret?.secretValue ?? (envToken ? `Bearer ${envToken}` : undefined);
  const credentialSource: PublishPrResult["credentialSource"] = vaultSecret
    ? "aes256_vault"
    : envToken
      ? "host_env"
      : "none_dry_run";

  if (params.dryRun || !token) {
    return {
      published: false,
      mode: "dry_run",
      endpoint,
      credentialSource,
      prPayload,
      attestationKeyId: params.attestation.payload.keyId,
    };
  }

  try {
    const authHeader = token.startsWith("Bearer ") || token.startsWith("token ")
      ? token
      : `Bearer ${token}`;
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/vnd.github+json",
        Authorization: authHeader,
        "User-Agent": "AegisHarness-v5",
      },
      body: JSON.stringify(prPayload),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      return {
        published: false,
        mode: "live_github",
        endpoint,
        credentialSource,
        prPayload,
        attestationKeyId: params.attestation.payload.keyId,
        error: `GitHub API error (${res.status}): ${await res.text()}`,
      };
    }

    const created = (await res.json()) as { html_url?: string; number?: number };
    return {
      published: true,
      mode: "live_github",
      endpoint,
      prUrl: created.html_url,
      prNumber: created.number,
      credentialSource,
      prPayload,
      attestationKeyId: params.attestation.payload.keyId,
    };
  } catch (err) {
    return {
      published: false,
      mode: "live_github",
      endpoint,
      credentialSource,
      prPayload,
      attestationKeyId: params.attestation.payload.keyId,
      error: String(err),
    };
  }
}
