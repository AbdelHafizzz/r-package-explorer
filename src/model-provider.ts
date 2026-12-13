import { createHash } from "node:crypto";

export type ModelMessage = { role: "system" | "user" | "assistant"; content: string };
export type Usage = { inputTokens?: number; outputTokens?: number };
export type EmbeddingResult = { vector: number[]; usage?: Usage };
export type GenerationResult = { text: string; usage?: Usage };
export type GenerationOptions = { json?: boolean; temperature?: number; seed?: number; contextTokens?: number; maxTokens?: number };

export interface ModelProvider {
  readonly name: string;
  readonly embeddingModel: string;
  readonly generationModel: string;
  modelDigest(model: string): Promise<string>;
  embed(input: string, signal?: AbortSignal): Promise<EmbeddingResult>;
  generate(messages: ModelMessage[], signal?: AbortSignal, options?: GenerationOptions): Promise<GenerationResult>;
}

export function hashModelInput(value: unknown): string {
  const canonical = (v: unknown): unknown => Array.isArray(v) ? v.map(canonical) :
    v && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, item]) => [k, canonical(item)])) : v;
  return createHash("sha256").update(JSON.stringify(canonical(value))).digest("hex");
}

function requireConfigured(value: string | undefined, name: string, fallback: string) {
  const result = value?.trim() || fallback;
  if (/^[<>]|your[_ -]/i.test(result)) throw new Error(`${name} is a placeholder`);
  return result;
}

function finiteVector(value: unknown): number[] {
  if (!Array.isArray(value) || value.length === 0 || !value.every(v => typeof v === "number" && Number.isFinite(v))) {
    throw new Error("Provider returned an invalid embedding vector");
  }
  return value as number[];
}

function usageFrom(value: unknown): Usage | undefined {
  if (!value || typeof value !== "object") return undefined;
  const row = value as Record<string, unknown>;
  const inputTokens = typeof row.prompt_eval_count === "number" ? row.prompt_eval_count :
    typeof row.prompt_tokens === "number" ? row.prompt_tokens : undefined;
  const outputTokens = typeof row.eval_count === "number" ? row.eval_count :
    typeof row.completion_tokens === "number" ? row.completion_tokens : undefined;
  return inputTokens === undefined && outputTokens === undefined ? undefined : { inputTokens, outputTokens };
}

async function postJSON(baseURL: string, path: string, body: unknown, timeoutMs: number, signal?: AbortSignal) {
  const url = new URL(path, baseURL.endsWith("/") ? baseURL : baseURL + "/");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("Model request timed out")), timeoutMs);
  const abort = () => controller.abort(signal?.reason);
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  try {
    const response = await fetch(url, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(body), signal: controller.signal
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Model endpoint returned HTTP ${response.status}`);
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Model endpoint returned no body");
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 4 * 1024 * 1024) {
        await reader.cancel();
        throw new Error("Model response exceeds 4 MiB limit");
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

export class OllamaProvider implements ModelProvider {
  readonly name = "ollama";
  readonly baseURL: string;
  readonly embeddingModel: string;
  readonly generationModel: string;
  readonly timeoutMs: number;

  constructor(config: {
    baseURL?: string; embeddingModel?: string; generationModel?: string; timeoutMs?: number;
  } = {}) {
    this.baseURL = config.baseURL || process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
    this.embeddingModel = requireConfigured(config.embeddingModel || process.env.EMBEDDING_MODEL,
      "EMBEDDING_MODEL", "nomic-embed-text");
    this.generationModel = requireConfigured(config.generationModel || process.env.GENERATION_MODEL,
      "GENERATION_MODEL", "qwen2.5:7b");
    this.timeoutMs = config.timeoutMs || Number(process.env.MODEL_TIMEOUT_MS || 120_000);
    const url = new URL(this.baseURL);
    if (!(["http:", "https:"].includes(url.protocol)) || url.username || url.password) {
      throw new Error("OLLAMA_BASE_URL must be an HTTP(S) URL without embedded credentials");
    }
    if (!Number.isInteger(this.timeoutMs) || this.timeoutMs < 1000 || this.timeoutMs > 600_000) {
      throw new Error("MODEL_TIMEOUT_MS must be between 1000 and 600000");
    }
  }

  async embed(input: string, signal?: AbortSignal): Promise<EmbeddingResult> {
    if (!input.trim()) throw new Error("Embedding input cannot be empty");
    const value = await postJSON(this.baseURL, "/api/embed", {
      model: this.embeddingModel, input, truncate: false
    }, this.timeoutMs, signal);
    const vectors = value.embeddings;
    if (!Array.isArray(vectors) || vectors.length !== 1) throw new Error("Ollama returned an unexpected embedding response");
    return { vector: finiteVector(vectors[0]), usage: usageFrom(value) };
  }

  async modelDigest(model: string): Promise<string> {
    const response = await fetch(new URL("/api/tags", this.baseURL), { signal: AbortSignal.timeout(this.timeoutMs) });
    if (!response.ok) throw new Error(`Model metadata returned HTTP ${response.status}`);
    const value = await response.json() as { models?: Array<{ name: string; digest: string }> };
    const entry = value.models?.find(m => m.name === model || m.name === `${model}:latest`);
    if (!entry || !/^[0-9a-f]{64}$/.test(entry.digest)) throw new Error("Model digest is unavailable; download the configured model");
    return entry.digest;
  }

  async generate(messages: ModelMessage[], signal?: AbortSignal, options?: GenerationOptions): Promise<GenerationResult> {
    if (messages.length === 0 || messages.some(m => !m.content.trim())) throw new Error("Generation requires nonempty messages");
    const value = await postJSON(this.baseURL, "/api/chat", {
      model: this.generationModel, messages, stream: false,
      ...(options ? { format: options.json ? "json" : undefined, options: {
        temperature: options.temperature, seed: options.seed, num_ctx: options.contextTokens, num_predict: options.maxTokens
      } } : {})
    }, this.timeoutMs, signal);
    const message = value.message as Record<string, unknown> | undefined;
    if (typeof message?.content !== "string" || !message.content.trim()) throw new Error("Ollama returned an empty generation");
    return { text: message.content, usage: usageFrom(value) };
  }
}

export type ModelProviderName = "ollama";
export function createModelProvider(name = process.env.MODEL_PROVIDER || "ollama"): ModelProvider {
  if (name === "ollama") return new OllamaProvider();
  throw new Error(`Unsupported MODEL_PROVIDER: ${name}`);
}
