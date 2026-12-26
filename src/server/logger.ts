export interface LogContext {
  jobId?: string;
  stage?: string;
  floor?: number;
  event?: string;
  [key: string]: string | number | boolean | undefined;
}

const REDACTED_KEYS = new Set([
  "apikey",
  "api_key",
  "token",
  "authorization",
  "secret",
  "password",
  "prompt",
  "content",
  "systeminstruction",
]);

function sanitizeContext(context?: LogContext): Record<string, string | number | boolean> | undefined {
  if (!context) return undefined;
  const clean: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(context)) {
    if (value === undefined) continue;
    if (REDACTED_KEYS.has(key.toLowerCase())) continue;
    clean[key] = typeof value === "string" ? value.slice(0, 300) : value;
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

function emitLog(level: "info" | "warn" | "error", message: string, context?: LogContext): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    msg: message,
    ...(sanitizeContext(context) ?? {}),
  };
  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  info: (message: string, context?: LogContext) => emitLog("info", message, context),
  warn: (message: string, context?: LogContext) => emitLog("warn", message, context),
  error: (message: string, context?: LogContext) => emitLog("error", message, context),
};
