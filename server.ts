import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HttpError, VerticeOrchestrator } from "./src/server/orchestrator";
import { logger } from "./src/server/logger";
import {
  createOptionalTokenAuth,
  createRateLimiter,
  createSseTicketManager,
  securityHeadersMiddleware,
} from "./src/server/security";
import type { FloorSignal, ProjectType, UploadFilePayload, WorkflowStageId } from "./src/types";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === "production";

const app = express();
const orchestrator = new VerticeOrchestrator();

const trustProxy = process.env.TRUST_PROXY === "true";
const protectReads = process.env.VERTICE_PROTECT_READS === "true";

app.disable("x-powered-by");
if (trustProxy) {
  app.set("trust proxy", true);
}
app.use(securityHeadersMiddleware);

const defaultJsonParser = express.json({ limit: "2mb" });
const projectJsonParser = express.json({ limit: "30mb" });
app.use((req, res, next) => {
  if (req.method === "POST" && req.path === "/api/projects") {
    next();
    return;
  }
  defaultJsonParser(req, res, next);
});

// Public healthcheck registered BEFORE token auth so container/proxy probes work with VERTICE_PROTECT_READS="true".
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    status: "healthy",
    uptimeSec: Math.round(process.uptime()),
  });
});

const sseTicketManager = createSseTicketManager({
  secret: process.env.VERTICE_API_TOKEN,
});

// Protects mutating /api/* routes when VERTICE_API_TOKEN is set; set VERTICE_PROTECT_READS="true" to protect reads too.
app.use(
  "/api",
  createOptionalTokenAuth(process.env.VERTICE_API_TOKEN, {
    protectReads,
    sseTicketManager,
  })
);

const submitProjectLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 10,
  trustProxy,
  message: "Has superado el límite de 10 proyectos por minuto. Espera unos segundos antes de volver a intentarlo.",
});

const retryFileLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 20,
  trustProxy,
  message: "Has superado el límite de 20 reintentos por minuto. Espera unos segundos antes de volver a intentarlo.",
});

const refineGoalLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 15,
  trustProxy,
  message: "Has superado el límite de 15 mejoras de encargo por minuto. Espera unos segundos.",
});

const sseTicketLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 60,
  trustProxy,
  message: "Has superado el límite de tickets SSE por minuto. Espera unos segundos.",
});

app.post("/api/auth/sse-ticket", sseTicketLimiter.middleware, (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const { ticket, expiresInSec } = sseTicketManager.issue("sse");
  res.json({ ticket, expiresInSec });
});

const activeSseResponses = new Set<express.Response>();

// Real-time Server-Sent Events stream (replaces the legacy 2.5s polling loop)
app.get("/api/events", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  const send = (type: string, data: unknown) => {
    if (res.writableEnded || res.destroyed) return;
    try {
      res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch (error) {
      logger.warn("Fallo escribiendo en flujo SSE; cerrando cliente.", {
        event: "sse_write_failed",
        sseType: type,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  };

  activeSseResponses.add(res);
  send("snapshot", orchestrator.getSnapshot());
  const unsubscribe = orchestrator.subscribe((event) => {
    send(event.type, event.data);
  });

  const keepAlive = setInterval(() => {
    if (res.writableEnded || res.destroyed) return;
    try {
      res.write(": ping\n\n");
    } catch {
      clearInterval(keepAlive);
    }
  }, 20000);

  req.on("close", () => {
    clearInterval(keepAlive);
    activeSseResponses.delete(res);
    unsubscribe();
  });
});

app.get("/api/snapshot", (_req, res) => {
  res.json(orchestrator.getSnapshot());
});

app.post("/api/projects", submitProjectLimiter.middleware, projectJsonParser, async (req, res) => {
  try {
    const body = req.body as {
      goal?: unknown;
      files?: unknown;
      projectType?: unknown;
      maxTokensBudget?: unknown;
    };
    const goal = typeof body.goal === "string" ? body.goal : "";
    const files: UploadFilePayload[] = Array.isArray(body.files) ? (body.files as UploadFilePayload[]) : [];
    const allowedTypes: ProjectType[] = ["software", "document", "game", "script"];
    const projectType: ProjectType =
      typeof body.projectType === "string" && allowedTypes.includes(body.projectType as ProjectType)
        ? (body.projectType as ProjectType)
        : "software";
    const maxTokensBudget =
      typeof body.maxTokensBudget === "number" && Number.isFinite(body.maxTokensBudget) && body.maxTokensBudget > 0
        ? Math.round(body.maxTokensBudget)
        : undefined;
    const job = await orchestrator.submitProject(goal, files, projectType, maxTokensBudget);
    res.status(201).json(job);
  } catch (error) {
    handleError(res, error);
  }
});

app.post("/api/projects/refine-goal", refineGoalLimiter.middleware, async (req, res) => {
  try {
    const body = (req.body ?? {}) as { goal?: unknown; projectType?: unknown };
    if (typeof body.goal !== "string") {
      res.status(422).json({ error: "Indica el texto del encargo a mejorar." });
      return;
    }
    const allowedTypes: ProjectType[] = ["software", "document", "game", "script"];
    const projectType: ProjectType =
      typeof body.projectType === "string" && allowedTypes.includes(body.projectType as ProjectType)
        ? (body.projectType as ProjectType)
        : "software";
    const result = await orchestrator.refineGoal(body.goal, projectType);
    res.json(result);
  } catch (error) {
    handleError(res, error);
  }
});

app.get("/api/jobs/:jobId", (req, res) => {
  try {
    res.json(orchestrator.getJobSummary(req.params.jobId));
  } catch (error) {
    handleError(res, error);
  }
});

app.delete("/api/jobs/:jobId", (req, res) => {
  try {
    orchestrator.deleteJob(req.params.jobId);
    res.json({ ok: true });
  } catch (error) {
    handleError(res, error);
  }
});

app.post("/api/jobs/:jobId/cancel", (req, res) => {
  try {
    res.json(orchestrator.cancelJob(req.params.jobId));
  } catch (error) {
    handleError(res, error);
  }
});

app.post("/api/jobs/:jobId/resume", (req, res) => {
  try {
    const body = (req.body ?? {}) as { newBudget?: unknown };
    let newBudget: number | undefined;
    if (body.newBudget !== undefined && body.newBudget !== null && body.newBudget !== "") {
      if (typeof body.newBudget !== "number" || !Number.isFinite(body.newBudget) || body.newBudget <= 0) {
        res.status(422).json({ error: "Indica un presupuesto de tokens válido (mayor que 0)." });
        return;
      }
      newBudget = Math.round(body.newBudget);
    }
    res.json(orchestrator.resumeBudgetJob(req.params.jobId, newBudget));
  } catch (error) {
    handleError(res, error);
  }
});

app.get("/api/jobs/:jobId/files", (req, res) => {
  try {
    res.json({ files: orchestrator.getJobFiles(req.params.jobId) });
  } catch (error) {
    handleError(res, error);
  }
});

app.put("/api/jobs/:jobId/files", async (req, res) => {
  try {
    const body = req.body as { path?: unknown; content?: unknown };
    if (typeof body.path !== "string" || typeof body.content !== "string") {
      res.status(422).json({ error: "Indica path y content válidos." });
      return;
    }
    const updated = await orchestrator.updateFileContent(
      req.params.jobId,
      body.path,
      body.content
    );
    res.json(updated);
  } catch (error) {
    handleError(res, error);
  }
});

app.post("/api/jobs/:jobId/files/retry", retryFileLimiter.middleware, async (req, res) => {
  try {
    const body = req.body as { path?: unknown };
    if (typeof body.path !== "string" || !body.path.trim()) {
      res.status(422).json({ error: "Indica la ruta del archivo a reintentar." });
      return;
    }
    const updated = await orchestrator.retrySingleFile(req.params.jobId, body.path);
    res.json(updated);
  } catch (error) {
    handleError(res, error);
  }
});

app.get("/api/jobs/:jobId/review/:stage", (req, res) => {
  try {
    const offset = Number(req.query.offset ?? 0);
    const limit = Number(req.query.limit ?? 20);
    const payload = orchestrator.getReviewData(
      req.params.jobId,
      req.params.stage as WorkflowStageId,
      Number.isFinite(offset) ? offset : 0,
      Number.isFinite(limit) ? limit : 20
    );
    res.json(payload);
  } catch (error) {
    handleError(res, error);
  }
});

app.post("/api/jobs/:jobId/review/:stage", (req, res) => {
  try {
    const body = req.body as { action?: unknown; feedback?: unknown };
    if (body.action !== "approve" && body.action !== "revise") {
      res.status(422).json({ error: "La acción debe ser approve o revise." });
      return;
    }
    const feedback = typeof body.feedback === "string" ? body.feedback : "";
    const updated = orchestrator.submitReview(
      req.params.jobId,
      req.params.stage as WorkflowStageId,
      body.action,
      feedback
    );
    res.json(updated);
  } catch (error) {
    handleError(res, error);
  }
});

app.post("/api/jobs/:jobId/floors/:floor/signal", (req, res) => {
  try {
    const floor = Number(req.params.floor);
    const body = req.body as { signal?: unknown; note?: unknown };
    if (
      !Number.isInteger(floor) ||
      floor < 1 ||
      floor > 6 ||
      (body.signal !== "red" && body.signal !== "yellow" && body.signal !== "green")
    ) {
      res.status(422).json({ error: "Indica una planta válida (1-6) y señal red, yellow o green." });
      return;
    }
    const note = typeof body.note === "string" ? body.note : undefined;
    const updated = orchestrator.setFloorSignal(
      req.params.jobId,
      floor,
      body.signal as FloorSignal,
      note
    );
    res.json(updated);
  } catch (error) {
    handleError(res, error);
  }
});

app.get("/api/jobs/:jobId/download", async (req, res) => {
  try {
    const { buffer, skipped } = await orchestrator.buildArchiveWithMeta(req.params.jobId);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="vertice-${req.params.jobId.replace(/[^a-zA-Z0-9_-]/g, "")}.zip"`
    );
    if (skipped.length > 0) {
      res.setHeader("X-Vertice-Skipped-Files", String(skipped.length));
    }
    res.send(buffer);
  } catch (error) {
    handleError(res, error);
  }
});

app.get("/api/jobs/:jobId/checkpoints", (req, res) => {
  try {
    res.json(orchestrator.getJobCheckpoints(req.params.jobId));
  } catch (error) {
    handleError(res, error);
  }
});

app.get("/api/jobs/:jobId/checkpoints/:checkpointId/diff", (req, res) => {
  try {
    const selectedPath = typeof req.query.path === "string" ? req.query.path : undefined;
    res.json(
      orchestrator.getCheckpointDiff(req.params.jobId, req.params.checkpointId, selectedPath)
    );
  } catch (error) {
    handleError(res, error);
  }
});

app.post("/api/jobs/:jobId/checkpoints/:checkpointId/restore", async (req, res) => {
  try {
    res.json(await orchestrator.restoreCheckpoint(req.params.jobId, req.params.checkpointId));
  } catch (error) {
    handleError(res, error);
  }
});

app.get("/api/jobs/:jobId/trace-report", (req, res) => {
  try {
    const rawFormat = typeof req.query.format === "string" ? req.query.format.toLowerCase() : "json";
    if (rawFormat !== "json" && rawFormat !== "md") {
      res.status(422).json({ error: "Formato no válido. Usa format=json o format=md." });
      return;
    }
    const { filename, content, mediaType } = orchestrator.getTraceReport(
      req.params.jobId,
      rawFormat
    );
    res.setHeader("Content-Type", mediaType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(content);
  } catch (error) {
    handleError(res, error);
  }
});

app.get("/api/jobs/:jobId/deliverable/md", (req, res) => {
  try {
    const { filename, content, mediaType } = orchestrator.getDeliverableFile(req.params.jobId, "md");
    res.setHeader("Content-Type", mediaType);
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(content);
  } catch (error) {
    handleError(res, error);
  }
});

app.get("/api/jobs/:jobId/deliverable/html", (req, res) => {
  try {
    const { filename, content, mediaType } = orchestrator.getDeliverableFile(req.params.jobId, "html");
    const download = req.query.download === "1" || req.query.download === "true";
    res.setHeader("Content-Type", mediaType);
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (!download) {
      res.setHeader(
        "Content-Security-Policy",
        "sandbox allow-downloads; default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src data: blob:; form-action 'none'; base-uri 'none'; object-src 'none'"
      );
    }
    res.setHeader(
      "Content-Disposition",
      `${download ? "attachment" : "inline"}; filename="${filename}"`
    );
    res.send(content);
  } catch (error) {
    handleError(res, error);
  }
});

app.get("/api/jobs/:jobId/deliverable/docx", async (req, res) => {
  try {
    const { filename, buffer } = await orchestrator.buildDocxDeliverable(req.params.jobId);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    );
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (error) {
    handleError(res, error);
  }
});

function handleError(res: express.Response, error: unknown): void {
  if (error instanceof HttpError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }
  const message = error instanceof Error ? error.message : "Error interno del servidor.";
  res.status(500).json({ error: message });
}

async function start(): Promise<void> {
  if (isProd) {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, "0.0.0.0", () => {
    logger.info(`Vértice escuchando en http://localhost:${PORT}`, { event: "server_started", port: PORT });
  });

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;

    const forceExit = setTimeout(() => {
      logger.warn("Tiempo límite de cierre alcanzado; forzando salida.", {
        event: "shutdown_timeout",
        signal,
      });
      process.exit(1);
    }, 5_000);
    forceExit.unref?.();

    submitProjectLimiter.stop();
    retryFileLimiter.stop();
    refineGoalLimiter.stop();
    sseTicketLimiter.stop();
    orchestrator.shutdown(signal);

    for (const sseRes of activeSseResponses) {
      try {
        sseRes.end();
      } catch {
        // Already closed
      }
    }
    activeSseResponses.clear();

    server.close((err) => {
      clearTimeout(forceExit);
      if (err) {
        logger.error("Error cerrando servidor HTTP.", {
          event: "server_close_error",
          reason: err.message,
        });
        process.exit(1);
      }
      logger.info("Servidor cerrado correctamente.", { event: "shutdown_complete", signal });
      process.exit(0);
    });
  };

  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
  process.on("SIGINT", () => gracefulShutdown("SIGINT"));
}

start().catch((error) => {
  logger.error("Failed to start server", {
    event: "server_start_failed",
    reason: error instanceof Error ? error.message : String(error),
  });
  process.exit(1);
});
