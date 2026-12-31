import type { AgentMessage, LLMResponse, ModelSpec, ToolCall, ToolDefinition } from "../types.ts";
import { estimateTokens } from "../memory.ts";

export interface LLMProvider {
  complete(params: {
    model: ModelSpec;
    messages: AgentMessage[];
    tools: ToolDefinition[];
    roleContext?: "generator" | "verifier" | "distiller";
    mode?: "aegis" | "naive_baseline";
  }): Promise<LLMResponse>;
}

const RETRYABLE_HTTP_STATUSES = new Set([429, 502, 503, 504]);

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  maxRetries = 2,
  timeoutMs = 60_000,
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!RETRYABLE_HTTP_STATUSES.has(res.status) || attempt === maxRetries) {
        return res;
      }
      const backoffMs = 500 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, backoffMs));
    } catch (err) {
      lastErr = err;
      if (attempt === maxRetries) throw err;
      const backoffMs = 500 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, backoffMs));
    }
  }
  throw lastErr ?? new Error(`Failed to fetch ${url}`);
}

/**
 * Native fetch-based provider supporting OpenAI, OpenRouter, Ollama (OpenAI-compatible),
 * Anthropic Messages API (with proper multi-tool_result merging + prompt caching),
 * and Google Gemini API (with native functionCall/functionResponse parts).
 */
export class HttpLLMProvider implements LLMProvider {
  async complete(params: {
    model: ModelSpec;
    messages: AgentMessage[];
    tools: ToolDefinition[];
  }): Promise<LLMResponse> {
    const started = Date.now();
    switch (params.model.provider) {
      case "openai":
      case "deepseek":
      case "openrouter":
      case "ollama":
      case "aegislm":
        return this.callOpenAICompatible(params.model, params.messages, params.tools, started);
      case "anthropic":
        return this.callAnthropic(params.model, params.messages, params.tools, started);
      case "gemini":
        return this.callGemini(params.model, params.messages, params.tools, started);
      default:
        throw new Error(`Unsupported HTTP provider: ${params.model.provider}`);
    }
  }

  private async callOpenAICompatible(
    model: ModelSpec,
    messages: AgentMessage[],
    tools: ToolDefinition[],
    started: number,
  ): Promise<LLMResponse> {
    let baseUrl = "https://api.openai.com/v1";
    let apiKey = process.env.OPENAI_API_KEY ?? "";
    if (model.provider === "deepseek") {
      baseUrl = "https://api.deepseek.com/v1";
      apiKey = process.env.DEEPSEEK_API_KEY ?? "";
    } else if (model.provider === "openrouter") {
      baseUrl = "https://openrouter.ai/api/v1";
      apiKey = process.env.OPENROUTER_API_KEY ?? "";
    } else if (model.provider === "ollama") {
      baseUrl = (process.env.OLLAMA_BASE_URL ?? "http://127.0.0.1:11434").replace(/\/$/, "") + "/v1";
      apiKey = "ollama";
    } else if (model.provider === "aegislm") {
      baseUrl = (process.env.AEGISLM_BASE_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "") + "/v1";
      apiKey = process.env.AEGISLM_API_KEY ?? "aegislm-local";
    }

    const mappedMessages = messages.map((m) => {
      if (m.role === "tool") {
        return { role: "tool", tool_call_id: m.toolCallId ?? "call_0", content: m.content };
      }
      if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
        return {
          role: "assistant",
          content: m.content || null,
          tool_calls: m.toolCalls.map((tc) => ({
            id: tc.id,
            type: "function",
            function: { name: tc.name, arguments: JSON.stringify(tc.args) },
          })),
        };
      }
      return { role: m.role, content: m.content };
    });

    const body: Record<string, unknown> = {
      model: model.model,
      messages: mappedMessages,
      temperature: 0.1,
    };
    if (tools.length > 0) {
      body.tools = tools.map((t) => ({
        type: "function",
        function: { name: t.name, description: t.description, parameters: t.parameters },
      }));
    }

    const res = await fetchWithRetry(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      throw new Error(`${model.provider} API error (${res.status}): ${await res.text()}`);
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string | null;
          tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
        };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
    };

    const msg = data.choices?.[0]?.message;
    const toolCalls: ToolCall[] = (msg?.tool_calls ?? []).map((tc) => ({
      id: tc.id,
      name: tc.function.name,
      args: safeParseJson(tc.function.arguments),
    }));

    return {
      text: msg?.content ?? "",
      toolCalls,
      usage: {
        inputTokens: data.usage?.prompt_tokens ?? estimateMessagesTokens(messages),
        outputTokens: data.usage?.completion_tokens ?? estimateTokens(msg?.content ?? ""),
        cachedInputTokens: data.usage?.prompt_tokens_details?.cached_tokens ?? 0,
      },
      modelUsed: model,
      latencyMs: Date.now() - started,
    };
  }

  private async callAnthropic(
    model: ModelSpec,
    messages: AgentMessage[],
    tools: ToolDefinition[],
    started: number,
  ): Promise<LLMResponse> {
    const systemMsg = messages.find((m) => m.role === "system")?.content ?? "";

    // Merge consecutive tool results into a single `user` message (required by Anthropic API)
    const chatMsgs: Array<{ role: "user" | "assistant"; content: Array<Record<string, unknown>> }> = [];
    for (const m of messages.filter((x) => x.role !== "system")) {
      if (m.role === "tool") {
        const block = {
          type: "tool_result",
          tool_use_id: m.toolCallId ?? "call_0",
          content: m.content,
        };
        const prev = chatMsgs[chatMsgs.length - 1];
        if (prev && prev.role === "user") {
          prev.content.push(block);
        } else {
          chatMsgs.push({ role: "user", content: [block] });
        }
      } else if (m.role === "assistant") {
        const blocks: Array<Record<string, unknown>> = [];
        if (m.content) blocks.push({ type: "text", text: m.content });
        for (const tc of m.toolCalls ?? []) {
          blocks.push({ type: "tool_use", id: tc.id, name: tc.name, input: tc.args });
        }
        chatMsgs.push({ role: "assistant", content: blocks.length > 0 ? blocks : [{ type: "text", text: "" }] });
      } else {
        const block = { type: "text", text: m.content };
        const prev = chatMsgs[chatMsgs.length - 1];
        if (prev && prev.role === "user") {
          prev.content.push(block);
        } else {
          chatMsgs.push({ role: "user", content: [block] });
        }
      }
    }

    const res = await fetchWithRetry("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: model.model,
        max_tokens: 4096,
        system: [{ type: "text", text: systemMsg, cache_control: { type: "ephemeral" } }],
        messages: chatMsgs,
        tools: tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.parameters,
        })),
      }),
    });

    if (!res.ok) {
      throw new Error(`Anthropic API error (${res.status}): ${await res.text()}`);
    }

    const data = (await res.json()) as {
      content?: Array<{ type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }>;
      usage?: { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number };
    };

    const texts: string[] = [];
    const toolCalls: ToolCall[] = [];
    for (const block of data.content ?? []) {
      if (block.type === "text" && block.text) texts.push(block.text);
      if (block.type === "tool_use" && block.name) {
        toolCalls.push({ id: block.id ?? `call_${toolCalls.length}`, name: block.name, args: block.input ?? {} });
      }
    }

    return {
      text: texts.join("\n"),
      toolCalls,
      usage: {
        inputTokens: data.usage?.input_tokens ?? estimateMessagesTokens(messages),
        outputTokens: data.usage?.output_tokens ?? estimateTokens(texts.join("\n")),
        cachedInputTokens: data.usage?.cache_read_input_tokens ?? 0,
      },
      modelUsed: model,
      latencyMs: Date.now() - started,
    };
  }

  private async callGemini(
    model: ModelSpec,
    messages: AgentMessage[],
    tools: ToolDefinition[],
    started: number,
  ): Promise<LLMResponse> {
    const apiKey = process.env.GEMINI_API_KEY ?? "";
    const systemMsg = messages.find((m) => m.role === "system")?.content ?? "";

    const contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> = [];
    for (const m of messages.filter((x) => x.role !== "system")) {
      if (m.role === "assistant") {
        const parts: Array<Record<string, unknown>> = [];
        if (m.content) parts.push({ text: m.content });
        for (const tc of m.toolCalls ?? []) {
          parts.push({ functionCall: { name: tc.name, args: tc.args } });
        }
        contents.push({ role: "model", parts: parts.length > 0 ? parts : [{ text: "" }] });
      } else if (m.role === "tool") {
        const part = {
          functionResponse: {
            name: m.toolName ?? "tool",
            response: { output: m.content },
          },
        };
        const prev = contents[contents.length - 1];
        if (prev && prev.role === "user") {
          prev.parts.push(part);
        } else {
          contents.push({ role: "user", parts: [part] });
        }
      } else {
        const prev = contents[contents.length - 1];
        if (prev && prev.role === "user") {
          prev.parts.push({ text: m.content });
        } else {
          contents.push({ role: "user", parts: [{ text: m.content }] });
        }
      }
    }

    const body: Record<string, unknown> = {
      systemInstruction: { parts: [{ text: systemMsg }] },
      contents,
    };
    if (tools.length > 0) {
      body.tools = [
        {
          functionDeclarations: tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: t.parameters,
          })),
        },
      ];
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetchWithRetry(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      throw new Error(`Gemini API error (${res.status}): ${await res.text()}`);
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; functionCall?: { name: string; args?: Record<string, unknown> } }> };
      }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; cachedContentTokenCount?: number };
    };

    const parts = data.candidates?.[0]?.content?.parts ?? [];
    const texts: string[] = [];
    const toolCalls: ToolCall[] = [];
    for (const part of parts) {
      if (part.text) texts.push(part.text);
      if (part.functionCall) {
        toolCalls.push({
          id: `gem_${Date.now()}_${toolCalls.length}`,
          name: part.functionCall.name,
          args: part.functionCall.args ?? {},
        });
      }
    }

    return {
      text: texts.join("\n"),
      toolCalls,
      usage: {
        inputTokens: data.usageMetadata?.promptTokenCount ?? estimateMessagesTokens(messages),
        outputTokens: data.usageMetadata?.candidatesTokenCount ?? estimateTokens(texts.join("\n")),
        cachedInputTokens: data.usageMetadata?.cachedContentTokenCount ?? 0,
      },
      modelUsed: model,
      latencyMs: Date.now() - started,
    };
  }
}

function safeParseJson(raw: string): Record<string, unknown> {
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function estimateMessagesTokens(messages: AgentMessage[]): number {
  return messages.reduce((sum, m) => sum + m.tokenEstimate, 0);
}
