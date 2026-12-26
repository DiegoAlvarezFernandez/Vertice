import type { TokenUsage } from "../types";

export interface RawInteractionUsage {
  total_input_tokens?: number | null;
  total_output_tokens?: number | null;
  total_tokens?: number | null;
  input_tokens?: number | null;
  output_tokens?: number | null;
  prompt_token_count?: number | null;
  candidates_token_count?: number | null;
  total_token_count?: number | null;
}

export function createEmptyTokenUsage(): TokenUsage {
  return {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    requests: 0,
    estimated: false,
  };
}

/**
 * Pure character-based token estimate (~4 chars/token typical for mixed Spanish/code).
 * Used strictly as fallback when the provider response omits usage metadata.
 */
export function estimateTokensFromText(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  return Math.max(1, Math.ceil(clean.length / 4));
}

function toSafePositiveInt(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value);
}

/**
 * Normalizes token usage from @google/genai Interactions API response.
 * Falls back cleanly to transparent estimation flagged with `estimated: true`.
 */
export function extractInteractionUsage(
  rawUsage: RawInteractionUsage | null | undefined,
  promptText: string,
  outputText: string
): TokenUsage {
  const inputRaw =
    toSafePositiveInt(rawUsage?.total_input_tokens) ??
    toSafePositiveInt(rawUsage?.input_tokens) ??
    toSafePositiveInt(rawUsage?.prompt_token_count);

  const outputRaw =
    toSafePositiveInt(rawUsage?.total_output_tokens) ??
    toSafePositiveInt(rawUsage?.output_tokens) ??
    toSafePositiveInt(rawUsage?.candidates_token_count);

  const totalRaw =
    toSafePositiveInt(rawUsage?.total_tokens) ??
    toSafePositiveInt(rawUsage?.total_token_count);

  if (inputRaw !== null || outputRaw !== null || totalRaw !== null) {
    const inputTokens = inputRaw ?? Math.max(0, (totalRaw ?? 0) - (outputRaw ?? 0));
    const outputTokens = outputRaw ?? Math.max(0, (totalRaw ?? 0) - inputTokens);
    const totalTokens = totalRaw ?? inputTokens + outputTokens;
    return {
      inputTokens,
      outputTokens,
      totalTokens: Math.max(totalTokens, inputTokens + outputTokens),
      requests: 1,
      estimated: false,
    };
  }

  const inputTokens = estimateTokensFromText(promptText);
  const outputTokens = estimateTokensFromText(outputText);
  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    requests: 1,
    estimated: true,
  };
}

export function mergeTokenUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    totalTokens: a.totalTokens + b.totalTokens,
    requests: a.requests + b.requests,
    estimated: a.estimated || b.estimated,
  };
}

export function sanitizeTokenUsage(value: unknown): TokenUsage {
  if (!value || typeof value !== "object") return createEmptyTokenUsage();
  const obj = value as Partial<TokenUsage>;
  const inputTokens = toSafePositiveInt(obj.inputTokens) ?? 0;
  const outputTokens = toSafePositiveInt(obj.outputTokens) ?? 0;
  const totalTokens = toSafePositiveInt(obj.totalTokens) ?? inputTokens + outputTokens;
  const requests = toSafePositiveInt(obj.requests) ?? 0;
  return {
    inputTokens,
    outputTokens,
    totalTokens: Math.max(totalTokens, inputTokens + outputTokens),
    requests,
    estimated: Boolean(obj.estimated),
  };
}

export function formatTokenCount(count: number): string {
  const safe = Number.isFinite(count) && count > 0 ? Math.round(count) : 0;
  return safe.toLocaleString("es-ES");
}

export function formatTokenCompact(count: number): string {
  const safe = Number.isFinite(count) && count > 0 ? Math.round(count) : 0;
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(2).replace(".", ",")} M`;
  }
  if (safe >= 10_000) {
    return `${(safe / 1_000).toFixed(1).replace(".", ",")} k`;
  }
  return safe.toLocaleString("es-ES");
}

/**
 * Transparent reference estimate using typical flash-tier rates
 * ($0.15 / 1M input tokens, $0.60 / 1M output tokens) for informational visibility.
 */
export function estimateReferenceCostUsd(usage: TokenUsage): number {
  const inputCost = (usage.inputTokens / 1_000_000) * 0.15;
  const outputCost = (usage.outputTokens / 1_000_000) * 0.6;
  return inputCost + outputCost;
}

export function formatUsdEstimate(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return "$0,0000";
  if (usd < 0.01) return `$${usd.toFixed(4).replace(".", ",")}`;
  return `$${usd.toFixed(3).replace(".", ",")}`;
}
