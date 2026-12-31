import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export interface ReflexionEpisode {
  id: string;
  repoId: string;
  taskSummary: string;
  failureSymptom: string;
  verbalReflection: string;
  verifiedPattern: string;
  tags: string[];
  outcome: "resolved" | "failed";
  createdAt: string;
}

const STOP = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "when", "then",
  "must", "should", "have", "been", "were", "will", "not", "all", "are",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
}

/**
 * Cross-Repository Episodic Reflexion Memory (Shinn et al., NeurIPS 2023 + ExpeL, AAAI 2024).
 *
 * Unlike flat per-repo rule lists, Episodic Reflexion stores structured `(failureSymptom ->
 * verbalReflection -> verifiedPattern)` episodes and retrieves analogous lessons across
 * DIFFERENT repositories using BM25 similarity over `(task + stack + failing test output)`.
 */
export class EpisodicReflexionStore {
  private readonly storePath: string;
  private episodes: ReflexionEpisode[] = [];

  constructor(runsBaseDir: string) {
    mkdirSync(runsBaseDir, { recursive: true });
    this.storePath = resolve(runsBaseDir, "episodic-reflexion.json");
    this.load();
  }

  private load(): void {
    if (!existsSync(this.storePath)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.storePath, "utf8")) as ReflexionEpisode[];
      if (Array.isArray(parsed)) this.episodes = parsed;
    } catch {
      this.episodes = [];
    }
  }

  private persist(): void {
    writeFileSync(this.storePath, JSON.stringify(this.episodes.slice(-200), null, 2), "utf8");
  }

  recordEpisode(params: Omit<ReflexionEpisode, "id" | "createdAt">): ReflexionEpisode {
    const dedupeKey = `${params.repoId}::${params.verbalReflection.toLowerCase().slice(0, 100)}`;
    const existing = this.episodes.find(
      (e) => `${e.repoId}::${e.verbalReflection.toLowerCase().slice(0, 100)}` === dedupeKey,
    );
    if (existing) return structuredClone(existing);

    const episode: ReflexionEpisode = {
      id: `ep_${randomUUID().slice(0, 8)}`,
      ...params,
      tags: Array.from(new Set([...params.tags, ...tokenize(`${params.taskSummary} ${params.verbalReflection}`)])).slice(0, 16),
      createdAt: new Date().toISOString(),
    };
    this.episodes.push(episode);
    this.persist();
    return structuredClone(episode);
  }

  retrieveRelevant(queryText: string, topK = 3): Array<{ episode: ReflexionEpisode; score: number }> {
    this.load();
    const qTokens = Array.from(new Set(tokenize(queryText)));
    if (qTokens.length === 0 || this.episodes.length === 0) return [];

    const N = this.episodes.length;
    const docs = this.episodes.map((ep) => {
      const toks = tokenize(`${ep.taskSummary} ${ep.failureSymptom} ${ep.verbalReflection} ${ep.tags.join(" ")}`);
      const tf = new Map<string, number>();
      for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
      return { ep, tf, len: toks.length || 1 };
    });
    const avgLen = docs.reduce((s, d) => s + d.len, 0) / N;

    const df = new Map<string, number>();
    for (const d of docs) {
      for (const term of d.tf.keys()) df.set(term, (df.get(term) ?? 0) + 1);
    }

    const hits: Array<{ episode: ReflexionEpisode; score: number }> = [];
    for (const d of docs) {
      let score = 0;
      for (const term of qTokens) {
        const tf = d.tf.get(term) ?? 0;
        if (tf === 0) continue;
        const idf = Math.log(1 + (N - (df.get(term) ?? 0) + 0.5) / ((df.get(term) ?? 0) + 0.5));
        score += idf * ((tf * 2.5) / (tf + 1.5 * (0.25 + 0.75 * (d.len / avgLen))));
      }
      if (d.ep.outcome === "resolved") score *= 1.15;
      if (score >= 0.8) {
        hits.push({ episode: structuredClone(d.ep), score: Math.round(score * 100) / 100 });
      }
    }

    return hits.sort((a, b) => b.score - a.score).slice(0, topK);
  }

  listEpisodes(limit = 50): ReflexionEpisode[] {
    this.load();
    return this.episodes
      .slice(-limit)
      .reverse()
      .map((e) => structuredClone(e));
  }
}
