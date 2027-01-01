# Security Policy — AegisHarness v10.0

## Zero-Trust Architecture Guarantees

AegisHarness is built around **architectural containment** rather than prompt-only guardrails:

1. **Zero-Secret Isolated Sandboxes:** Credentials are never injected into the agent's environment (`process.env`, `.env`, or container env). Secrets live in an **AES-256-GCM Write-Only Vault** (`src/security/vault.ts`) and are injected strictly outside the sandbox by `BlindCredentialProxy` (`src/security/proxy.ts`) for allowlisted hosts only.
2. **CaMeL Dual-Channel Taint Tracking & Web Sanitization:** Untrusted repository, shell, and web data is tracked separately from trusted user instructions (`src/security/taint-tracker.ts`, `src/tools/tool-registry.ts`), blocking data-to-control exfiltration sinks and quarantining prompt-injection payloads.
3. **SSRF, WAF, & OWASP ASI04 MCP Tool-Schema Protection:** Blocks RFC1918 private networks, cloud metadata endpoints (`169.254.169.254`), `file://` schemes, path traversal, and poisoned MCP tool schemas (`src/security/ssrf.ts`, `src/mcp/client.ts`).
4. **Cryptographic Non-Repudiation:** Every execution emits a SHA-256 hash-chained Audit Ledger, an **RFC-6962 domain-separated Binary Merkle Audit Tree** with $O(\log N)$ inclusion proofs (`src/security/merkle-proof.ts`), and an **Ed25519 offline-verifiable attestation bundle** (`src/security/attestation.ts`).
5. **Automated Red-Team & Secret Hygiene:** Run `npm run redteam` (8-vector OWASP Agentic Security Gauntlet — Grade `A+`) and `npm run audit:secrets` (Gitleaks rule engine across full git history).

## Reporting a Vulnerability

If you discover a security vulnerability in AegisHarness, please open a private security advisory on GitHub or contact the maintainer directly rather than posting exploit payloads publicly. Never commit `.pem`, `.key`, `vault-master.key`, or `.env` files (all blocked by `.gitignore` and `.githooks/pre-commit`).
