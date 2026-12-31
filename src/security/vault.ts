import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

interface EncryptedVaultRecord {
  tenantId: string;
  host: string;
  headerName: string;
  keyHint: string;
  ivBase64: string;
  authTagBase64: string;
  ciphertextBase64: string;
  updatedAt: string;
}

export interface VaultSecretMetadata {
  tenantId: string;
  host: string;
  headerName: string;
  keyHint: string;
  updatedAt: string;
}

/**
 * AES-256-GCM Encrypted Per-Tenant Write-Only Secret Vault.
 *
 * - Secrets are encrypted at rest with a 256-bit master key + unique random 96-bit IV +
 *   128-bit GCM authentication tag per entry.
 * - API consumers can WRITE secrets and LIST metadata (`host`, `keyHint`, `updatedAt`),
 *   but can NEVER read plaintext secrets back over HTTP.
 * - Only the host-side `BlindCredentialProxy` decrypts credentials in memory to inject
 *   outbound Authorization headers strictly outside the agent sandbox.
 */
export class EncryptedSecretVault {
  private readonly storePath: string;
  private readonly masterKey: Buffer;
  private readonly records = new Map<string, EncryptedVaultRecord>();

  constructor(runsBaseDir: string) {
    mkdirSync(runsBaseDir, { recursive: true });
    const keyPath = resolve(runsBaseDir, "vault-master.key");
    this.storePath = resolve(runsBaseDir, "secret-vault.enc.json");

    if (existsSync(keyPath)) {
      this.masterKey = Buffer.from(readFileSync(keyPath, "utf8").trim(), "hex");
    } else {
      this.masterKey = randomBytes(32);
      writeFileSync(keyPath, this.masterKey.toString("hex"), { encoding: "utf8", mode: 0o600 });
    }

    this.loadFromDisk();
  }

  private keyOf(tenantId: string, host: string): string {
    return `${tenantId.toLowerCase()}::${host.toLowerCase()}`;
  }

  private loadFromDisk(): void {
    if (!existsSync(this.storePath)) return;
    try {
      const items = JSON.parse(readFileSync(this.storePath, "utf8")) as EncryptedVaultRecord[];
      for (const r of items) {
        this.records.set(this.keyOf(r.tenantId, r.host), r);
      }
    } catch {
      // start clean if corrupted
    }
  }

  private persist(): void {
    writeFileSync(
      this.storePath,
      JSON.stringify(Array.from(this.records.values()), null, 2),
      "utf8",
    );
  }

  /**
   * Encrypts and stores a credential for (tenantId, host) using AES-256-GCM.
   * Returns strictly non-secret metadata (never echoes plaintext back).
   */
  setSecret(params: {
    tenantId: string;
    host: string;
    secretValue: string;
    headerName?: string;
  }): VaultSecretMetadata {
    const host = params.host.trim().toLowerCase();
    const headerName = (params.headerName ?? "Authorization").trim();
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.masterKey, iv);
    const encrypted = Buffer.concat([
      cipher.update(params.secretValue, "utf8"),
      cipher.final(),
    ]);
    const authTag = cipher.getAuthTag();

    const trimmed = params.secretValue.trim();
    const keyHint =
      trimmed.length <= 6
        ? "****"
        : `${trimmed.slice(0, 4)}...${trimmed.slice(-3)} (${trimmed.length} chars)`;

    const rec: EncryptedVaultRecord = {
      tenantId: params.tenantId,
      host,
      headerName,
      keyHint,
      ivBase64: iv.toString("base64"),
      authTagBase64: authTag.toString("base64"),
      ciphertextBase64: encrypted.toString("base64"),
      updatedAt: new Date().toISOString(),
    };

    this.records.set(this.keyOf(params.tenantId, host), rec);
    this.persist();

    return {
      tenantId: rec.tenantId,
      host: rec.host,
      headerName: rec.headerName,
      keyHint: rec.keyHint,
      updatedAt: rec.updatedAt,
    };
  }

  /**
   * Host-only decryption used exclusively by BlindCredentialProxy outside the sandbox.
   */
  resolveForHostProxy(
    tenantId: string,
    host: string,
  ): { headerName: string; secretValue: string } | null {
    const rec = this.records.get(this.keyOf(tenantId, host));
    if (!rec) return null;
    const decipher = createDecipheriv(
      "aes-256-gcm",
      this.masterKey,
      Buffer.from(rec.ivBase64, "base64"),
    );
    decipher.setAuthTag(Buffer.from(rec.authTagBase64, "base64"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(rec.ciphertextBase64, "base64")),
      decipher.final(),
    ]).toString("utf8");
    return { headerName: rec.headerName, secretValue: plaintext };
  }

  listMetadata(tenantId?: string): VaultSecretMetadata[] {
    let all = Array.from(this.records.values());
    if (tenantId) all = all.filter((r) => r.tenantId === tenantId);
    return all.map((r) => ({
      tenantId: r.tenantId,
      host: r.host,
      headerName: r.headerName,
      keyHint: r.keyHint,
      updatedAt: r.updatedAt,
    }));
  }

  deleteSecret(tenantId: string, host: string): boolean {
    const removed = this.records.delete(this.keyOf(tenantId, host));
    if (removed) this.persist();
    return removed;
  }
}
