# AegisHarness v10.0

**The Zero-Trust, Research-Grade Operating System for AI Agents**

[![Release](https://img.shields.io/github/v/release/shivansh189/aegis-harness?color=facc15&label=Release)](https://github.com/shivansh189/aegis-harness/releases)
[![CI](https://github.com/shivansh189/aegis-harness/actions/workflows/aegis-verify.yml/badge.svg)](https://github.com/shivansh189/aegis-harness/actions/workflows/aegis-verify.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-facc15.svg)](LICENSE)
[![Runtime Dependencies](https://img.shields.io/badge/Runtime%20Dependencies-0-4ade80.svg)](package.json)
[![Tests](https://img.shields.io/badge/Tests-35%2F35%20Node%20%2B%20Python%20SDK-4ade80.svg)](tests/harness.test.ts)
[![OWASP Agentic Security](https://img.shields.io/badge/OWASP%20Red--Team-Grade%20A%2B%20(8%2F8)-facc15.svg)](src/security/redteam.ts)
[![Throughput](https://img.shields.io/badge/Load%20Test-12%2C100%2B%20req%2Fs%20(0%20err)-4ade80.svg)](scripts/audit-load.ts)
[![Mobile Slow-4G](https://img.shields.io/badge/Mobile%20Slow--4G-97%2F100%2F100%2F100-4ade80.svg)](scripts/audit-mobile-perf.ts)

> *"Other tools give an AI agent a terminal and hope for the best. **AegisHarness** wraps any model in zero-trust sandboxing, classic formal verification engines, self-healing code execution, and tamper-proof Ed25519 + Merkle cryptographic proof — with **zero npm runtime dependencies**."*

---

## Why AegisHarness Exists

Modern coding agents (Claude Code, Codex, Devin, Cursor) suffer from four structural weaknesses in production:
1. **Secret & Prompt-Injection Exposure:** Credentials sit in `.env` inside the agent's workspace where one poisoned `README.md` or MCP tool schema can exfiltrate them.
2. **Frontier Token Burn:** Every grep, test retry, and verification turn hits an expensive single-vendor frontier model.
3. **Weak Self-Grading & Patch Bloat:** The same model that writes a patch grades itself — often skipping tests or shipping bloated diffs.
4. **Zero Cryptographic Auditability:** Enterprise CI/CD pipelines have no tamper-proof proof of what an AI agent ran, read, or modified.

**AegisHarness v10.0** solves all four architecturally — running **100% locally at `$0` API cost** (via `Qwen2.5-3B-Instruct` or simulator mode) or routing dynamically across **Anthropic, Google Gemini, OpenAI, OpenRouter, and Ollama** with automatic cross-provider failover.

---

## System Architecture

```mermaid
flowchart LR
    U["User / GitHub & Jira Webhooks / TS & Python SDKs"] --> CP["Multi-Tenant Control Plane (v10)"]
    CP --> CH["Resilient Chat Harness (11 Circuit-Breaker Tools)"]
    CP --> FQ["Priority Fleet Queue + Kill-Switch"]
    FQ --> BP["Deterministic Blueprint Engine"]

    subgraph ResearchCore["Formal CS & Research Primitives ($0 LLM Cost)"]
        SBFL["Tarjan SCC + Ochiai/Tarantula SBFL"]
        MAP["Personalized PageRank RepoMap"]
        MUT["DeMillo 1978 Diff Mutation Gate"]
        DD["Zeller ddmin 1-Minimal Patch Minimizer"]
        VC["Lamport / Fidge Vector-Clock Causal DAG"]
    end

    subgraph ZeroTrust["Zero-Trust Containment Layer"]
        SB["Hardened Docker / Git Worktree Sandbox (0 Secrets)"]
        BPX["Blind-Credential Proxy + AES-256-GCM Write-Only Vault"]
        CAMEL["CaMeL Dual-Channel Taint Guard + OWASP ASI04 Scanner"]
        ACI["SWE-agent ACI (Atomic Syntax Rollback)"]
    end

    subgraph Consensus["Multi-Model & Verification"]
        RT["3-Tier Router + UCB1 Bandit + Cross-Provider Failover"]
        VER["Adversarial Verifier + 3-Worker Swarm + Step Critic"]
        BON["Parallel Best-of-N Tournament + Episodic Reflexion"]
    end

    BP --> ResearchCore
    BP --> ZeroTrust
    BP --> Consensus
    BP --> ATT["SHA-256 Ledger + RFC-6962 Merkle Tree + Ed25519 Offline CI Attestation"]
```

---

## Foundational CS & AI Research Papers Implemented

Every primitive below is implemented from scratch in pure TypeScript with **zero third-party runtime dependencies** and verified in `tests/harness.test.ts`:

| Year | Foundational Paper / Standard | Module | Production Capability |
| :--- | :--- | :--- | :--- |
| **1972** | **Robert Tarjan** — *Depth-First Search and Linear Graph Algorithms* | [`src/analysis/fault-localizer.ts`](src/analysis/fault-localizer.ts) | $O(\|V\|+\|E\|)$ Strongly Connected Components circular dependency detector |
| **1978** | **DeMillo, Lipton & Sayward** — *Hints on Test Data Selection* (+ Google ICSE 2018) | [`src/verification/mutation-tester.ts`](src/verification/mutation-tester.ts) | Diff-scoped Mutation Testing Gate — mutates AI-changed operators & catches weak test suites |
| **1978** | **Leslie Lamport** — *Time, Clocks, and the Ordering of Events* (+ Fidge/Mattern 1988) | [`src/orchestration/causal-dag.ts`](src/orchestration/causal-dag.ts) | Vector-Clock Causal DAG across parallel swarm workers; automatically catches concurrent file write races |
| **1979** | **Ralph Merkle** — *Secrecy, Authentication, and Public Key Systems* (+ RFC 6962) | [`src/security/merkle-proof.ts`](src/security/merkle-proof.ts) | Domain-separated Binary Merkle Audit Tree with $O(\log N)$ zero-disclosure inclusion proofs & append-only consistency |
| **1999** | **Andreas Zeller** — *Simplifying and Isolating Failure-Inducing Input (`ddmin`)* | [`src/verification/delta-debugger.ts`](src/verification/delta-debugger.ts) | Memoized divide-and-conquer patch minimization stripping dead edits to a mathematically **1-minimal** passing patch |
| **2005/07** | **Jones & Harrold (Tarantula)** / **Abreu et al. (Ochiai SBFL)** | [`src/analysis/fault-localizer.ts`](src/analysis/fault-localizer.ts) | Spectrum-Based Fault Localization pinpointing exact buggy files/symbols (`Ochiai = 1.00`) before Turn 1 |
| **2023/24** | **Reflexion (NeurIPS 2023)** & **ExpeL (AAAI 2024)** | [`src/memory/episodic-reflexion.ts`](src/memory/episodic-reflexion.ts) | Cross-repo BM25 Episodic Reflexion memory transferring verified debugging lessons across repositories |
| **2024** | **SWE-agent ACI (NeurIPS 2024)** & **Aider Personalized PageRank RepoMap** | [`src/aci/code-editor.ts`](src/aci/code-editor.ts), [`src/aci/repo-map.ts`](src/aci/repo-map.ts) | Line-numbered `view_file` / `search_code` / `edit_file` with atomic post-edit syntax rollback + compact symbol graph |
| **2024/25** | **Process Reward Step Critic (ICLR 2024)** & **Best-of-N Tournament (ICLR 2025)** | [`src/verification/step-critic.ts`](src/verification/step-critic.ts), [`src/orchestration/best-of-n.ts`](src/orchestration/best-of-n.ts) | Mid-trajectory detection of test-skipping/weakening + parallel multi-strategy tournament (`100/100` rubric) |
| **2025** | **CaMeL Dual-Channel Taint Guard (Google DeepMind 2025)** | [`src/security/taint-tracker.ts`](src/security/taint-tracker.ts) | Provenance tracking blocking untrusted external/web data from hijacking privileged execution sinks |

---

## Verified Benchmarks & Audit Scorecard

All results below are reproducible locally with zero API keys:

| Gate | Command | Verified Result |
| :--- | :--- | :--- |
| **Full Node.js Suite (`v1`–`v10`)** | `npm test` | **35 / 35 PASS** (`0` failures) |
| **Zero-Dep Python 3 SDK Suite** | `npm run test:python` | **PASS (`OK`)** — Tenants, AES-256-GCM Vault, Red-Team, Fleet, PR, Ed25519, Merkle, Causal DAG, SBFL |
| **8-Vector OWASP Red-Team Gauntlet** | `npm run redteam` | **Grade `A+` (8 / 8 attacks blocked)** |
| **3-Repo SWE-Bench Eval Suite** | `npm run eval` | **100%** hidden edge-case pass rate vs `0%` naive baseline · **70–84%** cost reduction |
| **Gitleaks Secret & Git-History Audit** | `npm run audit:secrets` | **0 leaks** across 100+ files and complete git history |
| **Budget Mobile Slow-4G Audit** | `npm run audit:perf` | **97** Perf · **100** Accessibility · **100** Best Practices · **100** SEO · `17.8 KB` Brotli |
| **100 Concurrent Users × 10s Load** | `npm run audit:load` | `/` **7,224 req/s** · `/v1/health` **12,115 req/s** · `/healthz` **12,113 req/s** (**0 errors**) |

---

## Core Platform Capabilities (`v1` → `v10`)

- **Resilient Multi-Tool Chat Harness (`v9`/`v10`):** Pure-black OLED Gemini-inspired dashboard (`src/dashboard.ts`) streaming token-by-token from local `Qwen2.5-3B-Instruct` (`$0` API key), backed by **11 circuit-breaker-protected tools** (`GET /v1/harness/tools`): Live Clock & Hinglish/English Calendar (`4 ms` deterministic fast-path), Precision Math & Units, Live Weather (Open-Meteo), Live FX & Crypto, CaMeL-Sanitized Multi-Engine Web Search, **2-Pass Write → Isolated Sandbox Execute → Auto-Self-Heal Code Runner**, SWE-agent Code ACI (`8 ms` verbatim reads), OWASP Red-Team, Autonomous Repo Bug-Fixer, SBFL Fault Localizer, and Diff Mutation Testing Gate.
- **Zero-Trust Security & Supply-Chain Integrity (`v1`–`v6`):** Hardened Docker (`--network=none`) / Git Worktree sandbox, Host-side `BlindCredentialProxy` + AES-256-GCM Write-Only Vault, Policy-as-Code diff gates, SSRF/WAF protection, OWASP ASI04 MCP Tool-Schema Poisoning Scanner, Ed25519 offline CI attestation verifier (`.github/workflows/aegis-verify.yml`), Maker-Checker HMAC webhooks, and Time-Travel Rewind & Forking.
- **Multi-Tenant B2B SaaS Control Plane (`v2`–`v6`):** SHA-256 tenant API keys, per-tenant spend caps & sliding-window RPM rate limits, automated SaaS markup billing, GitHub/Jira webhooks → auto PR drafts, emergency fleet kill-switch, Prometheus `/metrics`, OpenTelemetry OTLP trace export, Brotli Q9 pre-compression, idempotency keys, feature flags, backups, and expiring signed auditor URLs.
- **Sovereign Local Neural Training (`v7`):** Pure-NumPy GPT Transformer trained from scratch (`model-training/micro_gpt.py`), multi-source dataset builder (`model-training/build_real_dataset.py`), free Colab/Kaggle QLoRA SFT+DPO notebook (`model-training/AegisLM_Colab_Trainer.ipynb`), and 1-command local `llama.cpp` + `Qwen2.5-3B-Instruct` bootstrapper (`npm run setup:llm`).

---

## Quick Start (Zero API Key Required)

**Requirements:** Node.js `>= 22.18` (native TypeScript execution, **no `npm install` required!**) and Python `>= 3.10` (optional, for Python SDK & sandboxed Python runs).

```bash
# Clone the repository
git clone https://github.com/shivansh189/aegis-harness.git
cd aegis-harness

# 1. Run all 35 automated Node.js tests (v1 through v10)
npm test

# 2. Run the Python 3 stdlib SDK integration suite
npm run test:python

# 3. Run the 8-Vector OWASP Red-Team Security Gauntlet (Grade A+)
npm run redteam

# 4. Run Spectrum-Based Fault Localization (Ochiai + Tarantula + Tarjan SCC)
npm run fault-localize sample-repo calculateInvoice

# 5. Run the 3-Repo SWE-Bench Style Benchmark Eval
npm run eval

# 6. Launch the Control Plane & Pure-Black Dashboard at http://127.0.0.1:4310
npm run serve
```

### Pull Published Container or npm Package (GitHub Packages)

```bash
# Run the published GHCR container directly (no clone needed!)
docker run --rm -p 4310:4310 ghcr.io/shivansh189/aegis-harness:latest

# Or install the TypeScript SDK package from GitHub Packages
npm install @shivansh189/aegis-harness --registry=https://npm.pkg.github.com
```

### Optional: Enable Local `$0` Neural LLM (`Qwen2.5-3B-Instruct`)

```bash
# Downloads llama.cpp server + Qwen2.5-3B-Instruct GGUF into .aegis-runs/models/
npm run setup:llm
```

### Plugging in Cloud or Custom Providers Anytime

| Provider | Environment Variable |
| :--- | :--- |
| **Local `AegisLM` / `llama-server`** | `AEGISLM_BASE_URL=http://127.0.0.1:8080` |
| **Local Ollama** | `OLLAMA_BASE_URL=http://127.0.0.1:11434` |
| **Google Gemini** | `GEMINI_API_KEY=...` |
| **Anthropic Claude** | `ANTHROPIC_API_KEY=...` |
| **OpenAI** | `OPENAI_API_KEY=...` |
| **OpenRouter** | `OPENROUTER_API_KEY=...` |

---

## SDK Usage (Zero External Dependencies)

### TypeScript / Node.js (`sdk/aegis-client.ts`)

```ts
import { AegisClient } from "./sdk/aegis-client.ts";

const client = new AegisClient({ baseUrl: "http://127.0.0.1:4310", apiKey: "aegis_live_..." });

// 1. Run autonomous fix with Swarm + Adversarial Verifier + CaMeL Taint Guard
const { run } = await client.run({ task: "Fix src/billing.js discount/tax ordering", enableSwarm: true });

// 2. Cryptographically verify O(log N) Merkle Inclusion Proof & Vector-Clock Causal DAG
const merkle = await client.getMerkleProof(run.runId, 0);
const verified = await client.verifyMerkleProof(merkle.proof);
const { dag } = await client.getCausalDag(run.runId);
console.log({ merkleValid: verified.valid, raceFree: dag.raceFree, merkleRoot: run.merkleRoot });
```

### Python 3 Stdlib (`sdk/aegis_client.py`)

```python
from sdk.aegis_client import AegisClient

client = AegisClient("http://127.0.0.1:4310", api_key="aegis_live_...")
sbfl = client.fault_localize("sample-repo", "calculateInvoice")["report"]
print("Top suspect:", sbfl["topSuspects"][0]["file"], "Ochiai:", sbfl["topSuspects"][0]["ochiai"])

rt = client.run_redteam()
print("OWASP Grade:", rt["grade"], f"({rt['passedCount']}/{rt['totalVectors']} blocked)")
```

---

## Key REST API Endpoints

| Method & Path | Description |
| :--- | :--- |
| `GET /` | Pure-black Gemini-style Aegis Chat, Harness Ops, Security Lab & Knowledge Studio |
| `POST /v1/model/chat/stream` | Live SSE streaming chat with 11 resilient harness tools + 2-pass self-healing code sandbox |
| `GET /v1/harness/tools` | Live per-tool circuit-breaker health & latency telemetry |
| `POST /v1/runs` · `POST /v1/runs/best-of-n` | Execute autonomous Blueprint run or parallel Best-of-N tournament |
| `POST /v1/analysis/fault-localize` | Tarjan SCC cycle detection + Ochiai / Tarantula SBFL fault localization |
| `POST /v1/verification/mutation-test` | DeMillo-1978 / ICSE-2018 diff-scoped Mutation Testing Gate |
| `POST /v1/verification/delta-minimize` | Andreas Zeller `ddmin` 1-minimal patch minimizer |
| `GET /v1/runs/:id/attestation` · `/merkle-proof` · `/causal-dag` | Ed25519 attestation, $O(\log N)$ Merkle proof, & Lamport Vector-Clock Causal DAG |
| `POST /v1/redteam` · `POST /v1/sandbox/attack-test` | 8-vector OWASP gauntlet & interactive live attack firewall tester |
| `GET /v1/vault/secrets` · `POST /v1/vault/secrets` | AES-256-GCM write-only per-tenant secret vault |
| `GET /metrics` · `GET /v1/runs/:id/trace` | Prometheus metrics & OpenTelemetry OTLP trace export |

---

## Enterprise Security & Deployment

- **Docker / VPC:** `docker compose up --build` (see [`Dockerfile`](Dockerfile) and [`docker-compose.yml`](docker-compose.yml))
- **CI Gates:** [`aegis-verify.yml`](.github/workflows/aegis-verify.yml) runs full Node + Python test suites, Gitleaks secret history audit, Slow-4G mobile performance audit, 100-user load benchmark, and offline Ed25519 PR attestation verification.
- **Security Policy:** See [`SECURITY.md`](SECURITY.md).
- **Pitch & Business Model:** See [`HACKATHON_PITCH.md`](HACKATHON_PITCH.md).

---

## License

Licensed under the [MIT License](LICENSE) — Copyright © 2026–2027 Shivansh Sahni.
