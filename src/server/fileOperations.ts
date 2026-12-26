import type { FileRecord, ProjectType, QualityReport, TokenUsage } from "../types";
import { buildWaveContextDigest } from "../lib/blueprint";
import { assembleDocumentHtml, runEditorialAudit } from "../lib/documentAssembly";
import {
  MAX_GOAL_CHARS,
  MAX_SAVED_TEXT_BYTES,
  extractJsonObject,
  runStaticAudit,
  splitTextSmart,
  unwrapCodeFence,
} from "../lib/projectRules";
import { mergeAuditFindings, verifyProjectCode } from "./codeVerifier";
import { processSingleFile } from "./fileProcessor";
import { runJobDocumentAudit, type JobRunnerHost } from "./jobRunner";
import {
  HttpError,
  buildFileRecord,
  type InternalJob,
  type InternalSourceFile,
} from "./jobTypes";
import { runQualityStage } from "./qualityRunner";

export function applyFileContentUpdate(
  host: JobRunnerHost,
  job: InternalJob,
  filePath: string,
  newContent: string
): FileRecord {
  const source = job.sourceFiles.find((s) => s.path === filePath);
  const record = job.files.find((f) => f.path === filePath);
  if (!source || !record) {
    throw new HttpError(404, `No se encontró el archivo ${filePath}.`);
  }
  if (!source.isText) {
    throw new HttpError(400, "No se pueden editar archivos binarios.");
  }
  if (Buffer.byteLength(newContent, "utf-8") > MAX_SAVED_TEXT_BYTES) {
    throw new HttpError(413, "El contenido editado supera el tamaño máximo permitido.");
  }

  source.content = newContent;
  source.parts = splitTextSmart(newContent);
  record.size = Buffer.byteLength(newContent, "utf-8");
  record.changed = newContent !== source.originalContent;
  record.status = "completed";
  record.error = undefined;

  const mdPath = job.primaryDeliverable?.mdPath ?? "documento.md";
  const htmlPath =
    job.primaryDeliverable?.htmlPath ?? job.primaryDeliverable?.path ?? "documento.html";
  const isDocumentMdEdit =
    job.projectType === "document" && filePath === mdPath && Boolean(job.blueprint?.document);
  const htmlSource = isDocumentMdEdit
    ? job.sourceFiles.find((s) => s.path === htmlPath)
    : undefined;
  const htmlRecord = isDocumentMdEdit
    ? job.files.find((f) => f.path === htmlPath)
    : undefined;
  const cssSource = isDocumentMdEdit
    ? job.sourceFiles.find((s) => s.path === "styles.css" && s.isText)
    : undefined;

  if (isDocumentMdEdit && job.blueprint?.document && htmlSource && htmlRecord) {
    const rebuiltHtml = assembleDocumentHtml(
      job.blueprint.document,
      newContent,
      cssSource?.content
    );
    htmlSource.content = rebuiltHtml;
    htmlSource.parts = splitTextSmart(rebuiltHtml);
    htmlRecord.size = Buffer.byteLength(rebuiltHtml, "utf-8");
    htmlRecord.changed = rebuiltHtml !== htmlSource.originalContent;
    htmlRecord.status = "completed";
    htmlRecord.error = undefined;

    const auditFiles = [
      { path: mdPath, content: newContent, isText: true },
      { path: htmlPath, content: rebuiltHtml, isText: true },
      ...(cssSource ? [{ path: "styles.css", content: cssSource.content, isText: true }] : []),
    ];
    const findings = [
      ...runEditorialAudit({
        blueprint: job.blueprint.document,
        markdown: newContent,
        html: rebuiltHtml,
        goal: job.goal,
      }),
      ...runStaticAudit(auditFiles),
    ];
    const errors = findings.filter((f) => f.severity === "error").length;
    const warns = findings.filter((f) => f.severity === "warning" || f.severity === "info").length;
    job.quality = {
      ...(job.quality ?? { aiCritique: "Auditoría editorial actualizada tras tu edición." }),
      status: errors > 0 ? "failed" : warns > 0 ? "warning" : "passed",
      summary:
        errors > 0
          ? `Se detectaron ${errors} error(es) crítico(s) tras tu edición.`
          : warns > 0
            ? `Sin errores críticos tras tu edición. ${warns} observación(es).`
            : `Auditoría editorial superada tras tu edición en ${auditFiles.length} archivo(s).`,
      findings: findings.slice(0, 60),
      checkedFiles: auditFiles.length,
    };
  } else if (job.quality) {
    const textFiles = job.sourceFiles.filter((f) => f.isText);
    const findings = runStaticAudit(
      textFiles.map((f) => ({ path: f.path, content: f.content, isText: f.isText }))
    );
    const errors = findings.filter((f) => f.severity === "error").length;
    const warns = findings.filter((f) => f.severity === "warning" || f.severity === "info").length;
    job.quality = {
      ...job.quality,
      status: errors > 0 ? "failed" : warns > 0 ? "warning" : "passed",
      summary:
        errors > 0
          ? `Se detectaron ${errors} error(es) crítico(s) tras tu edición.`
          : warns > 0
            ? `Sin errores críticos tras tu edición. ${warns} observación(es).`
            : `Auditoría superada tras tu edición en ${textFiles.length} archivo(s).`,
      findings: findings.slice(0, 50),
      checkedFiles: textFiles.length,
    };
  }

  host.recordActivity(job, {
    type: "file_updated",
    file: filePath,
    message: `Editado manualmente: ${filePath}.`,
  });
  host.broadcastSnapshot();
  return {
    ...record,
    content: source.content,
    originalContent: source.originalContent,
  };
}

export async function runSingleFileRetry(
  host: JobRunnerHost,
  job: InternalJob,
  filePath: string
): Promise<FileRecord> {
  const source = job.sourceFiles.find((s) => s.path === filePath);
  const record = job.files.find((f) => f.path === filePath);
  if (!source || !record) {
    throw new HttpError(404, `No se encontró el archivo ${filePath}.`);
  }

  if (job.maxTokensBudget && (job.tokenUsage?.totalTokens ?? 0) >= job.maxTokensBudget) {
    throw new HttpError(
      409,
      "El proyecto sigue pausado por límite de tokens. Amplía o elimina el presupuesto antes de reintentar este archivo."
    );
  }

  const wasFinishedWithErrors = job.status === "completed_with_errors";
  const wasDevError = job.workflow.development.status === "error";

  job.cancelled = false;
  job.pausedByFloor = null;
  job.pausedByBudget = false;
  host.ensureJobController(job.id);
  job.errors = job.errors.filter((e) => e.file !== filePath && e.file !== null);
  record.error = undefined;
  record.status = "working";
  host.broadcastSnapshot();

  try {
    const completedDigest = buildWaveContextDigest(
      job.sourceFiles
        .filter((s) => s.path !== filePath && s.isText && s.content.trim().length > 0)
        .map((s) => ({ path: s.path, purpose: s.purpose, content: s.content })),
      job.blueprint,
      { priorityPaths: source.dependsOn, maxChars: 8000 }
    );
    await processSingleFile(host, job, source, completedDigest);

    const remainingFileErrors = job.files
      .filter((f) => f.status === "error")
      .map((f) => ({
        file: f.path,
        message: f.error ?? "Error al procesar el archivo.",
      }));
    job.errors = remainingFileErrors;

    if (remainingFileErrors.length === 0 && (wasDevError || wasFinishedWithErrors)) {
      job.workflow.development = {
        ...job.workflow.development,
        status: "completed",
        detail: "Todos los archivos se recuperaron correctamente.",
      };
      job.workflow.quality = {
        ...job.workflow.quality,
        status: "working",
        detail: "Re-ejecutando auditoría de calidad (P6) tras la recuperación.",
      };
      host.recordActivity(job, {
        type: "stage_started",
        stage: "quality",
        message: "Re-auditoría automática de P6 iniciada tras recuperar archivos.",
      });
      host.broadcastSnapshot();

      let report: QualityReport;
      if (
        job.projectType === "document" &&
        job.blueprint?.document &&
        job.sourceFiles.some((f) => f.path === "documento.md")
      ) {
        report = await runJobDocumentAudit(host, job);
      } else {
        report = await runQualityStage(host, job);
      }

      job.quality = report;
      job.pendingStage = null;
      if (report.status === "failed") {
        job.workflow.quality = {
          ...job.workflow.quality,
          status: "error",
          detail: report.summary,
        };
        job.errors.push({ file: null, message: report.summary });
        job.status = "completed_with_errors";
      } else {
        job.workflow.quality = {
          ...job.workflow.quality,
          status: "completed",
          detail: "Re-auditoría de calidad superada tras recuperar el archivo.",
        };
        job.status = "completed";
        host.incrementJobsCompleted();
      }
      host.recordActivity(job, {
        type: "project_completed",
        status: job.status,
        message:
          job.status === "completed"
            ? "Archivo recuperado y re-auditoría P6 superada."
            : "Archivo recuperado, pero P6 mantiene incidencias por corregir.",
      });
    }

    host.broadcastSnapshot();
    return {
      ...record,
      content: source.content,
      originalContent: source.originalContent,
    };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    record.status = "error";
    record.error = msg;
    job.errors.push({ file: filePath, message: msg });
    if (wasFinishedWithErrors) {
      job.status = "completed_with_errors";
    }
    host.broadcastSnapshot();
    throw new HttpError(500, msg);
  } finally {
    host.deleteJobController(job.id);
  }
}

export async function applyCheckpointRestore(
  host: Pick<JobRunnerHost, "recordActivity" | "broadcastSnapshot">,
  job: InternalJob,
  checkpointId: string
): Promise<void> {
  if (job.status === "running" || job.status === "queued") {
    throw new HttpError(
      409,
      "Detén o espera a que termine la ejecución actual antes de restaurar un checkpoint."
    );
  }
  const list = job.checkpoints ?? [];
  const target = list.find((cp) => cp.id === checkpointId);
  if (!target) {
    throw new HttpError(404, "Checkpoint no encontrado.");
  }

  const omittedSet = new Set(target.omittedPaths ?? []);
  const snapshotPaths = new Set(target.files.map((f) => f.path));

  const nextSources: InternalSourceFile[] = [];
  const existingByPath = new Map(job.sourceFiles.map((s) => [s.path, s]));

  for (const existing of job.sourceFiles) {
    if (!existing.isText || !existing.editable || omittedSet.has(existing.path)) {
      nextSources.push(existing);
    } else if (snapshotPaths.has(existing.path)) {
      nextSources.push(existing);
    }
  }

  for (const snap of target.files) {
    const existing = existingByPath.get(snap.path);
    const parts = splitTextSmart(snap.content);
    if (existing) {
      existing.content = snap.content;
      existing.isText = true;
      existing.editable = snap.editable ?? existing.editable;
      existing.parts = parts;
    } else {
      nextSources.push({
        path: snap.path,
        mediaType: snap.mediaType || "text/plain",
        isText: true,
        editable: snap.editable ?? true,
        content: snap.content,
        originalContent: job.mode === "modify" ? snap.content : "",
        parts,
      });
    }
  }

  job.sourceFiles = nextSources;
  job.files = job.sourceFiles.map((source) => {
    const prevRec = job.files.find((f) => f.path === source.path);
    const built = buildFileRecord(source);
    if (!source.isText) {
      return prevRec ? { ...prevRec } : built;
    }
    const changed = source.content !== source.originalContent;
    return {
      ...built,
      status: !source.editable ? "preserved" : "completed",
      changed,
      autoRepaired: false,
      error: undefined,
    };
  });

  if (job.quality) {
    const textFiles = job.sourceFiles.filter((f) => f.isText);
    const staticInputs = textFiles.map((f) => ({
      path: f.path,
      content: f.content,
      isText: f.isText,
    }));
    const staticFindings = runStaticAudit(staticInputs);
    const verification = await verifyProjectCode(staticInputs);
    const findings = mergeAuditFindings(staticFindings, verification.findings);
    const errors = findings.filter((f) => f.severity === "error").length;
    const warns = findings.filter((f) => f.severity === "warning" || f.severity === "info").length;
    job.quality = {
      ...job.quality,
      status: errors > 0 ? "failed" : warns > 0 ? "warning" : "passed",
      summary:
        errors > 0
          ? `Se detectaron ${errors} error(es) crítico(s) tras restaurar ${target.label}.`
          : warns > 0
            ? `Sin errores críticos tras restaurar ${target.label}. ${warns} observación(es).`
            : `Auditoría superada tras restaurar ${target.label} en ${textFiles.length} archivo(s).`,
      findings: findings.slice(0, 50),
      checkedFiles: textFiles.length,
      verification: verification.summary,
    };
  }

  job.errors = [];
  host.recordActivity(job, {
    type: "checkpoint_restored",
    fromFloor: target.floor,
    message: `Archivos restaurados al checkpoint P${target.floor} (${target.label}, ${target.fileCount} archivo(s)).`,
  });
  host.broadcastSnapshot(true);
}

export async function runRefineGoal(params: {
  goal: string;
  projectType: ProjectType;
  providerReady: boolean;
  llm: JobRunnerHost["llm"];
  runLimited: JobRunnerHost["runLimited"];
  onUsage: (usage: TokenUsage) => void;
}): Promise<{ refinedGoal: string; missingInfo: string[] }> {
  const cleanGoal = typeof params.goal === "string" ? params.goal.trim() : "";
  if (cleanGoal.length < 8) {
    throw new HttpError(
      422,
      "Escribe una idea breve (mínimo 8 caracteres) para poder mejorar el encargo."
    );
  }
  if (cleanGoal.length > MAX_GOAL_CHARS) {
    throw new HttpError(
      422,
      `El encargo supera el límite máximo de ${MAX_GOAL_CHARS} caracteres.`
    );
  }
  if (!params.providerReady) {
    throw new HttpError(
      503,
      "No se ha configurado GEMINI_API_KEY en el servidor. Añádela en Settings > Secrets para mejorar el encargo."
    );
  }

  const typeLabels: Record<ProjectType, string> = {
    software: "software o aplicación web",
    document: "documento profesional o informe editorial",
    game: "juego interactivo 2D",
    script: "script o utilidad ejecutable",
  };

  const systemInstruction = [
    "Eres un director técnico senior de Vértice redactando especificaciones breves y claras en español.",
    "Reescribe el encargo del usuario para hacerlo concreto, estructurado y listo para ejecutar.",
    "Regla estricta anti-alucinación: NO inventes nombres de empresa, cifras, métricas reales, fechas, precios, URLs, marcas ni datos legales que el usuario no haya aportado.",
    "Cuando falte un dato clave para ejecutar sin suposiciones (audiencia, stack, formato, métricas, plazos o restricciones), indícalo explícitamente como [dato pendiente de confirmar] y lístalo en missingInfo.",
    `Mantén refinedGoal conciso y SIEMPRE por debajo de ${MAX_GOAL_CHARS - 20} caracteres, organizado en líneas breves con estos 4 bloques: Alcance, Funcionalidades clave, Criterios de calidad y Restricciones / datos por confirmar.`,
    'Devuelve ÚNICAMENTE un objeto JSON válido con la forma {"refinedGoal":"texto estructurado en español","missingInfo":["dato faltante breve"]}. Sin cercas Markdown ni texto extra.',
  ].join(" ");

  const prompt = [
    `Tipo de entrega: ${typeLabels[params.projectType] ?? typeLabels.software}.`,
    `Encargo original del usuario:\n${cleanGoal}`,
    "",
    "Estructura y mejora el encargo sin añadir datos inventados.",
  ].join("\n");

  let rawResponse: string;
  try {
    rawResponse = await params.runLimited(() =>
      params.llm.generateText({
        systemInstruction,
        prompt,
        thinkingLevel: "low",
        maxRetries: 1,
        onUsage: params.onUsage,
      })
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Error desconocido";
    throw new HttpError(502, `No se pudo mejorar el encargo en este momento: ${msg}`);
  }

  const parsed = extractJsonObject(rawResponse);
  let refinedGoal: string;
  let missingInfo: string[] = [];

  if (parsed && typeof parsed.refinedGoal === "string" && parsed.refinedGoal.trim()) {
    refinedGoal = parsed.refinedGoal.trim();
    if (Array.isArray(parsed.missingInfo)) {
      missingInfo = parsed.missingInfo
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim())
        .slice(0, 6);
    }
  } else {
    refinedGoal = unwrapCodeFence(rawResponse).trim();
  }

  if (!refinedGoal) {
    throw new HttpError(502, "La IA devolvió una propuesta vacía. Inténtalo de nuevo.");
  }

  if (refinedGoal.length > MAX_GOAL_CHARS) {
    refinedGoal = refinedGoal.slice(0, MAX_GOAL_CHARS).trimEnd();
  }

  return { refinedGoal, missingInfo };
}
