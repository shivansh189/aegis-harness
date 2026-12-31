import { createHash } from "node:crypto";
import type { LedgerEvent } from "../types.ts";

export interface MerkleProofStep {
  position: "left" | "right";
  hash: string;
}

export interface MerkleInclusionProof {
  algorithm: "RFC-6962 Binary Merkle Tree (SHA-256, Domain-Separated)";
  leafIndex: number;
  leafCount: number;
  leafHash: string;
  merkleRoot: string;
  path: MerkleProofStep[];
}

export interface MerkleAuditTree {
  merkleRoot: string;
  leafCount: number;
  depth: number;
  leaves: string[];
  levels: string[][];
}

/**
 * RFC 6962 Domain-Separated Leaf Hash: SHA-256(0x00 || data)
 * Prevents second-preimage attacks confusing internal nodes with leaf nodes.
 */
export function hashMerkleLeaf(data: string): string {
  return createHash("sha256")
    .update(Buffer.concat([Buffer.from([0x00]), Buffer.from(data, "utf8")]))
    .digest("hex");
}

/**
 * RFC 6962 Domain-Separated Internal Node Hash: SHA-256(0x01 || left || right)
 */
export function hashMerkleNode(leftHex: string, rightHex: string): string {
  return createHash("sha256")
    .update(
      Buffer.concat([
        Buffer.from([0x01]),
        Buffer.from(leftHex, "hex"),
        Buffer.from(rightHex, "hex"),
      ]),
    )
    .digest("hex");
}

/**
 * Builds a Binary Merkle Hash Tree (Ralph Merkle 1979 / RFC 6962 Certificate Transparency)
 * over raw event payloads or ledger hashes.
 */
export function buildMerkleTree(rawLeaves: string[]): MerkleAuditTree {
  if (rawLeaves.length === 0) {
    const emptyRoot = hashMerkleLeaf("AEGIS_EMPTY_MERKLE_LOG");
    return {
      merkleRoot: emptyRoot,
      leafCount: 0,
      depth: 0,
      leaves: [],
      levels: [[emptyRoot]],
    };
  }

  const leaves = rawLeaves.map((item) => hashMerkleLeaf(item));
  const levels: string[][] = [leaves];
  let current = leaves;

  while (current.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < current.length; i += 2) {
      const left = current[i];
      const right = i + 1 < current.length ? current[i + 1] : current[i];
      next.push(hashMerkleNode(left, right));
    }
    levels.push(next);
    current = next;
  }

  return {
    merkleRoot: current[0],
    leafCount: leaves.length,
    depth: levels.length - 1,
    leaves,
    levels,
  };
}

export function buildMerkleTreeFromLedger(events: LedgerEvent[]): MerkleAuditTree {
  return buildMerkleTree(events.map((e) => `${e.seq}:${e.kind}:${e.hash}`));
}

/**
 * Generates an O(log N) Cryptographic Inclusion Proof for a single audit event.
 * Allows external auditors to verify an action occurred inside a signed run WITHOUT
 * disclosing private prompts, diffs, or other events from the same run!
 */
export function generateMerkleInclusionProof(
  tree: MerkleAuditTree,
  leafIndex: number,
): MerkleInclusionProof {
  if (leafIndex < 0 || leafIndex >= tree.leafCount) {
    throw new RangeError(`Leaf index ${leafIndex} out of bounds [0, ${tree.leafCount - 1}]`);
  }

  const path: MerkleProofStep[] = [];
  let idx = leafIndex;

  for (let level = 0; level < tree.levels.length - 1; level += 1) {
    const nodes = tree.levels[level];
    const isRight = idx % 2 === 1;
    const siblingIdx = isRight ? idx - 1 : idx + 1;
    const siblingHash = siblingIdx < nodes.length ? nodes[siblingIdx] : nodes[idx];
    path.push({
      position: isRight ? "left" : "right",
      hash: siblingHash,
    });
    idx = Math.floor(idx / 2);
  }

  return {
    algorithm: "RFC-6962 Binary Merkle Tree (SHA-256, Domain-Separated)",
    leafIndex,
    leafCount: tree.leafCount,
    leafHash: tree.leaves[leafIndex],
    merkleRoot: tree.merkleRoot,
    path,
  };
}

/**
 * Independently verifies an O(log N) Merkle Inclusion Proof against a trusted Merkle Root.
 */
export function verifyMerkleInclusionProof(proof: MerkleInclusionProof): {
  valid: boolean;
  computedRoot: string;
  reason: string;
} {
  if (!proof || !proof.leafHash || !proof.merkleRoot || !Array.isArray(proof.path)) {
    return { valid: false, computedRoot: "", reason: "Malformed Merkle inclusion proof" };
  }

  let hash = proof.leafHash;
  for (const step of proof.path) {
    hash =
      step.position === "left"
        ? hashMerkleNode(step.hash, hash)
        : hashMerkleNode(hash, step.hash);
  }

  const valid = hash === proof.merkleRoot;
  return {
    valid,
    computedRoot: hash,
    reason: valid
      ? `Inclusion proof verified in ${proof.path.length} SHA-256 step(s) (O(log N) zero-disclosure audit)`
      : "Computed Merkle root mismatch — leaf or sibling path was tampered with",
  };
}

/**
 * Verifies append-only log consistency between an earlier snapshot and a later snapshot:
 * every historical leaf in `olderLeaves` must remain strictly unchanged as a prefix of `newerLeaves`.
 */
export function verifyMerkleAppendOnlyConsistency(
  olderRawLeaves: string[],
  newerRawLeaves: string[],
): {
  consistent: boolean;
  olderRoot: string;
  newerRoot: string;
  reason: string;
} {
  const oldTree = buildMerkleTree(olderRawLeaves);
  const newTree = buildMerkleTree(newerRawLeaves);

  if (newerRawLeaves.length < olderRawLeaves.length) {
    return {
      consistent: false,
      olderRoot: oldTree.merkleRoot,
      newerRoot: newTree.merkleRoot,
      reason: "Log shrank — historical audit events were truncated",
    };
  }

  for (let i = 0; i < olderRawLeaves.length; i += 1) {
    if (oldTree.leaves[i] !== newTree.leaves[i]) {
      return {
        consistent: false,
        olderRoot: oldTree.merkleRoot,
        newerRoot: newTree.merkleRoot,
        reason: `Historical audit leaf #${i} was rewritten (append-only invariant violated)`,
      };
    }
  }

  return {
    consistent: true,
    olderRoot: oldTree.merkleRoot,
    newerRoot: newTree.merkleRoot,
    reason: `Append-only consistency verified across ${olderRawLeaves.length} -> ${newerRawLeaves.length} events`,
  };
}
