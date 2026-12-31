import type { AgentMessage, MessageRole, ToolCall } from "./types.ts";

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

export interface MemoryMutationResult {
  action: "pin" | "evict" | "compact" | "inspect";
  affectedIds: string[];
  tokensBefore: number;
  tokensAfter: number;
  tokensSaved: number;
  detail: string;
}

/**
 * Freehand-inspired Self-Managed Context Store.
 *
 * Key design principles:
 * 1. Index 0 (the system prompt) is strictly immutable to preserve provider KV prompt caching.
 * 2. Instead of blind automated truncation that destroys critical context, the model itself
 *    can inspect, pin, evict noisy tool dumps, or compact ranges via the `manage_memory` tool.
 * 3. A safety valve only fires if context crosses 85% without self-management.
 */
export class FreehandMemory {
  private messages: AgentMessage[] = [];
  private idCounter = 0;

  constructor(systemPrompt: string) {
    this.append({
      role: "system",
      content: systemPrompt,
      pinned: true,
    });
  }

  append(input: {
    role: MessageRole;
    content: string;
    toolCalls?: ToolCall[];
    toolCallId?: string;
    toolName?: string;
    pinned?: boolean;
  }): AgentMessage {
    this.idCounter += 1;
    const id = `m${this.idCounter}`;
    const serialized =
      input.content + (input.toolCalls ? JSON.stringify(input.toolCalls) : "");
    const msg: AgentMessage = {
      id,
      role: input.role,
      content: input.content,
      toolCalls: input.toolCalls,
      toolCallId: input.toolCallId,
      toolName: input.toolName,
      pinned: input.pinned ?? false,
      evicted: false,
      tokenEstimate: estimateTokens(serialized),
      timestamp: new Date().toISOString(),
    };
    this.messages.push(msg);
    return msg;
  }

  getActiveMessages(): AgentMessage[] {
    return this.messages.filter((m) => !m.evicted);
  }

  getAllMessages(): AgentMessage[] {
    return [...this.messages];
  }

  totalTokens(): number {
    return this.getActiveMessages().reduce((sum, m) => sum + m.tokenEstimate, 0);
  }

  /**
   * Model-controlled memory operations exposed via `manage_memory`.
   */
  mutate(params: {
    action: "pin" | "evict" | "compact" | "inspect";
    messageIds?: string[];
    summary?: string;
  }): MemoryMutationResult {
    const tokensBefore = this.totalTokens();

    if (params.action === "inspect") {
      const listing = this.getActiveMessages()
        .map(
          (m) =>
            `${m.id} [${m.role}${m.toolName ? `:${m.toolName}` : ""}${m.pinned ? " PINNED" : ""}] ~${m.tokenEstimate}t :: ${m.content.slice(0, 80).replace(/\s+/g, " ")}`,
        )
        .join("\n");
      return {
        action: "inspect",
        affectedIds: [],
        tokensBefore,
        tokensAfter: tokensBefore,
        tokensSaved: 0,
        detail: listing,
      };
    }

    const targets = new Set(params.messageIds ?? []);
    const affectedIds: string[] = [];

    if (params.action === "pin") {
      for (const msg of this.messages) {
        if (targets.has(msg.id) && !msg.evicted) {
          msg.pinned = true;
          affectedIds.push(msg.id);
        }
      }
      return {
        action: "pin",
        affectedIds,
        tokensBefore,
        tokensAfter: this.totalTokens(),
        tokensSaved: 0,
        detail: `Pinned ${affectedIds.length} message(s): ${affectedIds.join(", ")}`,
      };
    }

    if (params.action === "evict") {
      for (const msg of this.messages) {
        // Never evict system prompt (m1) or pinned invariants
        if (targets.has(msg.id) && msg.id !== "m1" && !msg.pinned && !msg.evicted) {
          const note = params.summary ?? "evicted by model to keep context clean";
          msg.content = `[EVICTED ${msg.id} (${msg.tokenEstimate}t) -> ${note}]`;
          msg.tokenEstimate = estimateTokens(msg.content);
          affectedIds.push(msg.id);
        }
      }
      const tokensAfter = this.totalTokens();
      return {
        action: "evict",
        affectedIds,
        tokensBefore,
        tokensAfter,
        tokensSaved: Math.max(0, tokensBefore - tokensAfter),
        detail: `Evicted ${affectedIds.length} message(s), reclaimed ${Math.max(0, tokensBefore - tokensAfter)} tokens`,
      };
    }

    // compact (keep assistant tool_use <-> tool_result pairs strictly atomic so LLM APIs never reject orphaned tool_call_ids)
    const expandedTargets = new Set<string>(targets);
    const evictedCallIds = new Set<string>();
    for (const msg of this.messages) {
      if (expandedTargets.has(msg.id) && msg.id !== "m1" && !msg.pinned && !msg.evicted) {
        for (const tc of msg.toolCalls ?? []) {
          evictedCallIds.add(tc.id);
        }
        if (msg.role === "tool" && msg.toolCallId) {
          evictedCallIds.add(msg.toolCallId);
        }
      }
    }
    if (evictedCallIds.size > 0) {
      for (const msg of this.messages) {
        if (msg.id === "m1" || msg.pinned || msg.evicted) continue;
        if (msg.role === "tool" && msg.toolCallId && evictedCallIds.has(msg.toolCallId)) {
          expandedTargets.add(msg.id);
        }
        if (msg.toolCalls?.some((tc) => evictedCallIds.has(tc.id))) {
          expandedTargets.add(msg.id);
        }
      }
    }

    const summaryText =
      params.summary?.trim() || "Compacted prior exploration steps.";
    for (const msg of this.messages) {
      if (expandedTargets.has(msg.id) && msg.id !== "m1" && !msg.pinned && !msg.evicted) {
        msg.evicted = true;
        affectedIds.push(msg.id);
      }
    }
    if (affectedIds.length > 0) {
      this.idCounter += 1;
      const compactedMsg: AgentMessage = {
        id: `m${this.idCounter}`,
        role: "user",
        content: `[COMPACTED MEMORY (${affectedIds.join(", ")})]: ${summaryText}`,
        pinned: true,
        evicted: false,
        summaryOf: affectedIds,
        tokenEstimate: estimateTokens(summaryText) + 12,
        timestamp: new Date().toISOString(),
      };
      // Insert compacted summary right after system prompt + user task
      const insertAt = Math.min(2, this.messages.length);
      this.messages.splice(insertAt, 0, compactedMsg);
    }

    const tokensAfter = this.totalTokens();
    return {
      action: "compact",
      affectedIds,
      tokensBefore,
      tokensAfter,
      tokensSaved: Math.max(0, tokensBefore - tokensAfter),
      detail: `Compacted ${affectedIds.length} messages into summary; saved ${Math.max(0, tokensBefore - tokensAfter)} tokens`,
    };
  }

  /**
   * Emergency safety valve only if the model forgets to self-compact above 85% window.
   */
  autoSafetyCompact(contextWindow: number): MemoryMutationResult | null {
    if (this.totalTokens() < contextWindow * 0.85) {
      return null;
    }
    const candidates = this.getActiveMessages()
      .slice(2, -4)
      .filter((m) => !m.pinned)
      .map((m) => m.id);
    if (candidates.length === 0) return null;
    return this.mutate({
      action: "compact",
      messageIds: candidates,
      summary: "Emergency safety compaction triggered at >85% context capacity.",
    });
  }
}
