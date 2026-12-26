import { GoogleGenAI } from "@google/genai";
import type { TokenUsage } from "../types";
import { extractInteractionUsage, type RawInteractionUsage } from "../lib/tokenMetrics";

export const DEFAULT_MODEL = process.env.GEMINI_MODEL?.trim() || "gemini-helium";
const REQUEST_TIMEOUT_MS = 90_000;
const USER_AGENT_HEADER = "vertice-studio";
const RETRYABLE_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);
const RETRYABLE_NET_CODES = new Set(["ECONNRESET", "ETIMEDOUT", "EPIPE", "ENOTFOUND"]);

let cachedClient: GoogleGenAI | null = null;
let cachedKey: string | undefined;

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "No se encontró GEMINI_API_KEY en el servidor. Configura la clave en Settings > Secrets."
    );
  }
  if (!cachedClient || cachedKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": USER_AGENT_HEADER } },
    });
    cachedKey = apiKey;
  }
  return cachedClient;
}

export interface TextCallOptions {
  systemInstruction: string;
  prompt: string;
  thinkingLevel?: "minimal" | "low" | "medium" | "high";
  maxRetries?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onUsage?: (usage: TokenUsage) => void;
  onProgress?: (charsReceived: number, deltaText: string, accumulatedText: string) => void;
}

export function createAbortError(message = "Solicitud cancelada por el usuario."): Error {
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

export function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { name?: unknown; code?: unknown; message?: unknown };
  if (e.name === "AbortError") return true;
  if (e.code === "ABORT_ERR") return true;
  if (typeof e.message === "string" && /cancelad[oa] por el usuario/i.test(e.message)) {
    return true;
  }
  return false;
}

export function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { name?: unknown; code?: unknown; message?: unknown };
  if (e.name === "TimeoutError") return true;
  if (e.code === "ETIMEDOUT") return true;
  if (typeof e.message === "string" && /tiempo l[íi]mite|timeout/i.test(e.message)) {
    return true;
  }
  return false;
}

function getStructuredStatus(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const e = error as {
    status?: unknown;
    statusCode?: unknown;
    error?: { status?: unknown; code?: unknown };
    response?: { status?: unknown };
  };
  const candidates = [e.status, e.statusCode, e.error?.status, e.error?.code, e.response?.status];
  for (const val of candidates) {
    if (typeof val === "number" && Number.isInteger(val)) return val;
  }
  return null;
}

function getStructuredCode(error: unknown): string | null {
  if (!error || typeof error !== "object") return null;
  const e = error as {
    code?: unknown;
    cause?: { code?: unknown };
  };
  if (typeof e.code === "string") return e.code.toUpperCase();
  if (e.cause && typeof e.cause.code === "string") return e.cause.code.toUpperCase();
  return null;
}

/**
 * Classifies transient retryable errors using structured HTTP/network metadata first.
 * User-initiated aborts are NEVER retryable.
 */
export function isRetryableError(error: unknown): boolean {
  if (isAbortError(error)) return false;

  const status = getStructuredStatus(error);
  if (status !== null) {
    return RETRYABLE_HTTP_STATUSES.has(status);
  }

  const code = getStructuredCode(error);
  if (code && RETRYABLE_NET_CODES.has(code)) {
    return true;
  }

  if (isTimeoutError(error)) return true;

  const message = error instanceof Error ? error.message : String(error);
  return /\b(429|500|502|503|504)\b|overloaded|RESOURCE_EXHAUSTED|ECONNRESET|ETIMEDOUT/i.test(
    message
  );
}

const NON_FALLBACK_HTTP_STATUSES = new Set([400, 401, 403, 404, 429]);

/**
 * Allows falling back from streaming to a non-streaming call ONLY when no chunk
 * was emitted yet and the error explicitly indicates lack of streaming support
 * or an incompatible stream format. Aborts, timeouts, retryable errors, and
 * client/auth/quota HTTP errors MUST be rethrown for the outer retry loop.
 */
export function shouldFallbackToNonStreaming(
  error: unknown,
  signal: AbortSignal | undefined,
  streamedChunks: boolean
): boolean {
  if (signal?.aborted || streamedChunks || isAbortError(error) || isTimeoutError(error)) {
    return false;
  }
  if (isRetryableError(error)) {
    return false;
  }
  const status = getStructuredStatus(error);
  if (status !== null && NON_FALLBACK_HTTP_STATUSES.has(status)) {
    return false;
  }
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (
    /\b(400|401|403|404|429)\b|API_KEY_INVALID|PERMISSION_DENIED|RESOURCE_EXHAUSTED|UNAUTHENTICATED/i.test(
      message
    )
  ) {
    return false;
  }
  return /(?:stream(?:ing)?\s+(?:is\s+)?not\s+supported|unsupported\s+stream|does\s+not\s+support\s+stream|not\s+async\s+iterable|symbol\.asynciterator|stream\s+format|invalid\s+sse|malformed\s+sse|no\s+soporta\s+stream)/i.test(
    message
  );
}

/**
 * Races an SDK promise against both a timeout and an optional AbortSignal.
 * Note: @google/genai interactions.create does not accept an AbortSignal in this SDK
 * version, so aborting rejects the wrapper immediately, stops retries, and discards
 * any late response returned by the SDK.
 */
export function withTimeoutAndAbort<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) {
    void promise.catch(() => {});
    return Promise.reject(createAbortError());
  }

  return new Promise<T>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(createAbortError());
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      const timeoutErr = new Error(
        `${label} superó el tiempo límite (${Math.round(timeoutMs / 1000)} s).`
      );
      timeoutErr.name = "TimeoutError";
      reject(timeoutErr);
    }, timeoutMs);

    signal?.addEventListener("abort", onAbort, { once: true });

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      }
    );
  });
}

function backoffWithJitter(attempt: number): number {
  const base = 700 * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 250);
  return base + jitter;
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(createAbortError());
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export async function generateText(options: TextCallOptions): Promise<string> {
  if (options.signal?.aborted) throw createAbortError();
  const ai = getGeminiClient();
  const maxRetries = options.maxRetries ?? 2;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  let lastError: unknown;
  let timeoutRetriesUsed = 0;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (options.signal?.aborted) throw createAbortError();
    try {
      let text = "";
      let rawUsage: RawInteractionUsage | null | undefined;
      let streamedChunks = false;

      if (options.onProgress) {
        try {
          const streamResult = await withTimeoutAndAbort(
            (async () => {
              const stream = await ai.interactions.create({
                model: DEFAULT_MODEL,
                input: options.prompt,
                system_instruction: options.systemInstruction,
                generation_config: options.thinkingLevel
                  ? { thinking_level: options.thinkingLevel }
                  : undefined,
                store: false,
                stream: true,
              });

              let accumulated = "";
              let usageSnapshot: RawInteractionUsage | null | undefined;
              for await (const event of stream) {
                if (options.signal?.aborted) throw createAbortError();
                if (event.event_type === "step.delta") {
                  if (event.metadata?.total_usage) {
                    usageSnapshot = event.metadata.total_usage as RawInteractionUsage;
                  }
                  if (event.delta?.type === "text" && event.delta.text) {
                    streamedChunks = true;
                    accumulated += event.delta.text;
                    options.onProgress?.(accumulated.length, event.delta.text, accumulated);
                  }
                } else if (event.event_type === "interaction.completed") {
                  const completedUsage = (
                    event.interaction as unknown as { usage?: RawInteractionUsage | null }
                  )?.usage;
                  if (completedUsage) usageSnapshot = completedUsage;
                }
              }
              return { accumulated, usageSnapshot };
            })(),
            timeoutMs,
            "La solicitud al agente",
            options.signal
          );
          text = streamResult.accumulated;
          rawUsage = streamResult.usageSnapshot;
        } catch (streamErr) {
          if (!shouldFallbackToNonStreaming(streamErr, options.signal, streamedChunks)) {
            throw streamErr;
          }
          // Fall back gracefully to non-streaming only when streaming is explicitly unsupported.
        }
      }

      if (!text) {
        const interaction = await withTimeoutAndAbort(
          ai.interactions.create({
            model: DEFAULT_MODEL,
            input: options.prompt,
            system_instruction: options.systemInstruction,
            generation_config: options.thinkingLevel
              ? { thinking_level: options.thinkingLevel }
              : undefined,
            store: false,
          }),
          timeoutMs,
          "La solicitud al agente",
          options.signal
        );

        if (options.signal?.aborted) throw createAbortError();

        text = interaction.output_text ?? "";
        rawUsage = (interaction as unknown as { usage?: RawInteractionUsage | null }).usage;
        if (options.onProgress && text) {
          options.onProgress(text.length, text, text);
        }
      }

      if (options.signal?.aborted) throw createAbortError();

      if (typeof text !== "string" || !text.trim()) {
        throw new Error("El modelo no devolvió contenido textual.");
      }
      if (options.onUsage) {
        options.onUsage(
          extractInteractionUsage(
            rawUsage,
            `${options.systemInstruction}\n${options.prompt}`,
            text
          )
        );
      }
      return text;
    } catch (error) {
      lastError = error;
      if (options.signal?.aborted || isAbortError(error)) {
        throw createAbortError();
      }
      const timedOut = isTimeoutError(error);
      if (timedOut) {
        // Limit timeout retries to at most 1 short attempt to avoid ~4.5 min hangs
        if (attempt < maxRetries && timeoutRetriesUsed < 1) {
          timeoutRetriesUsed += 1;
          await sleepAbortable(450, options.signal);
          continue;
        }
        throw normalizeGeminiError(error);
      }
      if (attempt < maxRetries && isRetryableError(error)) {
        await sleepAbortable(backoffWithJitter(attempt), options.signal);
        continue;
      }
      throw normalizeGeminiError(error);
    }
  }
  throw normalizeGeminiError(lastError);
}

export async function generateJson<T>(
  systemInstruction: string,
  prompt: string,
  schema: Record<string, unknown>,
  timeoutMs = REQUEST_TIMEOUT_MS,
  onUsage?: (usage: TokenUsage) => void,
  signal?: AbortSignal
): Promise<T> {
  if (signal?.aborted) throw createAbortError();
  const ai = getGeminiClient();
  let lastError: unknown;
  let timeoutRetriesUsed = 0;

  for (let attempt = 0; attempt <= 2; attempt++) {
    if (signal?.aborted) throw createAbortError();
    try {
      const interaction = await withTimeoutAndAbort(
        ai.interactions.create({
          model: DEFAULT_MODEL,
          input: prompt,
          system_instruction: systemInstruction,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema,
          },
          generation_config: { thinking_level: "low" },
          store: false,
        }),
        timeoutMs,
        "La planificación de arquitectura",
        signal
      );

      if (signal?.aborted) throw createAbortError();

      const raw = interaction.output_text?.trim();
      if (!raw) {
        throw new Error("El arquitecto no devolvió un plan JSON.");
      }
      if (onUsage) {
        const rawUsage = (interaction as unknown as { usage?: RawInteractionUsage | null }).usage;
        onUsage(
          extractInteractionUsage(rawUsage, `${systemInstruction}\n${prompt}`, raw)
        );
      }
      return JSON.parse(raw) as T;
    } catch (error) {
      lastError = error;
      if (signal?.aborted || isAbortError(error)) {
        throw createAbortError();
      }
      const timedOut = isTimeoutError(error);
      if (timedOut) {
        if (attempt < 2 && timeoutRetriesUsed < 1) {
          timeoutRetriesUsed += 1;
          await sleepAbortable(450, signal);
          continue;
        }
        throw normalizeGeminiError(error);
      }
      if (attempt < 2 && isRetryableError(error)) {
        await sleepAbortable(backoffWithJitter(attempt), signal);
        continue;
      }
      throw normalizeGeminiError(error);
    }
  }
  throw normalizeGeminiError(lastError);
}

function normalizeGeminiError(error: unknown): Error {
  if (isAbortError(error)) return createAbortError();
  const message = error instanceof Error ? error.message : String(error);
  if (isTimeoutError(error)) {
    return new Error(
      "La solicitud tardó demasiado en responder. Puedes reintentar este archivo desde la lista."
    );
  }
  if (/API_KEY_INVALID|400.*key/i.test(message)) {
    return new Error("La clave de Gemini no es válida. Revísala en Settings > Secrets.");
  }
  if (/PERMISSION_DENIED|403/i.test(message)) {
    return new Error("Acceso denegado a la API de Gemini. Revisa los permisos de tu clave.");
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(message)) {
    return new Error(
      "Se alcanzó el límite de solicitudes de Gemini. Espera unos segundos y reintenta solo el archivo fallido."
    );
  }
  return new Error(message || "Error al comunicarse con Gemini.");
}
