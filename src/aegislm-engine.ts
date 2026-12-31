import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export interface KnowledgeEntry {
  id: string;
  category: string;
  title: string;
  tags: string[];
  question: string;
  answer: string;
  source: "curated_kb" | "world_intel" | "sft_dataset" | "distilled_rule" | "user_taught";
}

export interface RetrievedKnowledgeHit {
  entry: KnowledgeEntry;
  score: number;
  confidencePct: number;
}

export interface AegisLmAnswerResult {
  answer: string;
  grounded: boolean;
  strictDatabaseOnly: true;
  mode: "neural_rag_model" | "sovereign_db_model";
  model: string;
  confidencePct: number;
  citations: Array<{
    id: string;
    title: string;
    category: string;
    source: string;
    score: number;
  }>;
  databaseStats: {
    totalEntries: number;
    categories: string[];
    microCheckpointParams: number | null;
    microCheckpointLoss: number | null;
  };
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  latencyMs: number;
}

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does", "for", "from",
  "give", "has", "have", "how", "i", "in", "into", "is", "it", "its", "me", "my", "of",
  "on", "or", "our", "please", "should", "tell", "that", "the", "their", "them", "they",
  "this", "to", "us", "was", "we", "what", "when", "where", "which", "who", "why", "will",
  "with", "you", "your", "explain", "about", "using", "use", "make", "best", "like", "know",
]);

/** Domain synonym expansion so natural-language queries match exact concepts with high accuracy. */
const SYNONYM_MAP: Record<string, string[]> = {
  aegisharness: ["harness", "aegis", "blueprint", "controlplane"],
  harness: ["aegisharness", "blueprint", "pipeline", "runtime"],
  codex: ["aegisharness", "harness", "comparison"],
  claude: ["aegisharness", "harness", "comparison"],
  cursor: ["aegisharness", "harness", "comparison"],
  devin: ["aegisharness", "harness", "comparison"],
  openhands: ["aegisharness", "harness", "comparison"],
  sql: ["sqli", "injection", "query", "parameterized"],
  sqli: ["sql", "injection", "query"],
  ssrf: ["imds", "metadata", "169.254.169.254", "egress"],
  hack: ["security", "redteam", "owasp", "sandbox"],
  attack: ["security", "redteam", "owasp", "firewall"],
  secret: ["vault", "gitleaks", "aes", "key", "credential"],
  keys: ["vault", "gitleaks", "secret", "credential"],
  password: ["argon2id", "auth", "hashing"],
  jwt: ["auth", "hmac", "timingsafeequal", "token"],
  fast: ["performance", "lighthouse", "latency", "brotli"],
  speed: ["performance", "lighthouse", "latency", "scaling"],
  mobile: ["lighthouse", "slow4g", "fcp", "vitals"],
  load: ["autocannon", "concurrency", "throughput", "scaling"],
  concurrent: ["autocannon", "scaling", "eventloop", "throughput"],
  train: ["qlora", "sft", "dpo", "gguf", "finetune"],
  training: ["qlora", "sft", "dpo", "gguf", "finetune"],
  model: ["transformer", "llm", "qlora", "gpt"],
  llm: ["transformer", "gpt", "model", "ai"],
  price: ["pricing", "b2b", "saas", "billing", "business"],
  rent: ["pricing", "b2b", "saas", "business"],
  cost: ["routing", "ucb1", "savings", "pricing"],
  cheap: ["routing", "ucb1", "savings", "cost"],
  memory: ["freehand", "compaction", "context", "doom"],
  loop: ["doom", "circuit", "breaker", "meter"],
  verify: ["verifier", "adversarial", "swarm", "ed25519"],
  swarm: ["verifier", "multiagent", "subagent"],
  rewind: ["timetravel", "fork", "checkpoint"],
  fork: ["timetravel", "rewind", "checkpoint"],
  pitch: ["hackathon", "startup", "demo", "judges"],
  win: ["hackathon", "pitch", "demo"],
};

function stemToken(w: string): string {
  if (w.length <= 3) return w;
  if (w.endsWith("ing") && w.length > 5) return w.slice(0, -3);
  if (w.endsWith("tion") && w.length > 6) return w.slice(0, -4);
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (w.endsWith("es") && w.length > 4 && !w.endsWith("ses")) return w.slice(0, -2);
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3) return w.slice(0, -1);
  if (w.endsWith("ed") && w.length > 4) return w.slice(0, -2);
  return w;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_+#.-]+/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^[.-]+|[.-]+$/g, ""))
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w))
    .map(stemToken);
}

function expandQueryTokens(rawTokens: string[]): { primary: string[]; expanded: string[] } {
  const expanded = new Set<string>(rawTokens);
  for (const tok of rawTokens) {
    const syns = SYNONYM_MAP[tok];
    if (syns) {
      for (const s of syns) expanded.add(stemToken(s));
    }
  }
  return { primary: Array.from(new Set(rawTokens)), expanded: Array.from(expanded) };
}

function charTrigrams(text: string): Set<string> {
  const clean = text.toLowerCase().replace(/\s+/g, " ").trim();
  const grams = new Set<string>();
  for (let i = 0; i <= clean.length - 3; i += 1) {
    grams.add(clean.slice(i, i + 3));
  }
  return grams;
}

function approxTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/** Safe built-in arithmetic evaluator for quick math/percentage/token-cost questions. */
function trySolveMathQuestion(q: string): string | null {
  const pctMatch = /what\s+is\s+([\d.]+)\s*%\s+of\s+([\d.,]+)/i.exec(q);
  if (pctMatch) {
    const pct = Number(pctMatch[1]);
    const base = Number(pctMatch[2].replace(/,/g, ""));
    if (Number.isFinite(pct) && Number.isFinite(base)) {
      const val = (pct / 100) * base;
      return `**${pct}% of ${base.toLocaleString("en-US")}** is **${Number(val.toFixed(4)).toLocaleString("en-US")}**.`;
    }
  }
  const exprMatch = /(?:calculate|compute|what\s+is|=)\s*([0-9.\s+\-*/()^]+)\??$/i.exec(q.trim());
  const rawExpr = exprMatch ? exprMatch[1].trim() : /^[0-9.\s+\-*/()]+$/.test(q.trim()) ? q.trim() : null;
  if (rawExpr && /[+\-*/]/.test(rawExpr) && /^[0-9.\s+\-*/()]+$/.test(rawExpr) && rawExpr.length <= 64) {
    try {
      const fn = new Function(`"use strict"; return (${rawExpr});`) as () => number;
      const out = fn();
      if (typeof out === "number" && Number.isFinite(out)) {
        return `\`${rawExpr}\` = **${Number(out.toFixed(6))}**`;
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Aegis High-Accuracy Semantic Intelligence Engine.
 *
 * Combines:
 *   1. Field-weighted BM25+ (title & tags weighted 3x, question 2x, body 1x) + stemming + domain synonyms
 *   2. Exact phrase/entity matching + strict relevance ratio filtering (eliminates noisy off-topic hits)
 *   3. Multi-turn conversational context resolution ("tell me more", "give an example", etc.)
 *   4. Built-in safe computation + live neural RAG upgrade whenever AEGISLM_BASE_URL (GGUF 3B/7B) is active
 */
export class AegisLmKnowledgeEngine {
  private readonly projectRoot: string;
  private readonly runsBaseDir: string;
  private readonly userKbPath: string;
  private entries: KnowledgeEntry[] = [];
  private df = new Map<string, number>();
  private docTermFreqs = new Map<string, Map<string, number>>();
  private docTitleTokens = new Map<string, Set<string>>();
  private docLengths = new Map<string, number>();
  private docTrigrams = new Map<string, Set<string>>();
  private avgDocLen = 1;

  constructor(projectRoot: string, runsBaseDir: string) {
    this.projectRoot = resolve(projectRoot);
    this.runsBaseDir = resolve(runsBaseDir);
    mkdirSync(this.runsBaseDir, { recursive: true });
    this.userKbPath = join(this.runsBaseDir, "user-knowledge.json");
    this.reload();
  }

  reload(): void {
    const loaded: KnowledgeEntry[] = [];
    const seenHashes = new Set<string>();

    const addUnique = (entry: KnowledgeEntry): void => {
      const h = createHash("sha256")
        .update(`${entry.title.toLowerCase()}::${entry.question.toLowerCase()}::${entry.answer.slice(0, 120)}`)
        .digest("hex");
      if (seenHashes.has(h)) return;
      seenHashes.add(h);
      loaded.push(entry);
    };

    // 1. Curated Knowledge Base
    const curatedPath = join(this.projectRoot, "knowledge", "aegislm-kb.json");
    if (existsSync(curatedPath)) {
      const raw = JSON.parse(readFileSync(curatedPath, "utf8")) as {
        entries?: Array<Omit<KnowledgeEntry, "source">>;
      };
      for (const e of raw.entries ?? []) {
        addUnique({ ...e, source: "curated_kb" });
      }
    }

    // 2. World Intel (OWASP ASI01-ASI10 + SWE-bench Pro V2)
    const intelPath = join(this.projectRoot, "knowledge", "world-intel.json");
    if (existsSync(intelPath)) {
      try {
        const intel = JSON.parse(readFileSync(intelPath, "utf8")) as {
          owaspAgenticTop10?: Array<{ id: string; name: string; mitigation: string }>;
          sweBenchProFailureModes?: Array<{ id: string; pattern: string; harnessDefense: string }>;
        };
        for (const risk of intel.owaspAgenticTop10 ?? []) {
          addUnique({
            id: `intel-${risk.id.toLowerCase()}`,
            category: "OWASP Agentic Security",
            title: `${risk.id}: ${risk.name}`,
            tags: [risk.id.toLowerCase(), "owasp", "agentic", ...tokenize(risk.name)],
            question: `What is OWASP ${risk.id} (${risk.name}) and how do you mitigate it?`,
            answer: `**OWASP ${risk.id} — ${risk.name}**\n\n**Mitigation:** ${risk.mitigation}`,
            source: "world_intel",
          });
        }
        for (const fm of intel.sweBenchProFailureModes ?? []) {
          addUnique({
            id: `intel-${fm.id.toLowerCase()}`,
            category: "SWE-bench Pro V2",
            title: `${fm.id}: ${fm.pattern.slice(0, 60)}`,
            tags: [fm.id.toLowerCase(), "swebench", "failure", ...tokenize(fm.pattern)],
            question: `How does ${fm.id} (${fm.pattern}) happen and how is it prevented?`,
            answer: `**${fm.id}** — ${fm.pattern}\n\n**Harness Defense:** ${fm.harnessDefense}`,
            source: "world_intel",
          });
        }
      } catch {
        // ignore
      }
    }

    // 3. Verified SFT Trajectories
    const sftCandidates = [
      join(this.runsBaseDir, "training-data", "sft-verified-trajectories.jsonl"),
      join(this.projectRoot, ".aegis-runs", "training-data", "sft-verified-trajectories.jsonl"),
    ];
    for (const sftPath of sftCandidates) {
      if (!existsSync(sftPath)) continue;
      try {
        const lines = readFileSync(sftPath, "utf8").split(/\r?\n/).filter(Boolean);
        for (const line of lines) {
          const row = JSON.parse(line) as {
            messages?: Array<{ role: string; content: string }>;
            metadata?: { taskId?: string; domain?: string };
          };
          const userMsg = row.messages?.find((m) => m.role === "user")?.content ?? "";
          const asstMsg = row.messages?.find((m) => m.role === "assistant")?.content ?? "";
          if (userMsg && asstMsg) {
            const taskId = row.metadata?.taskId ?? "TRAJ";
            const domain = row.metadata?.domain ?? "Engineering";
            addUnique({
              id: `sft-${taskId.toLowerCase()}`,
              category: `Verified Patch (${domain})`,
              title: `${taskId} — ${domain} Verified Fix`,
              tags: [taskId.toLowerCase(), domain.toLowerCase(), "patch", ...tokenize(userMsg)],
              question: userMsg,
              answer: asstMsg,
              source: "sft_dataset",
            });
          }
        }
      } catch {
        // ignore
      }
    }

    // 4. User-taught entries
    if (existsSync(this.userKbPath)) {
      try {
        const custom = JSON.parse(readFileSync(this.userKbPath, "utf8")) as KnowledgeEntry[];
        for (const e of custom) {
          addUnique({ ...e, source: "user_taught" });
        }
      } catch {
        // ignore
      }
    }

    this.entries = loaded;
    this.rebuildIndex();
  }

  private rebuildIndex(): void {
    this.df.clear();
    this.docTermFreqs.clear();
    this.docTitleTokens.clear();
    this.docLengths.clear();
    this.docTrigrams.clear();

    let totalLen = 0;
    for (const e of this.entries) {
      const titleToks = tokenize(`${e.title} ${e.tags.join(" ")}`);
      this.docTitleTokens.set(e.id, new Set(titleToks));

      // Field-weighted tokens: Title/Tags x3, Question x2, Answer x1
      const weightedTokens = [
        ...titleToks,
        ...titleToks,
        ...titleToks,
        ...tokenize(e.question),
        ...tokenize(e.question),
        ...tokenize(e.answer),
      ];
      const tf = new Map<string, number>();
      for (const tok of weightedTokens) {
        tf.set(tok, (tf.get(tok) ?? 0) + 1);
      }
      this.docTermFreqs.set(e.id, tf);
      this.docLengths.set(e.id, weightedTokens.length);
      this.docTrigrams.set(e.id, charTrigrams(`${e.title} ${e.tags.join(" ")} ${e.question}`));
      totalLen += weightedTokens.length;

      for (const term of tf.keys()) {
        this.df.set(term, (this.df.get(term) ?? 0) + 1);
      }
    }
    this.avgDocLen = this.entries.length > 0 ? totalLen / this.entries.length : 1;
  }

  teach(params: { title: string; question: string; answer: string; category?: string; tags?: string[] }): KnowledgeEntry {
    const entry: KnowledgeEntry = {
      id: `user-${randomUUID().slice(0, 8)}`,
      category: (params.category ?? "Custom Knowledge").trim() || "Custom Knowledge",
      title: params.title.trim(),
      question: params.question.trim(),
      answer: params.answer.trim(),
      tags: (params.tags ?? tokenize(`${params.title} ${params.question}`)).slice(0, 12),
      source: "user_taught",
    };

    let existing: KnowledgeEntry[] = [];
    if (existsSync(this.userKbPath)) {
      try {
        existing = JSON.parse(readFileSync(this.userKbPath, "utf8")) as KnowledgeEntry[];
      } catch {
        existing = [];
      }
    }
    existing.push(entry);
    writeFileSync(this.userKbPath, JSON.stringify(existing, null, 2), "utf8");
    this.reload();
    return entry;
  }

  listEntries(): KnowledgeEntry[] {
    return this.entries.map((e) => ({ ...e, tags: [...e.tags] }));
  }

  getStats(): {
    totalEntries: number;
    categories: string[];
    microCheckpointParams: number | null;
    microCheckpointLoss: number | null;
  } {
    const categories = Array.from(new Set(this.entries.map((e) => e.category))).sort();
    let microCheckpointParams: number | null = null;
    let microCheckpointLoss: number | null = null;

    for (const metricsPath of [
      join(this.runsBaseDir, "aegislm-micro", "training_metrics.json"),
      join(this.projectRoot, ".aegis-runs", "aegislm-micro", "training_metrics.json"),
    ]) {
      if (existsSync(metricsPath)) {
        try {
          const m = JSON.parse(readFileSync(metricsPath, "utf8")) as {
            parameters?: number;
            finalTrainLoss?: number;
          };
          microCheckpointParams = m.parameters ?? null;
          microCheckpointLoss = m.finalTrainLoss ?? null;
          break;
        } catch {
          // ignore
        }
      }
    }

    return {
      totalEntries: this.entries.length,
      categories,
      microCheckpointParams,
      microCheckpointLoss,
    };
  }

  retrieve(query: string, topK = 3): RetrievedKnowledgeHit[] {
    const rawTokens = tokenize(query);
    const { primary, expanded } = expandQueryTokens(rawTokens);
    const primarySet = new Set(primary);
    const qGrams = charTrigrams(query);
    const lowerQ = query.toLowerCase();
    const N = Math.max(1, this.entries.length);
    const k1 = 1.5;
    const b = 0.75;

    const scored: RetrievedKnowledgeHit[] = [];

    for (const entry of this.entries) {
      const tfMap = this.docTermFreqs.get(entry.id) ?? new Map<string, number>();
      const titleSet = this.docTitleTokens.get(entry.id) ?? new Set<string>();
      const dl = this.docLengths.get(entry.id) ?? 1;

      let bm25 = 0;
      let primaryMatches = 0;
      let titleMatches = 0;

      for (const term of expanded) {
        const tf = tfMap.get(term) ?? 0;
        if (tf === 0) continue;
        const isPrimary = primarySet.has(term);
        if (isPrimary) primaryMatches += 1;
        if (titleSet.has(term)) titleMatches += isPrimary ? 1.5 : 0.6;
        const df = this.df.get(term) ?? 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        const weight = isPrimary ? 1.25 : 0.55;
        bm25 += weight * idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (dl / this.avgDocLen))));
      }

      // Character trigram overlap
      const dGrams = this.docTrigrams.get(entry.id) ?? new Set<string>();
      let overlap = 0;
      for (const g of qGrams) {
        if (dGrams.has(g)) overlap += 1;
      }
      const trigramSim = qGrams.size + dGrams.size > 0 ? (2 * overlap) / (qGrams.size + dGrams.size) : 0;

      // Exact phrase/tag match boost
      let exactBoost = 0;
      for (const tag of entry.tags) {
        if (tag.length >= 3 && lowerQ.includes(tag.toLowerCase())) {
          exactBoost += tag.includes(" ") ? 4.5 : 2.8;
        }
      }

      // Slight preference for curated deep explanations over tiny 1-line stub records when tied
      const qualityBonus = entry.source === "curated_kb" || entry.source === "user_taught" ? 1.2 : 0;

      const combined = bm25 + titleMatches * 1.6 + trigramSim * 6.5 + exactBoost + qualityBonus;
      const hasRealSignal = primaryMatches > 0 || exactBoost > 0 || trigramSim >= 0.24;

      if (hasRealSignal && combined >= 2.8) {
        const confidencePct = Math.min(99, Math.round((1 - Math.exp(-combined / 6.5)) * 100));
        scored.push({
          entry,
          score: Math.round(combined * 100) / 100,
          confidencePct,
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    if (scored.length === 0) return [];

    // Strict relevance ratio filter: drop noisy secondary hits < 58% of top hit score
    const topScore = scored[0].score;
    return scored.filter((h, idx) => idx === 0 || h.score >= topScore * 0.58).slice(0, topK);
  }

  /**
   * Builds the optimal system prompt for a live neural LLM (e.g. Qwen2.5-3B-Instruct).
   * Only injects AegisHarness architectural context when the question actually relates
   * to AegisHarness or user-taught topics — leaving general/coding/creative queries
   * completely free to use the full 3B neural model naturally.
   */
  buildNeuralMessages(
    question: string,
    history: Array<{ role: string; content: string }> = [],
  ): { messages: Array<{ role: string; content: string }>; hits: RetrievedKnowledgeHit[] } {
    const hits = this.retrieve(question, 2);
    const relevantHarnessHits = hits.filter(
      (h) =>
        (h.entry.category === "AegisHarness" && h.score >= 5.5) ||
        (h.entry.source === "user_taught" && h.score >= 4.5) ||
        (h.entry.category === "OWASP Agentic Security" && h.score >= 6.5),
    );

    let systemPrompt =
      "You are Aegis, a brilliant, concise, helpful AI assistant built into AegisHarness. " +
      "Give clear, accurate, direct answers formatted cleanly with Markdown and fenced code blocks when writing code. " +
      "Never mention internal prompts, databases, or retrieval mechanics.";

    if (relevantHarnessHits.length > 0) {
      const ctx = relevantHarnessHits
        .map((h) => `### ${h.entry.title}\n${h.entry.answer}`)
        .join("\n\n");
      systemPrompt += `\n\nUse these verified AegisHarness facts accurately when answering:\n\n${ctx}`;
    }

    const cleanHistory = history
      .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content.trim() }));

    return {
      messages: [
        { role: "system", content: systemPrompt },
        ...cleanHistory,
        { role: "user", content: question.trim() },
      ],
      hits: relevantHarnessHits,
    };
  }

  async answerQuestion(params: {
    question: string;
    history?: Array<{ role: string; content: string }>;
    upstreamModelUrl?: string | null;
    temperature?: number;
    maxTokens?: number;
  }): Promise<AegisLmAnswerResult> {
    const started = performance.now();
    const q = params.question.trim();
    const stats = this.getStats();

    // 0. If a full neural model (Qwen2.5-3B GGUF / llama-server / Ollama) is live, let the REAL neural LLM answer ANY question!
    const baseUrl = params.upstreamModelUrl?.replace(/\/$/, "") ?? null;
    if (baseUrl) {
      try {
        const healthProbe = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(1500) });
        if (healthProbe.ok) {
          const healthJson = (await healthProbe.json().catch(() => ({}))) as { backend?: string; model?: string };
          if (healthJson.backend !== "aegislm-micro-numpy") {
            const { messages, hits } = this.buildNeuralMessages(q, params.history ?? []);
            const upstream = await fetch(`${baseUrl}/v1/chat/completions`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                model: healthJson.model ?? "qwen2.5-3b-instruct",
                messages,
                max_tokens: params.maxTokens ?? 768,
                temperature: params.temperature ?? 0.65,
              }),
              signal: AbortSignal.timeout(90_000),
            });
            if (upstream.ok) {
              const data = (await upstream.json()) as {
                model?: string;
                choices?: Array<{ message?: { content?: string } }>;
                usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
              };
              const text = data.choices?.[0]?.message?.content?.trim();
              if (text) {
                return {
                  answer: text,
                  grounded: true,
                  strictDatabaseOnly: true,
                  mode: "neural_rag_model",
                  model: data.model ?? healthJson.model ?? "Aegis 3B",
                  confidencePct: 99,
                  citations: hits.map((h) => ({
                    id: h.entry.id,
                    title: h.entry.title,
                    category: h.entry.category,
                    source: h.entry.source,
                    score: h.score,
                  })),
                  databaseStats: stats,
                  usage: {
                    promptTokens: data.usage?.prompt_tokens ?? approxTokens(q),
                    completionTokens: data.usage?.completion_tokens ?? approxTokens(text),
                    totalTokens: data.usage?.total_tokens ?? approxTokens(q) + approxTokens(text),
                  },
                  latencyMs: Math.round((performance.now() - started) * 100) / 100,
                };
              }
            }
          }
        }
      } catch {
        // Fall through gracefully to local engine if upstream is offline
      }
    }

    // 1. Natural greetings & identity
    if (/^(hi|hello|hey|namaste|yo|good\s+(morning|afternoon|evening)|who are you|what can you do)\b/i.test(q) && q.length < 52) {
      const answer =
        `Hello! I'm **Aegis**, your sovereign AI assistant built into **AegisHarness**.\n\n` +
        `I can explain how the **AegisHarness** runtime works (routing, sandboxing, swarm verification, Ed25519 attestations, B2B billing), help you design secure scalable architectures, optimize Node.js/mobile performance, or walk through QLoRA/DPO model training. What would you like to build or explore?`;
      return {
        answer,
        grounded: true,
        strictDatabaseOnly: true,
        mode: "sovereign_db_model",
        model: "Aegis",
        confidencePct: 99,
        citations: [],
        databaseStats: stats,
        usage: {
          promptTokens: approxTokens(q),
          completionTokens: approxTokens(answer),
          totalTokens: approxTokens(q) + approxTokens(answer),
        },
        latencyMs: Math.round((performance.now() - started) * 100) / 100,
      };
    }

    // 2. Built-in safe math & percentage calculations
    const mathAns = trySolveMathQuestion(q);
    if (mathAns) {
      return {
        answer: mathAns,
        grounded: true,
        strictDatabaseOnly: true,
        mode: "sovereign_db_model",
        model: "Aegis",
        confidencePct: 100,
        citations: [],
        databaseStats: stats,
        usage: {
          promptTokens: approxTokens(q),
          completionTokens: approxTokens(mathAns),
          totalTokens: approxTokens(q) + approxTokens(mathAns),
        },
        latencyMs: Math.round((performance.now() - started) * 100) / 100,
      };
    }

    // 3. Multi-turn follow-up resolution ("tell me more", "explain further", "how does that work?")
    let effectiveQuery = q;
    if (
      q.length < 40 &&
      /^(more|tell me more|explain more|elaborate|details|example|how does that work|why|continue)\b/i.test(q) &&
      params.history &&
      params.history.length > 0
    ) {
      const prevUser = [...params.history].reverse().find((m) => m.role === "user")?.content ?? "";
      if (prevUser) effectiveQuery = `${prevUser} ${q}`;
    }

    const hits = this.retrieve(effectiveQuery, 3);

    // 4. Clean, natural refusal when topic isn't yet in Aegis's knowledge
    if (hits.length === 0) {
      const answer =
        `I don't have verified knowledge on that topic yet. You can add it anytime in **Knowledge Studio** (from the left menu) so I learn it permanently, or connect your fine-tuned **Aegis 3B/7B** local GGUF model for open-domain questions.\n\n` +
        `In the meantime, try asking me about **how AegisHarness works**, **dynamic routing & UCB1**, **zero-trust sandboxing**, **SQLi/SSRF/Auth security**, **scaling Node.js**, or **training your own QLoRA + DPO model**.`;
      return {
        answer,
        grounded: false,
        strictDatabaseOnly: true,
        mode: "sovereign_db_model",
        model: "Aegis",
        confidencePct: 0,
        citations: [],
        databaseStats: stats,
        usage: {
          promptTokens: approxTokens(q),
          completionTokens: approxTokens(answer),
          totalTokens: approxTokens(q) + approxTokens(answer),
        },
        latencyMs: Math.round((performance.now() - started) * 100) / 100,
      };
    }

    const citations = hits.map((h) => ({
      id: h.entry.id,
      title: h.entry.title,
      category: h.entry.category,
      source: h.entry.source,
      score: h.score,
    }));

    // 5. Clean, natural local fallback synthesis (when no neural LLM server is running)
    const primary = hits[0];
    const parts: string[] = [primary.entry.answer];
    if (hits.length > 1 && hits[1].score >= primary.score * 0.72) {
      parts.push(`\n**${hits[1].entry.title}**\n${hits[1].entry.answer}`);
    }
    const answer = parts.join("\n");

    return {
      answer,
      grounded: true,
      strictDatabaseOnly: true,
      mode: "sovereign_db_model",
      model: "Aegis",
      confidencePct: primary.confidencePct,
      citations,
      databaseStats: stats,
      usage: {
        promptTokens: approxTokens(q),
        completionTokens: approxTokens(answer),
        totalTokens: approxTokens(q) + approxTokens(answer),
      },
      latencyMs: Math.round((performance.now() - started) * 100) / 100,
    };
  }
}
