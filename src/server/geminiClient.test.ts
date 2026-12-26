import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createAbortError,
  isAbortError,
  isRetryableError,
  isTimeoutError,
  shouldFallbackToNonStreaming,
  withTimeoutAndAbort,
} from "./geminiClient.ts";

describe("geminiClient error classification", () => {
  it("classifies structured HTTP status codes without relying on message text", () => {
    assert.equal(isRetryableError({ status: 429, message: "custom" }), true);
    assert.equal(isRetryableError({ statusCode: 503, message: "busy" }), true);
    assert.equal(isRetryableError({ error: { status: 502 }, message: "x" }), true);
    assert.equal(isRetryableError({ response: { status: 504 }, message: "x" }), true);
    assert.equal(isRetryableError({ status: 500, message: "err" }), true);

    assert.equal(isRetryableError({ status: 400, message: "bad request" }), false);
    assert.equal(isRetryableError({ status: 401, message: "unauthorized" }), false);
    assert.equal(isRetryableError({ status: 403, message: "forbidden" }), false);
    assert.equal(isRetryableError({ status: 404, message: "not found" }), false);
  });

  it("classifies network codes as retryable and aborts as non-retryable", () => {
    assert.equal(isRetryableError({ code: "ECONNRESET", message: "reset" }), true);
    assert.equal(isRetryableError({ code: "ETIMEDOUT", message: "timed out" }), true);
    assert.equal(isRetryableError({ cause: { code: "EPIPE" } }), true);

    const abortErr = createAbortError();
    assert.equal(isAbortError(abortErr), true);
    assert.equal(isRetryableError(abortErr), false);
    assert.equal(isRetryableError({ name: "AbortError", message: "503 fake" }), false);
  });

  it("detects timeout errors via name, code, or message", () => {
    const byName = new Error("lento");
    byName.name = "TimeoutError";
    assert.equal(isTimeoutError(byName), true);
    assert.equal(isTimeoutError({ code: "ETIMEDOUT", message: "x" }), true);
    assert.equal(isTimeoutError(new Error("La solicitud superó el tiempo límite (90 s).")), true);
    assert.equal(isTimeoutError(new Error("Invalid API key")), false);
  });
});

describe("withTimeoutAndAbort", () => {
  it("rejects immediately when signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const sdkPromise = new Promise<string>(() => {
      // never settles
    });

    await assert.rejects(
      () => withTimeoutAndAbort(sdkPromise, 5000, "test", controller.signal),
      (err: unknown) => isAbortError(err)
    );
  });

  it("aborts in-flight promise immediately and discards late resolution or rejection", async () => {
    const controller = new AbortController();
    let rejectLate!: (reason?: unknown) => void;
    const sdkPromise = new Promise<string>((_resolve, reject) => {
      rejectLate = reject;
    });

    const wrapped = withTimeoutAndAbort(sdkPromise, 5000, "test", controller.signal);
    controller.abort();

    await assert.rejects(
      () => wrapped,
      (err: unknown) => isAbortError(err)
    );

    // Late rejection must be safely discarded without unhandledRejection
    rejectLate(new Error("late failure after abort"));
    await new Promise((r) => setTimeout(r, 15));
  });

  it("rejects with TimeoutError when timeout expires before SDK settles", async () => {
    const sdkPromise = new Promise<string>((resolve) => {
      const t = setTimeout(() => resolve("too late"), 120);
      t.unref?.();
    });

    await assert.rejects(
      () => withTimeoutAndAbort(sdkPromise, 20, "La llamada"),
      (err: unknown) => isTimeoutError(err)
    );
  });
});

describe("shouldFallbackToNonStreaming", () => {
  it("never falls back on AbortError, aborted signal, TimeoutError, 401/403, 429, or retryable errors", () => {
    const abortErr = createAbortError();
    assert.equal(shouldFallbackToNonStreaming(abortErr, undefined, false), false);

    const controller = new AbortController();
    controller.abort();
    assert.equal(
      shouldFallbackToNonStreaming(new Error("streaming is not supported"), controller.signal, false),
      false
    );

    const timeoutErr = new Error("La solicitud al agente superó el tiempo límite (90 s).");
    timeoutErr.name = "TimeoutError";
    assert.equal(shouldFallbackToNonStreaming(timeoutErr, undefined, false), false);
    assert.equal(shouldFallbackToNonStreaming({ code: "ETIMEDOUT", message: "timed out" }, undefined, false), false);

    assert.equal(shouldFallbackToNonStreaming({ status: 400, message: "bad request" }, undefined, false), false);
    assert.equal(shouldFallbackToNonStreaming({ status: 401, message: "unauthorized" }, undefined, false), false);
    assert.equal(shouldFallbackToNonStreaming({ status: 403, message: "forbidden" }, undefined, false), false);
    assert.equal(shouldFallbackToNonStreaming({ status: 404, message: "not found" }, undefined, false), false);
    assert.equal(shouldFallbackToNonStreaming({ status: 429, message: "quota exceeded" }, undefined, false), false);
    assert.equal(shouldFallbackToNonStreaming({ status: 503, message: "unavailable" }, undefined, false), false);
    assert.equal(shouldFallbackToNonStreaming({ code: "ECONNRESET", message: "reset" }, undefined, false), false);

    // Even explicit unsupported-stream message must NOT fall back once chunks were emitted
    assert.equal(
      shouldFallbackToNonStreaming(new Error("streaming is not supported"), undefined, true),
      false
    );
    // Generic/ambiguous errors must NOT silently double wait time
    assert.equal(shouldFallbackToNonStreaming(new Error("Unexpected internal failure"), undefined, false), false);
  });

  it("falls back only on explicit unsupported streaming or incompatible stream format before any chunk", () => {
    assert.equal(
      shouldFallbackToNonStreaming(new Error("Streaming is not supported by this endpoint"), undefined, false),
      true
    );
    assert.equal(
      shouldFallbackToNonStreaming(new TypeError("stream[Symbol.asyncIterator] is not a function"), undefined, false),
      true
    );
    assert.equal(
      shouldFallbackToNonStreaming(new Error("Malformed SSE stream format received"), undefined, false),
      true
    );
  });
});

