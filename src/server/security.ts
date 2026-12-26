import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  message: string;
  trustProxy?: boolean;
}

export interface RateLimitCheck {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

function hashToken(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

export function getClientIp(req: Request, trustProxy?: boolean): string {
  const shouldTrust =
    trustProxy === true ||
    (trustProxy === undefined &&
      (process.env.TRUST_PROXY === "true" || Boolean(req.app?.get?.("trust proxy"))));
  if (shouldTrust) {
    const forwarded = req.headers?.["x-forwarded-for"];
    if (typeof forwarded === "string" && forwarded.trim()) {
      return forwarded.split(",")[0].trim();
    }
    if (Array.isArray(forwarded) && forwarded[0]) {
      return String(forwarded[0]).split(",")[0].trim();
    }
  }
  return req.socket?.remoteAddress || req.ip || "unknown";
}

export function createRateLimiter(options: RateLimitOptions) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  const prune = (now: number) => {
    for (const [key, entry] of buckets) {
      if (now >= entry.resetAt) buckets.delete(key);
    }
  };

  const timer = setInterval(() => prune(Date.now()), Math.max(options.windowMs, 30_000));
  timer.unref?.();

  const check = (key: string, now = Date.now()): RateLimitCheck => {
    if (buckets.size >= 250) prune(now);
    const existing = buckets.get(key);
    if (!existing || now >= existing.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, options.max - 1),
        retryAfterSec: Math.ceil(options.windowMs / 1000),
      };
    }
    if (existing.count >= options.max) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      };
    }
    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, options.max - existing.count),
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  };

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    const result = check(getClientIp(req, options.trustProxy));
    res.setHeader("X-RateLimit-Limit", String(options.max));
    res.setHeader("X-RateLimit-Remaining", String(result.remaining));
    if (!result.allowed) {
      res.setHeader("Retry-After", String(result.retryAfterSec));
      res.status(429).json({ error: options.message });
      return;
    }
    next();
  };

  return { check, middleware, prune, stop: () => clearInterval(timer) };
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export const SSE_TICKET_TTL_MS = 60_000;
export const SSE_TICKET_SCOPE = "sse";

export interface SseTicketManagerOptions {
  /**
   * Optional master token used to derive the HMAC signing key.
   * When omitted, an ephemeral random key is generated per server boot.
   */
  secret?: string;
  ttlMs?: number;
  now?: () => number;
}

export interface IssuedSseTicket {
  ticket: string;
  expiresInSec: number;
  expiresAt: number;
}

export interface SseTicketManager {
  issue: (scope?: string) => IssuedSseTicket;
  verify: (ticket: string, expectedScope?: string) => boolean;
}

interface SseTicketPayload {
  s: string;
  exp: number;
  n: string;
}

/**
 * Ephemeral HMAC-SHA256 ticket issuer/verifier for short-lived EventSource connections.
 * Prevents putting the master VERTICE_API_TOKEN in URL query strings.
 */
export function createSseTicketManager(options: SseTicketManagerOptions = {}): SseTicketManager {
  const normalizedSecret = options.secret?.trim() ?? "";
  const signingKey = normalizedSecret
    ? crypto.createHmac("sha256", normalizedSecret).update("vertice-sse-ticket-v1").digest()
    : crypto.randomBytes(32);
  const ttlMs = typeof options.ttlMs === "number" && options.ttlMs > 0 ? options.ttlMs : SSE_TICKET_TTL_MS;
  const nowFn = options.now ?? (() => Date.now());

  const sign = (payloadB64: string): Buffer =>
    crypto.createHmac("sha256", signingKey).update(payloadB64, "utf8").digest();

  const issue = (scope = SSE_TICKET_SCOPE): IssuedSseTicket => {
    const expiresAt = nowFn() + ttlMs;
    const payload: SseTicketPayload = {
      s: scope,
      exp: expiresAt,
      n: crypto.randomBytes(8).toString("hex"),
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sigB64 = sign(payloadB64).toString("base64url");
    return {
      ticket: `${payloadB64}.${sigB64}`,
      expiresInSec: Math.max(1, Math.ceil(ttlMs / 1000)),
      expiresAt,
    };
  };

  const verify = (ticket: string, expectedScope = SSE_TICKET_SCOPE): boolean => {
    if (typeof ticket !== "string" || !ticket.includes(".")) return false;
    const parts = ticket.split(".");
    if (parts.length !== 2) return false;
    const [payloadB64, sigB64] = parts;
    if (!payloadB64 || !sigB64) return false;

    let providedSig: Buffer;
    try {
      providedSig = Buffer.from(sigB64, "base64url");
    } catch {
      return false;
    }
    const expectedSig = sign(payloadB64);
    if (providedSig.length !== expectedSig.length) return false;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return false;

    let payload: SseTicketPayload;
    try {
      payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8")) as SseTicketPayload;
    } catch {
      return false;
    }
    if (!payload || typeof payload !== "object") return false;
    if (payload.s !== expectedScope) return false;
    if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) return false;
    return payload.exp > nowFn();
  };

  return { issue, verify };
}

export interface OptionalTokenAuthOptions {
  /**
   * When true, requires the API token on ALL /api/* requests (including GET reads).
   * Defaults to false so only mutating methods (POST/PUT/PATCH/DELETE) require auth.
   */
  protectReads?: boolean;
  /**
   * Optional ephemeral SSE ticket verifier. When protectReads is true, valid tickets with
   * scope "sse" are accepted strictly on GET /events (mounted under /api/events).
   */
  sseTicketManager?: SseTicketManager;
}

function isSseEventsRequest(req: Request): boolean {
  if (req.method.toUpperCase() !== "GET") return false;
  const rawPath = (req.path ?? "").split("?")[0];
  const cleanPath = rawPath.replace(/\/+$/, "");
  return cleanPath === "/events";
}

function readQueryTicket(req: Request): string {
  const q = req.query as Record<string, unknown> | undefined;
  const ticket = q?.ticket;
  return typeof ticket === "string" ? ticket.trim() : "";
}

/**
 * Optional bearer / X-Vertice-Token guard for /api/* routes.
 * By default protects only mutating routes; pass { protectReads: true } to guard GET reads too.
 * When protectReads is true, GET /events also accepts a short-lived HMAC ?ticket=... (scope "sse").
 * When expectedToken is empty/unset, local and preview usage stays open.
 */
export function createOptionalTokenAuth(
  expectedToken?: string,
  options: OptionalTokenAuthOptions = {}
) {
  const normalized = expectedToken?.trim() ?? "";
  const expectedDigest = normalized ? hashToken(normalized) : null;
  const protectReads = options.protectReads ?? false;
  const sseTicketManager = options.sseTicketManager;

  return (req: Request, res: Response, next: NextFunction): void => {
    if (!expectedDigest) {
      next();
      return;
    }
    if (!protectReads && !MUTATING_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const authHeader = req.headers?.authorization;
    const xToken = req.headers?.["x-vertice-token"];
    let candidate = "";
    if (typeof authHeader === "string" && authHeader.toLowerCase().startsWith("bearer ")) {
      candidate = authHeader.slice(7).trim();
    } else if (typeof xToken === "string") {
      candidate = xToken.trim();
    }

    if (candidate) {
      const candidateDigest = hashToken(candidate);
      if (!crypto.timingSafeEqual(expectedDigest, candidateDigest)) {
        res.status(401).json({ error: "Token de autenticación no válido." });
        return;
      }
      next();
      return;
    }

    if (protectReads && sseTicketManager && isSseEventsRequest(req)) {
      const ticket = readQueryTicket(req);
      if (ticket && sseTicketManager.verify(ticket, SSE_TICKET_SCOPE)) {
        next();
        return;
      }
      res.status(401).json({ error: "Autenticación SSE requerida (ticket válido o cabecera de token)." });
      return;
    }

    res.status(401).json({ error: "Autenticación requerida (Authorization: Bearer o X-Vertice-Token)." });
  };
}

/**
 * Lightweight HTTP security headers compatible with AI Studio / Cloud Run iframe previews.
 * Intentionally omits X-Frame-Options: DENY and frame-ancestors 'none'.
 */
export function securityHeadersMiddleware(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  next();
}
