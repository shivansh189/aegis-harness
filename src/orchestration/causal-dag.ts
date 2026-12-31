import type { LedgerEvent, SubagentSummary } from "../types.ts";

export type VectorClock = Record<string, number>;
export type CausalRelation = "before" | "after" | "equal" | "concurrent";

export interface CausalEventNode {
  id: string;
  actor: string;
  action: string;
  vectorClock: VectorClock;
  parents: string[];
  resourcePath?: string;
  accessMode?: "read" | "write";
  lamportTime: number;
}

export interface ConcurrentRaceFinding {
  resourcePath: string;
  eventA: string;
  actorA: string;
  eventB: string;
  actorB: string;
  reason: string;
}

export interface CausalDagReport {
  algorithm: "Lamport (1978) & Fidge/Mattern (1988) Vector-Clock Causal DAG";
  totalEvents: number;
  actors: string[];
  events: CausalEventNode[];
  racesDetected: ConcurrentRaceFinding[];
  raceFree: boolean;
  mermaidDiagram: string;
}

/**
 * Exact Vector Clock Partial-Order Comparator (Fidge 1988 / Mattern 1988):
 * - "before"     iff VC(a) <= VC(b) for all actors AND strictly < for at least one (a -> b)
 * - "after"      iff VC(b) <= VC(a) for all actors AND strictly < for at least one (b -> a)
 * - "equal"      iff VC(a) == VC(b) for all actors
 * - "concurrent" iff neither dominates (a || b — true distributed concurrency!)
 */
export function compareVectorClocks(a: VectorClock, b: VectorClock): CausalRelation {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  let aLess = false;
  let bLess = false;

  for (const k of keys) {
    const va = a[k] ?? 0;
    const vb = b[k] ?? 0;
    if (va < vb) aLess = true;
    else if (vb < va) bLess = true;
  }

  if (aLess && bLess) return "concurrent";
  if (aLess) return "before";
  if (bLess) return "after";
  return "equal";
}

function mergeClocks(local: VectorClock, incoming: VectorClock): VectorClock {
  const merged: VectorClock = { ...local };
  for (const [k, v] of Object.entries(incoming)) {
    merged[k] = Math.max(merged[k] ?? 0, v);
  }
  return merged;
}

/**
 * Multi-Agent Vector-Clock Causal DAG Tracker & Concurrent File-Race Detector.
 *
 * Replaces unreliable wall-clock timestamps across parallel subagents with mathematical
 * Lamport/Vector-Clock causality, automatically catching concurrent write-write or
 * read-write races (`a || b`) on shared files!
 */
export class VectorClockTracker {
  private readonly clocks = new Map<string, VectorClock>();
  private readonly lastEventByActor = new Map<string, string>();
  private readonly events: CausalEventNode[] = [];
  private lamportCounter = 0;

  private ensureClock(actor: string): VectorClock {
    let vc = this.clocks.get(actor);
    if (!vc) {
      vc = {};
      this.clocks.set(actor, vc);
    }
    return vc;
  }

  recordLocal(params: {
    actor: string;
    action: string;
    resourcePath?: string;
    accessMode?: "read" | "write";
  }): CausalEventNode {
    const vc = this.ensureClock(params.actor);
    vc[params.actor] = (vc[params.actor] ?? 0) + 1;
    this.lamportCounter += 1;

    const id = `ev_${this.events.length + 1}`;
    const prev = this.lastEventByActor.get(params.actor);
    const node: CausalEventNode = {
      id,
      actor: params.actor,
      action: params.action,
      vectorClock: { ...vc },
      parents: prev ? [prev] : [],
      resourcePath: params.resourcePath,
      accessMode: params.accessMode,
      lamportTime: this.lamportCounter,
    };
    this.events.push(node);
    this.lastEventByActor.set(params.actor, id);
    return node;
  }

  recordReceive(params: {
    actor: string;
    action: string;
    senderNode: CausalEventNode;
    resourcePath?: string;
    accessMode?: "read" | "write";
  }): CausalEventNode {
    const current = this.ensureClock(params.actor);
    const merged = mergeClocks(current, params.senderNode.vectorClock);
    merged[params.actor] = (merged[params.actor] ?? 0) + 1;
    this.clocks.set(params.actor, merged);
    this.lamportCounter = Math.max(this.lamportCounter, params.senderNode.lamportTime) + 1;

    const id = `ev_${this.events.length + 1}`;
    const parents: string[] = [];
    const prev = this.lastEventByActor.get(params.actor);
    if (prev) parents.push(prev);
    if (!parents.includes(params.senderNode.id)) parents.push(params.senderNode.id);

    const node: CausalEventNode = {
      id,
      actor: params.actor,
      action: params.action,
      vectorClock: { ...merged },
      parents,
      resourcePath: params.resourcePath,
      accessMode: params.accessMode,
      lamportTime: this.lamportCounter,
    };
    this.events.push(node);
    this.lastEventByActor.set(params.actor, id);
    return node;
  }

  detectConcurrentRaces(): ConcurrentRaceFinding[] {
    const findings: ConcurrentRaceFinding[] = [];
    const resourceEvents = this.events.filter((e) => Boolean(e.resourcePath));

    for (let i = 0; i < resourceEvents.length; i += 1) {
      for (let j = i + 1; j < resourceEvents.length; j += 1) {
        const a = resourceEvents[i];
        const b = resourceEvents[j];
        if (a.resourcePath !== b.resourcePath || a.actor === b.actor) continue;
        const involvesWrite = a.accessMode === "write" || b.accessMode === "write";
        if (!involvesWrite) continue;

        if (compareVectorClocks(a.vectorClock, b.vectorClock) === "concurrent") {
          findings.push({
            resourcePath: a.resourcePath!,
            eventA: a.id,
            actorA: a.actor,
            eventB: b.id,
            actorB: b.actor,
            reason: `Concurrent ${a.accessMode}/${b.accessMode} race (VC ${a.id} || ${b.id}) on ${a.resourcePath} between ${a.actor} and ${b.actor}`,
          });
        }
      }
    }
    return findings;
  }

  buildReport(): CausalDagReport {
    const racesDetected = this.detectConcurrentRaces();
    const actors = Array.from(this.clocks.keys()).sort();
    const mermaidLines = ["flowchart LR"];
    for (const ev of this.events) {
      const safeLabel = `${ev.actor}: ${ev.action} [L=${ev.lamportTime}]`.replace(/"/g, "'");
      mermaidLines.push(`  ${ev.id}["${safeLabel}"]`);
      for (const p of ev.parents) {
        mermaidLines.push(`  ${p} --> ${ev.id}`);
      }
    }
    return {
      algorithm: "Lamport (1978) & Fidge/Mattern (1988) Vector-Clock Causal DAG",
      totalEvents: this.events.length,
      actors,
      events: this.events.map((e) => ({ ...e, vectorClock: { ...e.vectorClock } })),
      racesDetected,
      raceFree: racesDetected.length === 0,
      mermaidDiagram: mermaidLines.join("\n"),
    };
  }
}

/**
 * Reconstructs a Vector-Clock Causal DAG from any completed AegisHarness run ledger + swarm workers.
 */
export function buildCausalDagFromRun(
  ledgerEvents: LedgerEvent[],
  subagents: SubagentSummary[],
): CausalDagReport {
  const tracker = new VectorClockTracker();
  let lastCoordNode: CausalEventNode | null = null;
  let swarmForkNode: CausalEventNode | null = null;
  const workerEndNodes: CausalEventNode[] = [];

  for (const ev of ledgerEvents) {
    if (ev.kind === "subagent_completed") continue;
    const isVerifier = ev.kind === "verifier_review";
    const actor = isVerifier ? "adversarial_verifier" : "generator_orchestrator";
    const pathArg =
      ev.data && typeof ev.data.path === "string"
        ? ev.data.path
        : ev.data && ev.data.args && typeof (ev.data.args as Record<string, unknown>).path === "string"
          ? String((ev.data.args as Record<string, unknown>).path)
          : undefined;
    const isWrite =
      ev.kind === "checkpoint_saved" ||
      (ev.kind === "tool_called" && String((ev.data as Record<string, unknown>)?.toolName ?? "") === "edit_file");

    const node: CausalEventNode =
      isVerifier && lastCoordNode
        ? tracker.recordReceive({
            actor,
            action: ev.kind,
            senderNode: lastCoordNode,
            resourcePath: pathArg,
            accessMode: "read",
          })
        : tracker.recordLocal({
            actor,
            action: ev.kind,
            resourcePath: pathArg,
            accessMode: pathArg ? (isWrite ? "write" : "read") : undefined,
          });

    lastCoordNode = node;
    if (ev.kind === "verifier_review") {
      swarmForkNode = node;
    }
  }

  // Parallel specialist swarm workers branch concurrently from swarmForkNode (all read-only -> race-free!)
  const anchor = swarmForkNode ?? lastCoordNode;
  if (anchor && subagents.length > 0) {
    for (const worker of subagents) {
      const wNode = tracker.recordReceive({
        actor: worker.role,
        action: `swarm_${worker.status}`,
        senderNode: anchor,
        resourcePath: "workspace_diff",
        accessMode: "read",
      });
      workerEndNodes.push(wNode);
    }
    // Consensus join back into orchestrator
    for (const wNode of workerEndNodes) {
      tracker.recordReceive({
        actor: "generator_orchestrator",
        action: `join_${wNode.actor}`,
        senderNode: wNode,
      });
    }
  }

  return tracker.buildReport();
}
