export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export interface UnauthorizedContext {
  url: string;
  method: string;
  attempt: number;
}

export type UnauthorizedHandler = (
  context: UnauthorizedContext
) => Promise<string | null>;

export interface ApiClientConfig {
  storage?: StorageLike | null;
  fetchImpl?: typeof fetch;
  storageKey?: string;
}

export interface ApiFetchOptions {
  /**
   * When false, skips opening the token prompt modal on HTTP 401.
   * Defaults to true for mutating requests (POST, PUT, PATCH, DELETE).
   */
  promptOnUnauthorized?: boolean;
}

export const API_TOKEN_STORAGE_KEY = "vertice_api_token";
export const API_TOKEN_HEADER = "X-Vertice-Token";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function getDefaultSessionStorage(): StorageLike | null {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      return window.sessionStorage;
    }
  } catch {
    // Ignore sandboxed iframe / restricted storage access
  }
  return null;
}

function getRequestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

function getRequestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== "undefined" && input instanceof Request) {
    return input.method.toUpperCase();
  }
  return "GET";
}

function buildHeadersWithToken(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  token: string | null
): Headers {
  const baseHeaders =
    init?.headers ??
    (typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined);
  const headers = new Headers(baseHeaders);
  if (token && !headers.has("authorization")) {
    headers.set(API_TOKEN_HEADER, token);
  }
  return headers;
}

function sanitizeDownloadFilename(raw: string): string | null {
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/]+/g, "_")
    .trim()
    .replace(/^\.+/, "");
  return cleaned || null;
}

/**
 * Extracts a safe filename from a Content-Disposition header (supporting RFC 5987 filename* and quoted/unquoted filename).
 */
export function extractFilenameFromContentDisposition(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const extMatch = headerValue.match(/filename\*\s*=\s*(?:UTF-8''|utf-8'')([^;\s]+)/i);
  if (extMatch?.[1]) {
    try {
      const decoded = decodeURIComponent(extMatch[1].replace(/^["']|["']$/g, ""));
      const safe = sanitizeDownloadFilename(decoded);
      if (safe) return safe;
    } catch {
      // Fall through to standard filename parameter
    }
  }
  const basicMatch = headerValue.match(/filename\s*=\s*(?:"([^"]*)"|'([^']*)'|([^;\s]+))/i);
  const raw = basicMatch?.[1] ?? basicMatch?.[2] ?? basicMatch?.[3] ?? "";
  return sanitizeDownloadFilename(raw);
}

/**
 * Creates an isolated API client holding the optional VERTICE_API_TOKEN in memory
 * (and optionally in sessionStorage when explicitly requested by the user).
 */
export function createApiClient(config: ApiClientConfig = {}) {
  const storageKey = config.storageKey ?? API_TOKEN_STORAGE_KEY;
  const resolveStorage = (): StorageLike | null =>
    config.storage === undefined ? getDefaultSessionStorage() : config.storage;
  const resolveFetch = (): typeof fetch => config.fetchImpl ?? globalThis.fetch.bind(globalThis);

  let memoryToken: string | null = null;
  let unauthorizedHandler: UnauthorizedHandler | null = null;
  let pendingPrompt: Promise<string | null> | null = null;

  const getApiToken = (): string | null => {
    if (memoryToken) return memoryToken;
    const storage = resolveStorage();
    if (!storage) return null;
    try {
      const stored = storage.getItem(storageKey)?.trim() ?? "";
      if (stored) {
        memoryToken = stored;
        return stored;
      }
    } catch {
      // Ignore storage read failures
    }
    return null;
  };

  const setApiToken = (token: string, persistInSession = false): void => {
    const clean = token.trim();
    memoryToken = clean || null;
    const storage = resolveStorage();
    if (!storage) return;
    try {
      if (clean && persistInSession) {
        storage.setItem(storageKey, clean);
      } else {
        storage.removeItem(storageKey);
      }
    } catch {
      // Ignore storage write failures
    }
  };

  const clearApiToken = (): void => {
    memoryToken = null;
    const storage = resolveStorage();
    if (!storage) return;
    try {
      storage.removeItem(storageKey);
    } catch {
      // Ignore storage remove failures
    }
  };

  const registerUnauthorizedHandler = (handler: UnauthorizedHandler | null): (() => void) => {
    unauthorizedHandler = handler;
    return () => {
      if (unauthorizedHandler === handler) {
        unauthorizedHandler = null;
      }
    };
  };

  const requestTokenOnce = async (ctx: UnauthorizedContext): Promise<string | null> => {
    if (!unauthorizedHandler) return null;
    if (!pendingPrompt) {
      pendingPrompt = unauthorizedHandler(ctx).finally(() => {
        pendingPrompt = null;
      });
    }
    return pendingPrompt;
  };

  const apiFetch = async (
    input: RequestInfo | URL,
    init?: RequestInit,
    options: ApiFetchOptions = {}
  ): Promise<Response> => {
    const fetchFn = resolveFetch();
    const method = getRequestMethod(input, init);
    const url = getRequestUrl(input);
    const isMutating = MUTATING_METHODS.has(method);
    const shouldPrompt = options.promptOnUnauthorized ?? isMutating;

    const firstToken = getApiToken();
    const firstHeaders = buildHeadersWithToken(input, init, firstToken);
    const response = await fetchFn(input, { ...init, headers: firstHeaders });

    if (response.status !== 401 || !shouldPrompt || !unauthorizedHandler) {
      return response;
    }

    const nextToken = (await requestTokenOnce({ url, method, attempt: 1 }))?.trim() ?? "";
    if (!nextToken) {
      return response;
    }

    const retryHeaders = buildHeadersWithToken(input, init, nextToken);
    retryHeaders.set(API_TOKEN_HEADER, nextToken);
    return fetchFn(input, { ...init, headers: retryHeaders });
  };

  const authorizedDownload = async (
    url: string,
    fallbackFilename?: string
  ): Promise<void> => {
    const res = await apiFetch(url, { method: "GET" }, { promptOnUnauthorized: true });
    if (!res.ok) {
      let message = `No se pudo descargar el archivo (HTTP ${res.status}).`;
      try {
        const contentType = res.headers.get("content-type") ?? "";
        if (contentType.includes("application/json")) {
          const data = (await res.json()) as { error?: unknown };
          if (typeof data?.error === "string" && data.error.trim()) {
            message = data.error.trim();
          }
        }
      } catch {
        // Keep generic HTTP error message
      }
      throw new Error(message);
    }

    const disposition = res.headers.get("content-disposition");
    const filename =
      extractFilenameFromContentDisposition(disposition) ??
      (fallbackFilename ? sanitizeDownloadFilename(fallbackFilename) : null) ??
      "descarga";

    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    try {
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename;
      link.style.display = "none";
      document.body?.appendChild(link);
      link.click();
      link.remove?.();
    } finally {
      URL.revokeObjectURL(blobUrl);
    }
  };

  return {
    getApiToken,
    setApiToken,
    clearApiToken,
    registerUnauthorizedHandler,
    apiFetch,
    authorizedDownload,
  };
}

const defaultClient = createApiClient();

export const getApiToken = defaultClient.getApiToken;
export const setApiToken = defaultClient.setApiToken;
export const clearApiToken = defaultClient.clearApiToken;
export const registerUnauthorizedHandler = defaultClient.registerUnauthorizedHandler;
export const apiFetch = defaultClient.apiFetch;
export const authorizedDownload = defaultClient.authorizedDownload;
