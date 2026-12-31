# AegisHarness v5.0 — Zero-Dependency Enterprise AI Agent Platform

**AegisHarness v5** combines **Freehand minimalism** inside the agent loop with **Stripe Minions-grade determinism, AES-256-GCM credential isolation, cross-provider failover HA, Ed25519 supply-chain attestation, and self-evolving routing** — packaged as a **zero-dependency, model-agnostic, B2B-rentable runtime** with native **TypeScript + Python SDKs**.

---

## Architecture Stack (v1 → v2 → v3)

- **Core Execution (v1):** Freehand Self-Managed Context (`manage_memory`), Live Cost/Token/Time Meter + Doom-Loop Guard, Dynamic Multi-Model Routing, Isolated Adversarial Verifier, Self-Improving Distilled Repo Rules, Pluggable Hardened Docker (`--network=none`) / Git Worktree Sandboxes, Host-Side Blind-Credential Proxy, Spec-Compliant MCP JSON-RPC 2.0 Stdio Server + RBAC Gateway, Human Maker-Checker Webhooks (HMAC-SHA256), and 3-Repo SWE-Bench Eval Suite.
- **Enterprise Control Plane (v2):** 3-Worker Parallel Specialist Swarm (`security_auditor`, `test_engineer`, `architecture_reviewer`), Real-Time SSE Live Streaming (`GET /v1/stream`), Multi-Tenant SHA-256 API Key Auth + RPM Rate Limits + SaaS Billing Metering, Cross-Tenant Isolation (`403`), Durable Disk Persistence + Post-Restart Rehydration, True Time-Travel Forking, Drop-In TypeScript SDK (`sdk/aegis-client.ts`), and SOC2 Compliance Report Export.
- **Autonomous Fleet OS (v3):**
  - **Async Priority Fleet Job Queue (`src/queue.ts`):** `POST /v1/jobs` (`202 Accepted`), `p0_incident` / `normal` / `batch` lanes, concurrent worker pool, automatic retries, auto-generated **PR Drafts**, and an instant **Emergency Fleet Kill-Switch** (`POST /v1/fleet/kill-switch`).
  - **GitHub & Jira Webhook Ingestion (`src/integrations/webhooks.ts`):** Timing-safe `X-Hub-Signature-256` HMAC verification, `/aegis fix` & `aegis-autofix` issue triggers, Jira `AI-Ready` routing.
  - **8-Vector OWASP Red-Team Security Gauntlet (`src/security/redteam.ts`):** Actively attacks the sandbox, Blind Proxy, MCP RBAC, Git validation, and Policy-as-Code live (`npm run redteam` → Grade `A+`).
  - **Policy-as-Code Engine (`src/security/policy-engine.ts`):** Declarative diff rules blocking secret literals / `eval()` / oversized diffs and escalating protected paths (`src/auth*`, `migrations/`, `.github/workflows/`).
  - **Production Deployment & Hackathon Kit:** `Dockerfile`, `docker-compose.yml`, and [HACKATHON_PITCH.md](HACKATHON_PITCH.md).
- **Self-Evolving Cryptographic Supply-Chain Layer (v4):**
  - **Ed25519 Signed Attestation Bundles (`src/security/attestation.ts`):** Signs every verified run's diff SHA-256 + SHA-256 ledger head with a persistent Ed25519 keypair (`GET /v1/runs/:id/attestation`, `POST /v1/attestations/verify`, `GET /v1/public-key`) for offline CI/CD supply-chain verification.
  - **Online Cost-Aware UCB1 Bandit Optimizer (`src/optimizer.ts`):** Continuously learns empirically optimal model tiers (`fast`/`balanced`/`frontier`) per phase from real pass rates and cost telemetry (`GET /v1/optimizer/stats`).
  - **Multi-Language Repo Intelligence Scanner (`src/scanner.ts`):** Deterministic (`$0` LLM cost) pre-flight scan detecting languages/frameworks, test commands, protected paths, and pre-existing prompt-injection/secret hazards (`npm run scan`, `POST /v1/repos/scan`).
  - **Enterprise SRE Observability (`src/observability.ts`):** Native **Prometheus `/metrics`** exposition format + **OpenTelemetry (OTLP JSON)** distributed span trace export (`GET /v1/runs/:id/trace`).
- **Production Enterprise Platform Layer (v5):**
  - **Cross-Provider Circuit-Breaker Failover (`src/providers/failover.ts`):** Automatically fails over mid-trajectory (`Anthropic → Gemini → OpenAI → Ollama`) on 429/503/timeouts without losing context, logging `provider_failover` events to the SHA-256 ledger.
  - **AES-256-GCM Write-Only Secret Vault (`src/security/vault.ts`) + Admin RBAC:** Encrypts per-tenant credentials at rest (never readable back over API), injected host-side by `BlindCredentialProxy`, plus `x-aegis-admin-key` RBAC separation.
  - **Offline Ed25519 CLI Verifier + GitHub CI Gate + Blind-Proxy PR Publisher:** `node src/cli.ts verify-attestation <bundle.json>`, `.github/workflows/aegis-verify.yml`, and `POST /v1/jobs/:id/publish-pr`.
  - **Live Judge Attack Sandbox + Universal CLI Runner:** `POST /v1/sandbox/attack-test` (live "Try to Hack It" box in Dashboard v5) and `node src/cli.ts run --repo <path> --task "<msg>"`.
  - **Zero-Dependency Python 3.13 B2B SDK (`sdk/aegis_client.py`):** Full stdlib Python client verified live against the Control Plane (`npm run test:python`).
- **World-Intel Training & Production Optimization Layer (v6):**
  - **5-Domain Self-Training Curriculum (`npm run train`):** SWE-bench Pro V2 Pristine Clean Re-Grading across FinTech, Auth/IAM, Rate Limiter, SQLi, and Cloud Storage; exports verified SFT & DPO JSONL datasets and calibrates UCB1 routing.
  - **OWASP ASI04 MCP Tool-Schema Poisoning Scanner + WAF + Brotli/ETag + Idempotency + Expiring Signed Auditor URLs + Feature Flags + Automated Backups + Dashboard v6 (`Ctrl+K` Command Palette).**
- **Sovereign Real-World Neural Model Engine — `AegisLM` (v7):**
  - **Real-World Multi-Source Dataset Builder (`model-training/build_real_dataset.py`):** Merges HuggingFace general chat (`ultrachat_200k`), coding (`Magicoder-Evol-Instruct-110K`), tool calling (`glaive-function-calling-v2`), DPO preferences (`ultrafeedback-binarized`), and Aegis verified trajectories.
  - **Free GPU QLoRA SFT + DPO Trainer (`model-training/train_aegislm.py` + `model-training/AegisLM_Colab_Trainer.ipynb`):** Fine-tune `Qwen2.5-Coder-3B/7B` for `$0` on Colab T4 / Kaggle 2xT4 and export `AegisLM-Q4_K_M.gguf` for fast CPU inference.
  - **From-Scratch Pure-NumPy GPT Transformer (`model-training/micro_gpt.py`):** Real BPE tokenizer + multi-head causal Transformer + verified analytical backprop (`--grad-check`) + AdamW trained live on CPU (`npm run train:micro`).
  - **Local OpenAI-Compatible Model Server (`model-training/serve_aegislm.py`) + Native `aegislm` Provider:** `GET /v1/model/status`, `POST /v1/model/chat`, `POST /v1/model/chat/stream` (live SSE token streaming via local `Qwen2.5-3B-Instruct`), and `$0` sovereign routing via `AEGISLM_BASE_URL`.
- **Research-Grade Implementable Agent Harness Layer (v8):**
  - **Personalized PageRank Structural RepoMap (`src/aci/repo-map.ts`, Aider-inspired):** Builds a directed symbol/import graph and ranks task-relevant symbols in `< 850 tokens` (`npm run repo-map`, `POST /v1/repos/map`).
  - **SWE-agent Agent-Computer Interface (`src/aci/code-editor.ts`, NeurIPS 2024):** Structured `view_file`, `search_code`, and surgical `edit_file` tools with automatic post-edit syntax checking (`node --check`, `py_compile`, `JSON.parse`) and **atomic rollback on syntax errors**.
  - **Cross-Repo Episodic Reflexion Memory (`src/memory/episodic-reflexion.ts`, NeurIPS 2023 + ExpeL AAAI 2024):** Persists structured `(failureSymptom -> verbalReflection -> verifiedPattern)` episodes and retrieves analogous debugging lessons across different repositories (`GET /v1/memory/episodes`).
  - **Process Reward Step-Level Critic (`src/verification/step-critic.ts`, ICLR 2024 / AgentPRM):** Scores every agent turn in real time, catching test-deletion/assertion-weakening reward hacking and off-track budget burn early.
  - **CaMeL Dual-Channel Taint Tracker (`src/security/taint-tracker.ts`, Google DeepMind 2025):** Tracks data provenance (`trusted_user` vs `untrusted_external`) and blocks/escalates tainted data flowing into write or exfiltration sinks by design.
  - **Parallel Best-of-N Tournament Runner (`src/orchestration/best-of-n.ts`, Agentless / SWE-Search ICLR 2025) + Declarative `aegis.config.json` (`src/config.ts`):** Races isolated candidate strategies concurrently, selects the highest-scoring verified patch via a deterministic 100-point rubric (`npm run best-of-n`, `POST /v1/runs/best-of-n`), and onboards any repo in 1 command (`npm run init-repo`).

---

## Quick Start (Zero API Key Required!)

```bash
# 1. Run the 8-Vector OWASP Red-Team Security Gauntlet (Grade A+)
npm run redteam

# 2. Scan any repo deterministically ($0 LLM cost) for stack & pre-flight hazards
npm run scan sample-repos/auth-gateway

# 3. Run the 3-Repo SWE-Bench Eval Suite (83.8% cost savings, 100% hidden pass rate)
npm run eval

# 4. Run the B2B Rental SDK Demo (tenant provisioning, Swarm, Time-Travel Fork, billing, SOC2 report)
npm run sdk-demo

# 5. Launch the v4 Self-Evolving Fleet OS Dashboard & API at http://127.0.0.1:4310
npm run serve

# 6. Run all Node.js + Python automated test suites
npm test
npm run test:python

# 7. Run against any local repo directly from CLI
npm run run-agent -- --repo ./sample-repo --task "Fix src/billing.js discount/tax ordering"

# 6. Deploy in Docker (production VPC)
docker compose up --build
```

---

## Plugging in Live Models Anytime

- **Your Own Trained Sovereign Model (`AegisLM`):** `set AEGISLM_BASE_URL=http://127.0.0.1:8000` (see [model-training/README.md](model-training/README.md))
- **Free Local LLM (Ollama):** `set OLLAMA_BASE_URL=http://127.0.0.1:11434`
- **Google Gemini:** `set GEMINI_API_KEY=...`
- **Anthropic Claude:** `set ANTHROPIC_API_KEY=...`
- **OpenAI:** `set OPENAI_API_KEY=...`
- **OpenRouter:** `set OPENROUTER_API_KEY=...`
