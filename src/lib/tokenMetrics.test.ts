import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createEmptyTokenUsage,
  estimateReferenceCostUsd,
  estimateTokensFromText,
  extractInteractionUsage,
  formatTokenCompact,
  formatTokenCount,
  formatUsdEstimate,
  mergeTokenUsage,
  sanitizeTokenUsage,
} from "./tokenMetrics";

test("createEmptyTokenUsage returns zeroed non-estimated object", () => {
  const usage = createEmptyTokenUsage();
  assert.deepEqual(usage, {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    requests: 0,
    estimated: false,
  });
});

test("estimateTokensFromText returns 0 for blank text and positive count otherwise", () => {
  assert.equal(estimateTokensFromText(""), 0);
  assert.equal(estimateTokensFromText("    \n "), 0);
  assert.equal(estimateTokensFromText("hola"), 1);
  assert.equal(estimateTokensFromText("a".repeat(40)), 10);
});

test("extractInteractionUsage reads official total_input_tokens/total_output_tokens", () => {
  const usage = extractInteractionUsage(
    { total_input_tokens: 120, total_output_tokens: 340, total_tokens: 460 },
    "prompt",
    "output"
  );
  assert.equal(usage.inputTokens, 120);
  assert.equal(usage.outputTokens, 340);
  assert.equal(usage.totalTokens, 460);
  assert.equal(usage.requests, 1);
  assert.equal(usage.estimated, false);
});

test("extractInteractionUsage supports alternate token field names", () => {
  const usage = extractInteractionUsage(
    { prompt_token_count: 50, candidates_token_count: 75 },
    "ignored",
    "ignored"
  );
  assert.equal(usage.inputTokens, 50);
  assert.equal(usage.outputTokens, 75);
  assert.equal(usage.totalTokens, 125);
  assert.equal(usage.estimated, false);
});

test("extractInteractionUsage falls back to estimated tokens when metadata missing", () => {
  const usage = extractInteractionUsage(undefined, "12345678", "123456789012");
  assert.equal(usage.inputTokens, 2);
  assert.equal(usage.outputTokens, 3);
  assert.equal(usage.totalTokens, 5);
  assert.equal(usage.requests, 1);
  assert.equal(usage.estimated, true);
});

test("mergeTokenUsage accumulates counters and preserves estimated flag", () => {
  const a = extractInteractionUsage(
    { total_input_tokens: 100, total_output_tokens: 200, total_tokens: 300 },
    "",
    ""
  );
  const b = extractInteractionUsage(null, "12345678", "12345678");
  const merged = mergeTokenUsage(a, b);
  assert.equal(merged.inputTokens, 102);
  assert.equal(merged.outputTokens, 202);
  assert.equal(merged.totalTokens, 304);
  assert.equal(merged.requests, 2);
  assert.equal(merged.estimated, true);
});

test("sanitizeTokenUsage handles corrupt or negative inputs safely", () => {
  assert.deepEqual(sanitizeTokenUsage(null), createEmptyTokenUsage());
  const sanitized = sanitizeTokenUsage({
    inputTokens: -5,
    outputTokens: 40,
    totalTokens: 10,
    requests: 2,
    estimated: true,
  });
  assert.equal(sanitized.inputTokens, 0);
  assert.equal(sanitized.outputTokens, 40);
  assert.equal(sanitized.totalTokens, 40);
  assert.equal(sanitized.requests, 2);
  assert.equal(sanitized.estimated, true);
});

test("formatting helpers produce clean Spanish locale output", () => {
  assert.equal(formatTokenCount(0), "0");
  assert.equal(formatTokenCount(-12), "0");
  assert.ok(formatTokenCount(1250).includes("250"));
  assert.equal(formatTokenCompact(1_500_000), "1,50 M");
  assert.equal(formatTokenCompact(12_400), "12,4 k");

  const cost = estimateReferenceCostUsd({
    inputTokens: 1_000_000,
    outputTokens: 1_000_000,
    totalTokens: 2_000_000,
    requests: 10,
    estimated: false,
  });
  assert.ok(Math.abs(cost - 0.75) < 1e-9);
  assert.equal(formatUsdEstimate(0), "$0,0000");
  assert.equal(formatUsdEstimate(cost), "$0,750");
});
