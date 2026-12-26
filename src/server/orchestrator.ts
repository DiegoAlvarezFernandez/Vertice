import crypto from "node:crypto";
import type {
  ActivityEvent,
  AgentInfo,
  CheckpointDiffResult,
  FileRecord,
  FloorCheckpoint,
  FloorSignal,
  FloorTraceMetric,
  GenerationProgressEvent,
  JobSummary,
  ProjectType,
  ReliabilityMetrics,
  ReviewPayload,
  StudioSnapshot,
  TokenUsage,
  TraceReportPayload,
  UploadFilePayload,
  WorkflowStageId,
} from "../types";
import {
  AGENT_ROLES,
  MAX_EDITABLE_TEXT_BYTES,
  MAX_GOAL_CHARS,
  MAX_REVIEW_PAGE_SIZE,
  MAX_REVIEW_PREVIEW_CHARS,
  splitTextSmart,
  validateUploadBatch,
  validateUploadPath,
} from "../lib/projectRules";
import { createEmptyTokenUsage, mergeTokenUsage } from "../lib/tokenMetrics";
import { StrictFloorAgentPool } from "./agentPool";
import {
  appendFloorCheckpoint,
  buildFloorTraceReport,
  computeCheckpointDiff,
  createFloorCheckpoint,
  formatTraceReportMarkdown,
  toPublicCheckpoint,
  type StoredFloorCheckpoint,
} from "./checkpoints";
import {
  DeliverableExportError,
  buildJobArchiveBuffer,
  buildJobDocxDeliverable,
  resolveDeliverableFile,
} from "./deliverableExport";
import { type DocumentLlmClient, type DocumentPipelineHost } from "./documentPipeline";
import {
  applyCheckpointRestore,
  applyFileContentUpdate,
  runRefineGoal,
  runSingleFileRetry,
} from "./fileOperations";
import {
  DEFAULT_MODEL,
  createAbortError,
  generateJson,
  generateText,
  isGeminiConfigured,
} from "./geminiClient";
import { executeJobPipeline, type JobRunnerHost } from "./jobRunner";
import {
  HttpError,
  buildFileRecord,
  type InternalJob,
  type InternalSourceFile,
  type Subscriber,
  type VerticeOrchestratorOptions,
} from "./jobTypes";
import { logger } from "./logger";
import {
  DATA_FILE,
  StatePersistenceScheduler,
  loadPersistedState,
  type PersistedState,
} from "./stateStore";

export { HttpError, type VerticeOrchestratorOptions };

const STAGES: WorkflowStageId[] = ["architecture", "development", "quality"];
const HANDOFF_MS = 450;
const MAX_CONCURRENT_LLM = 4;

/**
 * Simple async semaphore to prevent bursting 12 simultaneous LLM calls
 * and triggering HTTP 429 rate-limit errors.
 */
class ConcurrencyLimiter {
  private active = 0;
  private queue: (() => void)[] = [];

  constructor(private readonly maxConcurrent: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      return await task();
    } finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

export class VerticeOrchestrator {
  private agentPool: StrictFloorAgentPool = new StrictFloorAgentPool(AGENT_ROLES);
  private jobs: Map<string, InternalJob> = new Map();
  private jobControllers: Map<string, AbortController> = new Map();
  private pauseGates: Map<
    string,
    { resolve: () => void; reject: (reason?: unknown) => void }
  > = new Map();
  private subscribers: Set<Subscriber> = new Set();
  private llmLimiter = new ConcurrencyLimiter(MAX_CONCURRENT_LLM);
  private readonly llm: DocumentLlmClient;
  private readonly disableDisk: boolean;
  private readonly providerReadyOverride?: boolean;
  private readonly handoffMs: number;
  private readonly broadcastThrottleMs: number;
  private readonly dataFile: string;
  private readonly persistence: StatePersistenceScheduler<InternalJob>;
  private broadcastTimer: NodeJS.Timeout | null = null;
  private snapshotDirty = false;
  private reliability: ReliabilityMetrics = {
    jobsCompleted: 0,
    filesGenerated: 0,
    autoRepairsSucceeded: 0,
    failedFiles: 0,
  };
  private tokenUsage: TokenUsage = createEmptyTokenUsage();

  constructor(options: VerticeOrchestratorOptions = {}) {
    this.llm = options.llm ?? { generateText, generateJson };
    this.disableDisk = Boolean(options.disableDisk);
    this.providerReadyOverride = options.providerReadyOverride;
    this.handoffMs = options.handoffMs ?? HANDOFF_MS;
    this.broadcastThrottleMs = options.broadcastThrottleMs ?? 150;
    this.dataFile = options.stateFilePath ?? DATA_FILE;
    this.persistence = new StatePersistenceScheduler<InternalJob>(
      this.dataFile,
      this.disableDisk,
      400
    );
    if (!this.disableDisk) {
      this.loadFromDisk();
    }
  }

  private createRunnerHost(): JobRunnerHost {
    return {
      llm: this.llm,
      handoffMs: this.handoffMs,
      runLimited: (task) => this.llmLimiter.run(task),
      acquireAgent: (floor, signal) => this.acquireAgent(floor, signal),
      releaseAgent: (agentId) => this.releaseAgent(agentId),
      getAgentOrThrow: (agentId) => this.getAgentOrThrow(agentId),
      getJobSignal: (jobId) => this.getJobSignal(jobId),
      recordActivity: (job, partial) => this.recordActivity(job, partial),
      recordTokenUsage: (job, usage) => this.recordTokenUsage(job, usage),
      broadcastSnapshot: (immediate) => this.broadcastSnapshot(immediate),
      emitProgress: (job, ev) => this.emitProgress(job, ev),
      waitIfPaused: (job) => this.waitIfPaused(job),
      captureFloorCheckpoint: (job, floor, label, overrideFiles) =>
        this.captureFloorCheckpoint(job, floor, label, overrideFiles),
      incrementFilesGenerated: (count = 1) => {
        this.reliability.filesGenerated += count;
      },
      incrementFailedFiles: (count = 1) => {
        this.reliability.failedFiles += count;
      },
      incrementAutoRepair: (count = 1) => {
        this.reliability.autoRepairsSucceeded += count;
      },
      incrementJobsCompleted: () => {
        this.reliability.jobsCompleted += 1;
      },
      ensureJobController: (jobId) => this.ensureJobController(jobId),
      deleteJobController: (jobId) => {
        this.jobControllers.delete(jobId);
      },
      deletePauseGate: (jobId) => {
        this.pauseGates.delete(jobId);
      },
      createDocumentHost: (job) => this.createDocumentHost(job),
      waitForReview: (job, stage) => this.waitForReview(job, stage),
    };
  }

  private isProviderReady(): boolean {
    return this.providerReadyOverride ?? isGeminiConfigured();
  }

  private ensureJobController(jobId: string): AbortController {
    const existing = this.jobControllers.get(jobId);
    if (existing && !existing.signal.aborted) return existing;
    const controller = new AbortController();
    this.jobControllers.set(jobId, controller);
    return controller;
  }

  private getJobSignal(jobId: string): AbortSignal | undefined {
    return this.jobControllers.get(jobId)?.signal;
  }

  private async waitIfPaused(job: InternalJob): Promise<void> {
    if (job.cancelled) throw createAbortError();
    if (job.pausedByFloor == null && !job.pausedByBudget) return;
    if (job.pausedByBudget) {
      job.status = "waiting_review";
      this.recordActivity(job, {
        type: "review_requested",
        message:
          "Ejecución pausada al alcanzar el presupuesto de tokens. Los archivos ya generados se conservan.",
      });
    } else if (job.pausedByFloor != null) {
      job.status = "waiting_review";
      this.recordActivity(job, {
        type: "review_requested",
        fromFloor: job.pausedByFloor,
        message: `Ejecución pausada por señal roja en Planta ${job.pausedByFloor}. Marca verde para reanudar o cancela.`,
      });
    }
    this.broadcastSnapshot();
    await new Promise<void>((resolve, reject) => {
      this.pauseGates.set(job.id, { resolve, reject });
    }).finally(() => {
      this.pauseGates.delete(job.id);
    });
    if (job.cancelled) throw createAbortError();
    job.status = "running";
    this.broadcastSnapshot();
  }

  private resumePauseGate(jobId: string): void {
    const gate = this.pauseGates.get(jobId);
    if (gate) {
      this.pauseGates.delete(jobId);
      gate.resolve();
    }
  }

  private serializeState(): PersistedState<InternalJob> {
    return {
      jobs: Array.from(this.jobs.values())
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 20)
        .map(({ confirmations: _c, cancelled: _x, ...rest }) => rest),
      reliability: this.reliability,
      tokenUsage: this.tokenUsage,
    };
  }

  private loadFromDisk(): void {
    const loaded = loadPersistedState<Omit<InternalJob, "confirmations" | "cancelled">, InternalJob>(
      this.dataFile,
      (saved, restoredStatus) => ({
        ...saved,
        checkpoints: Array.isArray(saved.checkpoints) ? saved.checkpoints : [],
        status: restoredStatus,
        pendingStage: null,
        confirmations: {},
        cancelled: false,
      })
    );
    if (!loaded) return;
    if (loaded.reliability) this.reliability = loaded.reliability;
    if (loaded.tokenUsage) this.tokenUsage = loaded.tokenUsage;
    for (const job of loaded.jobs) {
      this.jobs.set(job.id, job);
    }
    if (loaded.migratedFromLegacy) {
      this.scheduleSave();
    }
  }

  private scheduleSave(): void {
    this.persistence.schedule(() => this.serializeState());
  }

  public flushSave(): void {
    this.persistence.flush(() => this.serializeState());
  }

  public shutdown(reason = "SIGTERM"): void {
    logger.info("Iniciando cierre elegante de Vértice.", { event: "shutdown", reason });
    if (this.broadcastTimer) {
      clearTimeout(this.broadcastTimer);
      this.broadcastTimer = null;
    }
    for (const [jobId, controller] of this.jobControllers) {
      controller.abort();
      const job = this.jobs.get(jobId);
      if (job && (job.status === "running" || job.status === "queued" || job.status === "waiting_review")) {
        job.pendingStage = null;
        job.status = "completed_with_errors";
        this.recordActivity(job, {
          type: "error",
          message: `Ejecución interrumpida por apagado del servidor (${reason}). Puedes reintentar los archivos pendientes.`,
        });
      }
      const gate = this.pauseGates.get(jobId);
      if (gate) {
        this.pauseGates.delete(jobId);
        gate.reject(createAbortError("Servidor en cierre."));
      }
    }
    this.jobControllers.clear();
    if (this.snapshotDirty) {
      this.snapshotDirty = false;
      this.emit("snapshot", this.getSnapshot());
    }
    this.flushSave();
  }

  public subscribe(fn: Subscriber): () => void {
    this.subscribers.add(fn);
    return () => {
      this.subscribers.delete(fn);
    };
  }

  private emit(type: string, data: unknown): void {
    for (const fn of this.subscribers) {
      try {
        fn({ type, data });
      } catch (error) {
        logger.warn("Error enviando evento SSE a un suscriptor.", {
          event: "sse_emit_failed",
          sseType: type,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private broadcastSnapshot(immediate = false): void {
    this.scheduleSave();
    if (immediate || this.broadcastThrottleMs <= 0) {
      if (this.broadcastTimer) {
        clearTimeout(this.broadcastTimer);
        this.broadcastTimer = null;
      }
      this.snapshotDirty = false;
      this.emit("snapshot", this.getSnapshot());
      return;
    }
    this.snapshotDirty = true;
    if (this.broadcastTimer) return;
    this.broadcastTimer = setTimeout(() => {
      this.broadcastTimer = null;
      if (!this.snapshotDirty) return;
      this.snapshotDirty = false;
      this.emit("snapshot", this.getSnapshot());
    }, this.broadcastThrottleMs);
    this.broadcastTimer.unref?.();
  }

  public getSnapshot(): StudioSnapshot {
    const jobs = Array.from(this.jobs.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 30)
      .map((job) => this.toSummary(job));

    return {
      agents: this.agentPool.getAll(),
      jobs,
      activeModel: DEFAULT_MODEL,
      providerReady: this.isProviderReady(),
      reliability: { ...this.reliability },
      tokenUsage: { ...this.tokenUsage },
    };
  }

  public getJobSummary(jobId: string): JobSummary {
    return this.toSummary(this.getInternalJob(jobId));
  }

  public getJobFiles(jobId: string): FileRecord[] {
    const job = this.getInternalJob(jobId);
    return job.files.map((file) => {
      const source = job.sourceFiles.find((s) => s.path === file.path);
      return {
        ...file,
        content: file.isText ? source?.content ?? "" : undefined,
        originalContent: file.isText ? source?.originalContent ?? "" : undefined,
      };
    });
  }

  public deleteJob(jobId: string): void {
    const job = this.jobs.get(jobId);
    if (!job) throw new HttpError(404, "Proyecto no encontrado.");
    job.cancelled = true;
    const controller = this.jobControllers.get(jobId);
    if (controller) {
      controller.abort();
      this.jobControllers.delete(jobId);
    }
    const pauseGate = this.pauseGates.get(jobId);
    if (pauseGate) {
      this.pauseGates.delete(jobId);
      pauseGate.reject(createAbortError("Proyecto eliminado."));
    }
    for (const pending of Object.values(job.confirmations)) {
      pending?.reject(createAbortError("Proyecto eliminado."));
    }
    job.confirmations = {};
    this.jobs.delete(jobId);
    this.broadcastSnapshot(true);
  }

  public cancelJob(jobId: string): JobSummary {
    const job = this.getInternalJob(jobId);
    if (job.status !== "running" && job.status !== "queued" && job.status !== "waiting_review") {
      throw new HttpError(409, "Este proyecto ya ha finalizado.");
    }
    job.cancelled = true;
    job.pausedByFloor = null;
    job.pausedByBudget = false;
    job.pendingStage = null;
    job.status = "cancelled";
    const controller = this.jobControllers.get(jobId);
    if (controller) {
      controller.abort();
      this.jobControllers.delete(jobId);
    }
    const pauseGate = this.pauseGates.get(jobId);
    if (pauseGate) {
      this.pauseGates.delete(jobId);
      pauseGate.reject(createAbortError("Ejecución cancelada por el usuario."));
    }
    for (const pending of Object.values(job.confirmations)) {
      pending?.reject(createAbortError("Ejecución cancelada por el usuario."));
    }
    job.confirmations = {};
    for (const stage of STAGES) {
      if (
        job.workflow[stage].status === "working" ||
        job.workflow[stage].status === "waiting_confirmation"
      ) {
        job.workflow[stage] = {
          ...job.workflow[stage],
          status: "idle",
          detail: "Ejecución cancelada por el usuario.",
        };
      }
    }
    this.recordActivity(job, {
      type: "project_cancelled",
      message: "Ejecución detenida por el usuario.",
    });
    this.broadcastSnapshot(true);
    return this.toSummary(job);
  }

  public async updateFileContent(
    jobId: string,
    filePath: string,
    newContent: string
  ): Promise<FileRecord> {
    const job = this.getInternalJob(jobId);
    return applyFileContentUpdate(this.createRunnerHost(), job, filePath, newContent);
  }

  public async retrySingleFile(jobId: string, filePath: string): Promise<FileRecord> {
    if (!this.isProviderReady()) {
      throw new HttpError(503, "GEMINI_API_KEY no está configurada.");
    }
    const job = this.getInternalJob(jobId);
    return runSingleFileRetry(this.createRunnerHost(), job, filePath);
  }

  public setFloorSignal(
    jobId: string,
    floor: number,
    signal: FloorSignal,
    note?: string
  ): JobSummary {
    const job = this.getInternalJob(jobId);
    if (!Number.isInteger(floor) || floor < 1 || floor > 6) {
      throw new HttpError(422, "Indica una planta válida (1-6).");
    }
    const cleanNote = note?.trim();

    const mappedStage: WorkflowStageId | null =
      floor === 1 ? "architecture" : floor === 3 ? "development" : floor === 6 ? "quality" : null;
    const isWaitingReviewGate = Boolean(
      mappedStage &&
        job.workflow[mappedStage].status === "waiting_confirmation" &&
        job.confirmations[mappedStage]
    );

    if (signal === "yellow" && isWaitingReviewGate && !cleanNote) {
      throw new HttpError(
        422,
        "Escribe una nota indicando qué necesita revisión antes de devolver la planta."
      );
    }

    if (!job.floorSignals) job.floorSignals = {};
    job.floorSignals[floor] = { state: signal, note: cleanNote, updatedAt: Date.now() };

    const label =
      signal === "red"
        ? `Planta ${floor} marcada con error${cleanNote ? `: ${cleanNote}` : "."}`
        : signal === "yellow"
          ? `Planta ${floor} marcada para revisión${cleanNote ? `: ${cleanNote}` : "."}`
          : `Planta ${floor} aprobada para avanzar.`;

    this.recordActivity(job, {
      type: "floor_signal",
      fromFloor: floor,
      toFloor: signal === "green" && floor < 6 ? floor + 1 : undefined,
      signal,
      message: label,
    });

    if (signal === "red") {
      if (job.status === "running" || job.status === "queued" || job.status === "waiting_review") {
        job.pausedByFloor = floor;
        this.recordActivity(job, {
          type: "floor_signal",
          fromFloor: floor,
          signal: "red",
          message: `Avance pausado en Planta ${floor} hasta que se apruebe con verde o se cancele.`,
        });
      }
      this.broadcastSnapshot();
      return this.toSummary(job);
    }

    if (signal === "green") {
      if (job.pausedByFloor === floor) {
        job.pausedByFloor = null;
        this.resumePauseGate(jobId);
      }
      if (isWaitingReviewGate && mappedStage) {
        this.broadcastSnapshot();
        return this.submitReview(jobId, mappedStage, "approve", cleanNote ?? "");
      }
    }

    if (signal === "yellow" && isWaitingReviewGate && mappedStage && cleanNote) {
      this.broadcastSnapshot();
      return this.submitReview(jobId, mappedStage, "revise", cleanNote);
    }

    this.broadcastSnapshot();
    return this.toSummary(job);
  }

  public resumeBudgetJob(jobId: string, newBudget?: number): JobSummary {
    const job = this.getInternalJob(jobId);
    if (!job.pausedByBudget) {
      throw new HttpError(409, "Este proyecto no está pausado por presupuesto de tokens.");
    }

    const usedTokens = job.tokenUsage?.totalTokens ?? 0;
    if (newBudget !== undefined) {
      if (typeof newBudget !== "number" || !Number.isFinite(newBudget) || newBudget <= 0) {
        throw new HttpError(422, "Indica un nuevo presupuesto de tokens válido (mayor que 0).");
      }
      const rounded = Math.round(newBudget);
      if (rounded <= usedTokens) {
        throw new HttpError(
          422,
          `El nuevo presupuesto (${rounded}) debe ser mayor que el consumo actual (${usedTokens} tokens).`
        );
      }
      job.maxTokensBudget = rounded;
      job.budgetWarned80 = usedTokens / rounded >= 0.8;
    } else {
      job.maxTokensBudget = undefined;
      job.budgetWarned80 = false;
    }

    job.pausedByBudget = false;
    const stillPausedByFloor = job.pausedByFloor != null;
    this.recordActivity(job, {
      type: "floor_signal",
      signal: "green",
      message:
        job.maxTokensBudget != null
          ? stillPausedByFloor
            ? `Presupuesto ampliado a ${job.maxTokensBudget} tokens. Permanece en pausa por señal roja en Planta ${job.pausedByFloor}.`
            : `Presupuesto ampliado a ${job.maxTokensBudget} tokens. Ejecución reanudada.`
          : stillPausedByFloor
            ? `Límite de presupuesto eliminado. Permanece en pausa por señal roja en Planta ${job.pausedByFloor}.`
            : "Límite de presupuesto eliminado. Ejecución reanudada sin límite.",
    });

    if (!stillPausedByFloor) {
      if (job.status === "waiting_review" && job.pendingStage == null) {
        job.status = "running";
      }
      this.resumePauseGate(jobId);
    }

    job.updatedAt = Date.now();
    this.broadcastSnapshot(true);
    return this.toSummary(job);
  }

  public async refineGoal(
    goal: string,
    projectType: ProjectType = "software"
  ): Promise<{ refinedGoal: string; missingInfo: string[] }> {
    return runRefineGoal({
      goal,
      projectType,
      providerReady: this.isProviderReady(),
      llm: this.llm,
      runLimited: (task) => this.llmLimiter.run(task),
      onUsage: (usage) => {
        this.tokenUsage = mergeTokenUsage(this.tokenUsage, usage);
      },
    });
  }

  public async submitProject(
    goal: string,
    uploads: UploadFilePayload[],
    projectType: ProjectType = "software",
    maxTokensBudget?: number
  ): Promise<JobSummary> {
    if (!this.isProviderReady()) {
      throw new HttpError(
        503,
        "No se ha configurado GEMINI_API_KEY en el servidor. Añádela en Settings > Secrets para ejecutar los agentes."
      );
    }

    const validation = validateUploadBatch(goal, uploads);
    if (!validation.ok) {
      throw new HttpError(400, validation.error);
    }

    const cleanGoal = goal.trim();
    const id = crypto.randomBytes(5).toString("hex");
    const now = Date.now();
    const mode: "scratch" | "modify" = uploads.length > 0 ? "modify" : "scratch";

    const sourceFiles: InternalSourceFile[] = uploads.map((upload) => {
      const normalized = validateUploadPath(upload.path);
      const safePath = normalized.ok ? normalized.path : upload.path;
      const editable =
        upload.isText && Buffer.byteLength(upload.content, "utf-8") <= MAX_EDITABLE_TEXT_BYTES;
      return {
        path: safePath,
        mediaType: upload.mediaType || "application/octet-stream",
        isText: upload.isText,
        editable,
        content: upload.isText ? upload.content : "",
        originalContent: upload.isText ? upload.content : "",
        binaryBase64: !upload.isText ? upload.base64 : undefined,
        parts: editable ? splitTextSmart(upload.content) : [],
      };
    });

    const job: InternalJob = {
      id,
      goal: cleanGoal,
      projectType,
      status: "queued",
      mode,
      sourceFiles,
      files: sourceFiles.map((s) => buildFileRecord(s)),
      workflow: {
        architecture: {
          status: "queued",
          label: "Planificación",
          detail:
            mode === "modify"
              ? `Pendiente de analizar qué archivos modificar entre ${sourceFiles.length} archivo(s) adjuntos.`
              : "Pendiente de diseñar la arquitectura.",
        },
        development: {
          status: "queued",
          label: "Desarrollo",
          detail: "En espera de la fase de planificación.",
        },
        quality: {
          status: "queued",
          label: "Calidad",
          detail: "En espera de la fase de desarrollo.",
        },
      },
      floorSignals: {},
      checkpoints: [],
      tokenUsage: createEmptyTokenUsage(),
      maxTokensBudget:
        typeof maxTokensBudget === "number" && Number.isFinite(maxTokensBudget) && maxTokensBudget > 0
          ? Math.round(maxTokensBudget)
          : undefined,
      budgetWarned80: false,
      pausedByBudget: false,
      pausedByFloor: null,
      quality: null,
      errors: [],
      activity: [],
      createdAt: now,
      updatedAt: now,
      pendingStage: null,
      confirmations: {},
      reviewFeedback: {},
      cancelled: false,
    };

    this.ensureJobController(id);
    this.jobs.set(id, job);
    this.recordActivity(job, {
      type: "project_submitted",
      message: `Encargo iniciado (${mode === "scratch" ? "desde cero" : `${sourceFiles.length} archivos`}).`,
    });
    this.broadcastSnapshot(true);

    void executeJobPipeline(this.createRunnerHost(), job);
    return this.toSummary(job);
  }

  public submitReview(
    jobId: string,
    stage: WorkflowStageId,
    action: "approve" | "revise",
    feedback = ""
  ): JobSummary {
    const job = this.getInternalJob(jobId);
    if (!STAGES.includes(stage)) throw new HttpError(404, "Fase no válida.");
    if (job.workflow[stage].status !== "waiting_confirmation") {
      throw new HttpError(409, "Esta fase no está esperando revisión.");
    }
    const pending = job.confirmations[stage];
    if (!pending) throw new HttpError(409, "La revisión ya fue procesada.");
    const cleanFeedback = feedback.trim();
    if (action === "revise" && !cleanFeedback) {
      throw new HttpError(422, "Escribe qué cambios deben realizarse antes de devolver el trabajo.");
    }
    if (cleanFeedback.length > MAX_GOAL_CHARS) {
      throw new HttpError(413, `Las observaciones no pueden superar ${MAX_GOAL_CHARS} caracteres.`);
    }

    job.pendingStage = null;
    this.recordActivity(job, {
      type: "review_decided",
      stage,
      action,
      message:
        action === "approve"
          ? "Entrega aprobada por el usuario."
          : "Cambios solicitados por el usuario.",
    });

    if (action === "approve") {
      job.workflow[stage] = {
        ...job.workflow[stage],
        status: "completed",
        detail: "Aprobada por el usuario.",
      };
    } else {
      job.workflow[stage] = {
        ...job.workflow[stage],
        status: "working",
        detail: "Aplicando las observaciones solicitadas.",
        feedback: cleanFeedback,
      };
    }
    job.status = "running";
    job.updatedAt = Date.now();
    this.broadcastSnapshot();

    pending.resolve({ action, feedback: cleanFeedback });
    return this.toSummary(job);
  }

  public getReviewData(
    jobId: string,
    stage: WorkflowStageId,
    offset = 0,
    limit = MAX_REVIEW_PAGE_SIZE
  ): ReviewPayload {
    const job = this.getInternalJob(jobId);
    if (!STAGES.includes(stage)) throw new HttpError(404, "Fase desconocida.");
    const workflow = job.workflow[stage];
    const safeOffset = Math.max(0, offset);
    const safeLimit = Math.min(MAX_REVIEW_PAGE_SIZE, Math.max(1, limit));

    const slice = job.files.slice(safeOffset, safeOffset + safeLimit);
    const files = slice.map((file) => {
      const source = job.sourceFiles.find((s) => s.path === file.path);
      const raw = file.isText ? source?.content ?? "" : null;
      return {
        path: file.path,
        size: file.size,
        isText: file.isText,
        status: file.status,
        changed: file.changed,
        autoRepaired: file.autoRepaired,
        purpose: file.purpose,
        preview: raw !== null ? raw.slice(0, MAX_REVIEW_PREVIEW_CHARS) : null,
        truncated: raw !== null && raw.length > MAX_REVIEW_PREVIEW_CHARS,
      };
    });

    return {
      jobId,
      stage,
      detail: workflow.detail,
      plan: workflow.plan ?? [],
      files,
      quality: stage === "quality" ? job.quality : null,
      offset: safeOffset,
      limit: safeLimit,
      totalFiles: job.files.length,
    };
  }

  public async buildArchiveWithMeta(
    jobId: string
  ): Promise<{ buffer: Buffer; skipped: string[] }> {
    const job = this.getInternalJob(jobId);
    try {
      const { buffer, skipped } = await buildJobArchiveBuffer(job.sourceFiles, job.files.length);
      if (skipped.length > 0) {
        this.recordActivity(job, {
          type: "floor_signal",
          fromFloor: 6,
          signal: "yellow",
          message: `Se omitieron ${skipped.length} ruta(s) insegura(s) o duplicada(s) al empaquetar el ZIP: ${skipped.slice(0, 5).join(", ")}.`,
        });
        this.broadcastSnapshot();
      }
      return { buffer, skipped };
    } catch (error) {
      if (error instanceof DeliverableExportError) {
        throw new HttpError(error.statusCode, error.message);
      }
      throw error;
    }
  }

  public async buildArchive(jobId: string): Promise<Buffer> {
    const { buffer } = await this.buildArchiveWithMeta(jobId);
    return buffer;
  }

  public getDeliverableFile(
    jobId: string,
    kind: "md" | "html"
  ): { filename: string; content: string; mediaType: string } {
    const job = this.getInternalJob(jobId);
    try {
      return resolveDeliverableFile(
        job.sourceFiles,
        job.primaryDeliverable,
        job.blueprint?.document?.title,
        job.id,
        kind
      );
    } catch (error) {
      if (error instanceof DeliverableExportError) {
        throw new HttpError(error.statusCode, error.message);
      }
      throw error;
    }
  }

  public async buildDocxDeliverable(jobId: string): Promise<{ filename: string; buffer: Buffer }> {
    const job = this.getInternalJob(jobId);
    try {
      return await buildJobDocxDeliverable(
        job.sourceFiles,
        job.primaryDeliverable,
        job.blueprint,
        job.goal,
        job.id
      );
    } catch (error) {
      if (error instanceof DeliverableExportError) {
        throw new HttpError(error.statusCode, error.message);
      }
      throw error;
    }
  }

  public getJobCheckpoints(jobId: string): {
    checkpoints: FloorCheckpoint[];
    floors: FloorTraceMetric[];
  } {
    const job = this.getInternalJob(jobId);
    return {
      checkpoints: (job.checkpoints ?? []).map(toPublicCheckpoint),
      floors: this.buildTraceReport(jobId).floors,
    };
  }

  public getCheckpointDiff(
    jobId: string,
    checkpointId: string,
    selectedPath?: string
  ): CheckpointDiffResult {
    const job = this.getInternalJob(jobId);
    const list = job.checkpoints ?? [];
    const idx = list.findIndex((cp) => cp.id === checkpointId);
    if (idx === -1) throw new HttpError(404, "Checkpoint no encontrado.");
    return computeCheckpointDiff(list[idx], idx > 0 ? list[idx - 1] : null, selectedPath);
  }

  public async restoreCheckpoint(jobId: string, checkpointId: string): Promise<JobSummary> {
    const job = this.getInternalJob(jobId);
    await applyCheckpointRestore(this.createRunnerHost(), job, checkpointId);
    return this.toSummary(job);
  }

  public buildTraceReport(jobId: string): TraceReportPayload {
    const job = this.getInternalJob(jobId);
    return buildFloorTraceReport({
      id: job.id,
      goal: job.goal,
      projectType: job.projectType,
      status: job.status,
      mode: job.mode,
      tokenUsage: job.tokenUsage,
      maxTokensBudget: job.maxTokensBudget,
      activity: job.activity,
      checkpoints: (job.checkpoints ?? []).map(toPublicCheckpoint),
      quality: job.quality,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
    });
  }

  public getTraceReport(
    jobId: string,
    format: "json" | "md"
  ): { filename: string; content: string; mediaType: string } {
    const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, "") || "job";
    const report = this.buildTraceReport(jobId);
    if (format === "json") {
      return {
        filename: `vertice-trace-${safeId}.json`,
        content: JSON.stringify(report, null, 2),
        mediaType: "application/json; charset=utf-8",
      };
    }
    return {
      filename: `vertice-trace-${safeId}.md`,
      content: formatTraceReportMarkdown(report),
      mediaType: "text/markdown; charset=utf-8",
    };
  }

  private captureFloorCheckpoint(
    job: InternalJob,
    floor: number,
    label: string,
    overrideFiles?: InternalSourceFile[]
  ): StoredFloorCheckpoint {
    const list = job.checkpoints ?? [];
    const previous = list.length > 0 ? list[list.length - 1] : null;
    const files = (overrideFiles ?? job.sourceFiles).map((f) => ({
      path: f.path,
      mediaType: f.mediaType,
      isText: f.isText,
      editable: f.editable,
      content: f.content,
    }));
    const cp = createFloorCheckpoint({
      floor,
      label,
      files,
      previous,
      totalTokens: job.tokenUsage?.totalTokens ?? 0,
    });
    job.checkpoints = appendFloorCheckpoint(list, cp);
    this.recordActivity(job, {
      type: "checkpoint_created",
      fromFloor: floor,
      message: `Checkpoint P${floor} guardado (${label}): ${cp.fileCount} archivo(s), ${cp.changedPaths.length} cambio(s).`,
    });
    return cp;
  }

  private emitProgress(
    job: InternalJob,
    event: Omit<GenerationProgressEvent, "jobId" | "ts">
  ): void {
    this.emit("progress", { ...event, jobId: job.id, ts: Date.now() });
  }

  private createDocumentHost(job: InternalJob): DocumentPipelineHost {
    return {
      pool: this.agentPool,
      llm: this.llm,
      runLimited: (task) => this.llmLimiter.run(task),
      handoffMs: this.handoffMs,
      signal: this.getJobSignal(job.id),
      isCancelled: () => job.cancelled,
      waitIfPaused: () => this.waitIfPaused(job),
      onActivity: (event) => this.recordActivity(job, event),
      onUsage: (usage) => this.recordTokenUsage(job, usage),
      onBroadcast: () => this.broadcastSnapshot(),
      onProgress: (event) => this.emitProgress(job, event),
    };
  }

  private getAgentOrThrow(agentId: string): AgentInfo {
    const agent = this.agentPool.get(agentId);
    if (!agent) throw new Error(`Especialista no encontrado: ${agentId}`);
    return agent;
  }

  private async acquireAgent(preferredFloor: number, signal?: AbortSignal): Promise<string> {
    return this.agentPool.acquire(preferredFloor, signal);
  }

  private releaseAgent(agentId: string): void {
    this.agentPool.release(agentId);
    this.broadcastSnapshot();
  }

  private async waitForReview(
    job: InternalJob,
    stage: WorkflowStageId
  ): Promise<{ action: "approve" | "revise"; feedback: string }> {
    job.status = "waiting_review";
    job.pendingStage = stage;
    job.updatedAt = Date.now();
    this.recordActivity(job, {
      type: "review_requested",
      stage,
      message: `Esperando confirmación en ${job.workflow[stage].label}.`,
    });
    this.broadcastSnapshot(true);

    return new Promise((resolve, reject) => {
      job.confirmations[stage] = { resolve, reject };
    }).finally(() => {
      delete job.confirmations[stage];
    }) as Promise<{ action: "approve" | "revise"; feedback: string }>;
  }

  private recordActivity(job: InternalJob, partial: Omit<ActivityEvent, "id" | "ts">): void {
    job.activity.push({
      id: crypto.randomBytes(4).toString("hex"),
      ts: Date.now(),
      ...partial,
    });
    if (job.activity.length > 200) {
      job.activity = job.activity.slice(-200);
    }
    job.updatedAt = Date.now();
  }

  private recordTokenUsage(job: InternalJob, usage: TokenUsage): void {
    this.tokenUsage = mergeTokenUsage(this.tokenUsage, usage);
    job.tokenUsage = mergeTokenUsage(job.tokenUsage ?? createEmptyTokenUsage(), usage);
    let thresholdTriggered = false;
    if (job.maxTokensBudget && job.maxTokensBudget > 0) {
      const ratio = job.tokenUsage.totalTokens / job.maxTokensBudget;
      if (ratio >= 0.8 && !job.budgetWarned80) {
        job.budgetWarned80 = true;
        thresholdTriggered = true;
        this.recordActivity(job, {
          type: "floor_signal",
          signal: "yellow",
          message: `Presupuesto de tokens al ${Math.min(100, Math.round(ratio * 100))}% (${job.tokenUsage.totalTokens}/${job.maxTokensBudget}).`,
        });
      }
      if (ratio >= 1 && !job.pausedByBudget) {
        job.pausedByBudget = true;
        thresholdTriggered = true;
        this.recordActivity(job, {
          type: "floor_signal",
          signal: "red",
          message: `Presupuesto de tokens alcanzado (${job.tokenUsage.totalTokens}/${job.maxTokensBudget}). Ejecución pausada sin perder los archivos generados.`,
        });
      }
    }
    job.updatedAt = Date.now();
    this.emit("tokens", {
      jobId: job.id,
      jobTokenUsage: { ...job.tokenUsage },
      totalTokenUsage: { ...this.tokenUsage },
    });
    if (thresholdTriggered) {
      this.broadcastSnapshot(true);
    } else {
      this.scheduleSave();
    }
  }

  private getInternalJob(jobId: string): InternalJob {
    const job = this.jobs.get(jobId);
    if (!job) throw new HttpError(404, "Proyecto no encontrado.");
    return job;
  }

  private toSummary(job: InternalJob): JobSummary {
    return {
      id: job.id,
      goal: job.goal,
      projectType: job.projectType,
      status: job.status,
      mode: job.mode,
      files: job.files.map((f) => ({ ...f })),
      workflow: {
        architecture: { ...job.workflow.architecture },
        development: { ...job.workflow.development },
        quality: { ...job.workflow.quality },
      },
      floorSignals: job.floorSignals ? { ...job.floorSignals } : {},
      checkpoints: (job.checkpoints ?? []).map(toPublicCheckpoint),
      blueprint: job.blueprint,
      primaryDeliverable: job.primaryDeliverable,
      tokenUsage: job.tokenUsage ? { ...job.tokenUsage } : createEmptyTokenUsage(),
      maxTokensBudget: job.maxTokensBudget,
      pausedByBudget: job.pausedByBudget,
      pausedByFloor: job.pausedByFloor ?? null,
      quality: job.quality ? { ...job.quality } : null,
      errors: job.errors.map((e) => ({ ...e })),
      activity: job.activity.slice(-150),
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      pendingStage: job.pendingStage,
    };
  }
}
