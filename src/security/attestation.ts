import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { RunResult } from "../types.ts";
import { buildMerkleTreeFromLedger } from "./merkle-proof.ts";

export interface AttestationPayload {
  schemaVersion: "aegis.attestation.v1";
  keyId: string;
  issuedAt: string;
  runId: string;
  tenantId: string;
  mode: RunResult["mode"];
  status: RunResult["status"];
  sandboxBackend: RunResult["sandboxBackend"];
  finalGitCommit: string;
  diffSha256: string;
  ledgerEventCount: number;
  ledgerHeadHash: string;
  merkleRoot: string;
  auditChainValid: boolean;
  testsPassed: boolean;
  verifierPassed: boolean;
  policyAllowed: boolean;
  blockedAttacks: number;
  swarmWorkers: number;
  costUsd: number;
}

export interface SignedAttestationBundle {
  payload: AttestationPayload;
  algorithm: "Ed25519";
  signatureBase64: string;
  publicKeyPem: string;
}

export interface AttestationVerifyResult {
  valid: boolean;
  keyId: string;
  reason: string;
}

/**
 * Cryptographic Ed25519 Supply-Chain Attestation Authority (SLSA / Sigstore style).
 *
 * Signs every verified AegisHarness run with a persistent Ed25519 keypair so external
 * CI/CD systems (GitHub Actions, ArgoCD, Jenkins) can cryptographically prove that a
 * patch diff came from a zero-trust sandbox, passed deterministic tests + adversarial
 * verification + Policy-as-Code, and has not been altered by even a single byte.
 */
export class AttestationAuthority {
  readonly keyId: string;
  readonly publicKeyPem: string;
  private readonly privateKey: KeyObject;
  private readonly publicKey: KeyObject;

  constructor(runsBaseDir: string) {
    mkdirSync(runsBaseDir, { recursive: true });
    const privPath = resolve(runsBaseDir, "attestation-ed25519.priv.pem");
    const pubPath = resolve(runsBaseDir, "attestation-ed25519.pub.pem");

    if (existsSync(privPath) && existsSync(pubPath)) {
      const privPem = readFileSync(privPath, "utf8");
      const pubPem = readFileSync(pubPath, "utf8");
      this.privateKey = createPrivateKey(privPem);
      this.publicKey = createPublicKey(pubPem);
      this.publicKeyPem = pubPem;
    } else {
      const pair = generateKeyPairSync("ed25519");
      const privPem = pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
      const pubPem = pair.publicKey.export({ type: "spki", format: "pem" }).toString();
      writeFileSync(privPath, privPem, "utf8");
      writeFileSync(pubPath, pubPem, "utf8");
      this.privateKey = pair.privateKey;
      this.publicKey = pair.publicKey;
      this.publicKeyPem = pubPem;
    }

    this.keyId =
      "aegis_ed25519_" +
      createHash("sha256").update(this.publicKeyPem).digest("hex").slice(0, 12);
  }

  signRun(run: RunResult): SignedAttestationBundle {
    const lastEv = run.events[run.events.length - 1];
    const lastCheckpoint = run.checkpoints[run.checkpoints.length - 1];
    const diffSha256 = createHash("sha256").update(run.finalDiff ?? "").digest("hex");
    const merkleRoot = run.merkleRoot ?? buildMerkleTreeFromLedger(run.events).merkleRoot;

    const payload: AttestationPayload = {
      schemaVersion: "aegis.attestation.v1",
      keyId: this.keyId,
      issuedAt: new Date().toISOString(),
      runId: run.runId,
      tenantId: run.tenantId,
      mode: run.mode,
      status: run.status,
      sandboxBackend: run.sandboxBackend,
      finalGitCommit: lastEv?.gitCommit ?? lastCheckpoint?.gitCommit ?? "unknown",
      diffSha256,
      ledgerEventCount: run.events.length,
      ledgerHeadHash: lastEv?.hash ?? "NONE",
      merkleRoot,
      auditChainValid: run.auditChainValid,
      testsPassed: run.testsPassed,
      verifierPassed: run.verifierPassed,
      policyAllowed: run.policyEvaluation ? run.policyEvaluation.allowed : true,
      blockedAttacks: run.blockedAttacks,
      swarmWorkers: run.subagents.length,
      costUsd: run.meter.costUsd,
    };

    const canonical = canonicalizeJson(payload);
    const sigBuf = sign(null, Buffer.from(canonical, "utf8"), this.privateKey);

    return {
      payload,
      algorithm: "Ed25519",
      signatureBase64: sigBuf.toString("base64"),
      publicKeyPem: this.publicKeyPem,
    };
  }

  verifyBundle(bundle: SignedAttestationBundle): AttestationVerifyResult {
    try {
      if (!bundle || !bundle.payload || !bundle.signatureBase64) {
        return { valid: false, keyId: this.keyId, reason: "Malformed attestation bundle" };
      }
      const keyToUse = bundle.publicKeyPem
        ? createPublicKey(bundle.publicKeyPem)
        : this.publicKey;
      const canonical = canonicalizeJson(bundle.payload);
      const sigBuf = Buffer.from(bundle.signatureBase64, "base64");
      const ok = verify(null, Buffer.from(canonical, "utf8"), keyToUse, sigBuf);
      if (!ok) {
        return {
          valid: false,
          keyId: bundle.payload.keyId ?? this.keyId,
          reason: "Ed25519 signature verification failed — attestation payload was tampered with or forged",
        };
      }
      return {
        valid: true,
        keyId: bundle.payload.keyId,
        reason: "Ed25519 signature cryptographically verified against canonical attestation payload",
      };
    } catch (err) {
      return {
        valid: false,
        keyId: this.keyId,
        reason: `Verification error: ${String(err)}`,
      };
    }
  }
}

export function verifyAttestationOffline(
  bundle: SignedAttestationBundle,
  publicKeyPemOverride?: string,
): AttestationVerifyResult {
  try {
    if (!bundle || !bundle.payload || !bundle.signatureBase64) {
      return { valid: false, keyId: "unknown", reason: "Malformed attestation bundle" };
    }
    const pem = publicKeyPemOverride ?? bundle.publicKeyPem;
    if (!pem) {
      return { valid: false, keyId: bundle.payload.keyId ?? "unknown", reason: "Missing Ed25519 public key PEM" };
    }
    const pubKey = createPublicKey(pem);
    const canonical = canonicalizeJson(bundle.payload);
    const sigBuf = Buffer.from(bundle.signatureBase64, "base64");
    const ok = verify(null, Buffer.from(canonical, "utf8"), pubKey, sigBuf);
    if (!ok) {
      return {
        valid: false,
        keyId: bundle.payload.keyId ?? "unknown",
        reason: "Offline Ed25519 verification failed — attestation payload tampered or invalid key",
      };
    }
    if (!bundle.payload.testsPassed || !bundle.payload.verifierPassed || !bundle.payload.policyAllowed || !bundle.payload.auditChainValid) {
      return {
        valid: false,
        keyId: bundle.payload.keyId,
        reason: "Signature valid, but attestation gates failed (tests/verifier/policy/auditChain must all be true)",
      };
    }
    return {
      valid: true,
      keyId: bundle.payload.keyId,
      reason: "Offline Ed25519 signature + all AegisHarness quality/security gates cryptographically verified",
    };
  } catch (err) {
    return {
      valid: false,
      keyId: bundle?.payload?.keyId ?? "unknown",
      reason: `Offline verification error: ${String(err)}`,
    };
  }
}

function canonicalizeJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => canonicalizeJson(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalizeJson(obj[k])}`).join(",")}}`;
}
