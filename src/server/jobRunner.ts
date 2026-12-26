import type { PlanEntry, ProjectBlueprint, QualityReport, WorkflowStageId } from "../types";
import { MAX_REVIEW_ROUNDS, splitTextSmart } from "../lib/projectRules";
import { analyzeModifyPlan, createProjectBlueprint } from "./blueprintPlanner";
import {
  runDocumentBuildFloors,
  runDocumentFloor1Plan,
  runDocumentFloor6Audit,
  type DocumentPipelineHost,
} from "./documentPipeline";
import { processAllFiles } from "./fileProcessor";
import { isAbortError } from "./geminiClient";
import {
  buildFileRecord,
  type InternalJob,
  type OrchestratorRuntimeHost,
} from "./jobTypes";
import { runQualityStage } from "./qualityRunner";

const STAGES: WorkflowStageId[] = ["architecture", "development", "quality"];

export interface JobRunnerHost extends OrchestratorRuntimeHost {
  ensureJobController: (jobId: string) => AbortController;
  deleteJobController: (jobId: string) => void;
  deletePauseGate: (jobId: string) => void;
  createDocumentHost: (job: InternalJob) => DocumentPipelineHost;
  waitForReview: (
    job: InternalJob,
    stage: WorkflowStageId
  ) => Promise<{ action: "approve" | "revise"; feedback: string }>;
  incrementJobsCompleted: () => void;
}

export async function runJobDocumentAudit(
  host: JobRunnerHost,
  job: InternalJob
): Promise<QualityReport> {
  const mdFile = job.sourceFiles.find((f) => f.path === "documento.md")!;
  const htmlFile = job.sourceFiles.find((f) => f.path === "documento.html");
  const cssFile = job.sourceFiles.find((f) => f.path === "styles.css");
  const auditOut = await runDocumentFloor6Audit(
    host.createDocumentHost(job),
    job.id,
    job.goal,
    job.blueprint!.document!,
    mdFile.content,
    htmlFile?.content ?? "",
    cssFile?.content
  );
  if (auditOut.repaired) {
    mdFile.content = auditOut.markdown;
    mdFile.parts = splitTextSmart(auditOut.markdown);
    const mdRec = job.files.find((f) => f.path === "documento.md");
    if (mdRec) {
      mdRec.size = Buffer.byteLength(auditOut.markdown, "utf-8");
      mdRec.autoRepaired = true;
    }
    if (htmlFile) {
      htmlFile.content = auditOut.html;
      htmlFile.parts = splitTextSmart(auditOut.html);
      const htmlRec = job.files.find((f) => f.path === "documento.html");
      if (htmlRec) {
        htmlRec.size = Buffer.byteLength(auditOut.html, "utf-8");
        htmlRec.autoRepaired = true;
      }
    }
    host.incrementAutoRepair(1);
  }
  return auditOut.report;
}

export async function executeJobPipeline(host: JobRunnerHost, job: InternalJob): Promise<void> {
  host.ensureJobController(job.id);
  job.status = "running";
  job.updatedAt = Date.now();
  host.broadcastSnapshot();

  try {
    const originallyEditablePaths = new Set(
      job.sourceFiles.filter((s) => s.editable).map((s) => s.path)
    );
    let approvedBlueprint: ProjectBlueprint | null = null;
    let preservedInModify = new Map<string, string>();

    for (let round = 1; round <= MAX_REVIEW_ROUNDS; round++) {
      if (job.cancelled) return;
      job.workflow.architecture = {
        status: "working",
        label: "Planificación",
        detail: job.reviewFeedback.architecture
          ? "Actualizando el plan con tus observaciones."
          : job.mode === "modify"
            ? "Planta 1 está analizando qué archivos modificar, conservar y en qué orden."
            : job.projectType === "document"
              ? "Planta 1 está diseñando el índice editorial, tono y glosario."
              : "Planta 1 está diseñando la arquitectura y dependencias del proyecto.",
        reviewRound: round,
      };
      host.recordActivity(job, { type: "stage_started", stage: "architecture" });
      host.broadcastSnapshot();

      let blueprint: ProjectBlueprint;
      if (job.mode === "modify") {
        const impact = await analyzeModifyPlan(
          host,
          job,
          originallyEditablePaths,
          job.reviewFeedback.architecture ?? ""
        );
        blueprint = impact.blueprint;
        preservedInModify = impact.preservedReasons;
      } else if (job.projectType === "document") {
        blueprint = await runDocumentFloor1Plan(
          host.createDocumentHost(job),
          job.id,
          job.goal,
          job.reviewFeedback.architecture ?? ""
        );
      } else {
        blueprint = await createProjectBlueprint(host, job, job.reviewFeedback.architecture ?? "");
      }
      if (job.cancelled) return;

      const plan: PlanEntry[] = blueprint.files.map((f) => ({
        path: f.path,
        purpose: f.purpose,
      }));
      job.blueprint = blueprint;
      const preservedCount = job.mode === "modify" ? preservedInModify.size : 0;
      job.workflow.architecture = {
        status: "waiting_confirmation",
        label: "Planificación",
        detail:
          job.mode === "modify"
            ? `Plan de impacto listo: ${plan.length} archivo(s) a modificar${preservedCount > 0 ? ` y ${preservedCount} conservado(s) sin cambios` : ""}. Aprueba para iniciar Desarrollo o pide ajustes.`
            : job.projectType === "document" && blueprint.document
              ? `Revisa el blueprint editorial (${blueprint.document.sections.length} secciones, formato ${blueprint.document.targetFormat.toUpperCase()}). Aprueba para iniciar P2→P5.`
              : `Revisa la arquitectura propuesta (${plan.length} archivos con dependencias). Aprueba para iniciar Desarrollo o pide ajustes.`,
        reviewRound: round,
        plan,
        blueprint,
      };
      const decision = await host.waitForReview(job, "architecture");
      if (decision.action === "approve") {
        approvedBlueprint = blueprint;
        break;
      }
      job.reviewFeedback.architecture = decision.feedback;
    }

    if (!approvedBlueprint) {
      throw new Error(`Se alcanzó el límite de ${MAX_REVIEW_ROUNDS} revisiones en Planificación.`);
    }

    job.blueprint = approvedBlueprint;
    if (job.mode === "scratch") {
      job.sourceFiles = approvedBlueprint.files.map((entry) => ({
        path: entry.path,
        mediaType: entry.path.endsWith(".html")
          ? "text/html"
          : entry.path.endsWith(".css")
            ? "text/css"
            : entry.path.endsWith(".md")
              ? "text/markdown"
              : "text/plain",
        isText: true,
        editable: true,
        purpose: entry.purpose,
        floor: entry.floor,
        dependsOn: entry.dependsOn,
        content: "",
        originalContent: "",
        parts: splitTextSmart(""),
      }));
      job.files = job.sourceFiles.map((s) => buildFileRecord(s));
      host.broadcastSnapshot();
    } else {
      // Apply approved modify impact plan strictly across uploaded files
      const specByPath = new Map(approvedBlueprint.files.map((f) => [f.path, f]));
      for (const source of job.sourceFiles) {
        const record = job.files.find((f) => f.path === source.path);
        const spec = specByPath.get(source.path);
        if (spec && originallyEditablePaths.has(source.path)) {
          source.editable = true;
          source.purpose = spec.purpose;
          source.floor = spec.floor;
          source.dependsOn = spec.dependsOn;
          if (record) {
            record.editable = true;
            record.purpose = spec.purpose;
            record.status = "queued";
          }
        } else {
          const reason =
            preservedInModify.get(source.path) ?? "Conservado sin cambios según el plan de impacto.";
          source.editable = false;
          source.purpose = reason;
          source.dependsOn = [];
          if (record) {
            record.editable = false;
            record.purpose = reason;
            record.status = "preserved";
            record.changed = false;
          }
        }
      }
      host.broadcastSnapshot();
    }
    host.captureFloorCheckpoint(
      job,
      1,
      job.mode === "modify" ? "Estado base tras P1" : "Planificación P1 aprobada"
    );
    host.broadcastSnapshot();

    let finished = false;
    let feedback = "";

    for (let round = 1; round <= MAX_REVIEW_ROUNDS; round++) {
      if (job.cancelled) return;
      job.errors = [];
      job.quality = null;
      job.reviewFeedback.development = feedback;
      job.workflow.development = {
        status: "working",
        label: "Desarrollo",
        detail:
          job.mode === "scratch" && job.projectType === "document"
            ? "Ejecutando tubería editorial real (P2 diseño → P3 redacción → P4 visuales → P5 ensamblaje)."
            : feedback
              ? "Incorporando tus observaciones en los archivos."
              : "Ejecutando archivos por oleadas topológicas respetando la especialidad de cada planta.",
        reviewRound: round,
      };
      host.recordActivity(job, { type: "stage_started", stage: "development" });
      host.broadcastSnapshot();

      if (job.mode === "scratch" && job.projectType === "document" && job.blueprint?.document) {
        const docOutput = await runDocumentBuildFloors(
          host.createDocumentHost(job),
          job.id,
          job.goal,
          job.blueprint.document,
          feedback
        );
        if (job.cancelled) return;

        job.sourceFiles = docOutput.files.map((f) => ({
          path: f.path,
          mediaType: f.mediaType,
          isText: true,
          editable: true,
          purpose: f.purpose,
          floor: f.path === "styles.css" ? 2 : 5,
          dependsOn: f.path === "documento.html" ? ["styles.css", "documento.md"] : [],
          content: f.content,
          originalContent: "",
          parts: splitTextSmart(f.content),
        }));
        job.files = job.sourceFiles.map((s) => ({
          ...buildFileRecord(s),
          status: "completed",
          changed: true,
        }));
        job.primaryDeliverable = docOutput.primaryDeliverable;
        host.incrementFilesGenerated(docOutput.files.length);
        const stylesOnly = job.sourceFiles.filter((s) => s.path === "styles.css");
        if (stylesOnly.length > 0) {
          host.captureFloorCheckpoint(job, 2, "Diseño editorial P2", stylesOnly);
        }
        host.captureFloorCheckpoint(job, 5, "Ensamblaje P5 completado");
        host.broadcastSnapshot();
      } else {
        await processAllFiles(host, job);
        if (job.cancelled) return;
      }

      if (job.errors.length > 0) {
        job.workflow.development = {
          ...job.workflow.development,
          status: "error",
          detail:
            "Algunos archivos fallaron. Puedes reintentar cada archivo individualmente desde la lista.",
        };
        job.workflow.quality = {
          ...job.workflow.quality,
          status: "error",
          detail: "Calidad no se ejecutó debido a errores previos en Desarrollo.",
        };
        break;
      }

      job.workflow.development = {
        ...job.workflow.development,
        status: "waiting_confirmation",
        detail:
          job.projectType === "document"
            ? "Documento ensamblado (documento.md y documento.html). Aprueba para iniciar auditoría editorial en P6."
            : "Revisa el código generado. Aprueba para pasar a Calidad o solicita cambios.",
        reviewRound: round,
      };
      const devDecision = await host.waitForReview(job, "development");
      if (devDecision.action === "revise") {
        feedback = devDecision.feedback;
        continue;
      }

      job.workflow.quality = {
        status: "working",
        label: "Calidad",
        detail:
          job.projectType === "document"
            ? "Ejecutando auditoría editorial y auto-reparación en P6."
            : "Ejecutando auditoría estática y revisión de calidad con IA.",
        reviewRound: round,
      };
      host.recordActivity(job, { type: "stage_started", stage: "quality" });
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
      if (job.cancelled) return;

      job.quality = report;
      host.captureFloorCheckpoint(
        job,
        6,
        job.projectType === "document" ? "Auditoría editorial P6" : "Auditoría P6 completada"
      );
      job.workflow.quality = {
        status: "waiting_confirmation",
        label: "Calidad",
        detail:
          report.status === "failed"
            ? "La auditoría detectó errores. Puedes devolver el trabajo a Desarrollo, editarlos en Archivos o finalizar."
            : report.status === "warning"
              ? "Auditoría completada con advertencias menores. Revisa el informe antes de entregar."
              : "Todas las comprobaciones han pasado. Listo para entregar.",
        reviewRound: round,
      };

      const qaDecision = await host.waitForReview(job, "quality");
      if (qaDecision.action === "revise") {
        feedback = qaDecision.feedback;
        job.workflow.quality = {
          ...job.workflow.quality,
          status: "queued",
          detail: "Devolviendo observaciones a Desarrollo.",
        };
        continue;
      }

      if (report.status === "failed") {
        job.workflow.quality = {
          ...job.workflow.quality,
          status: "error",
          detail: "Entrega finalizada con errores documentados.",
        };
        job.errors.push({ file: null, message: report.summary });
      } else {
        job.workflow.quality = {
          ...job.workflow.quality,
          status: "completed",
          detail: "Calidad aprobada y proyecto listo para descarga.",
        };
      }
      finished = true;
      break;
    }

    if (!finished && job.errors.length === 0) {
      const msg = `Se alcanzó el límite de ${MAX_REVIEW_ROUNDS} rondas de revisión.`;
      job.errors.push({ file: null, message: msg });
      job.workflow.development = { ...job.workflow.development, status: "error", detail: msg };
      job.workflow.quality = { ...job.workflow.quality, status: "error", detail: msg };
    }
  } catch (error) {
    if (job.cancelled || isAbortError(error)) return;
    const message = error instanceof Error ? error.message : String(error);
    job.errors.push({ file: null, message });
    for (const stage of STAGES) {
      const st = job.workflow[stage].status;
      if (st === "working" || st === "waiting_confirmation") {
        job.workflow[stage] = { ...job.workflow[stage], status: "error", detail: message };
      }
    }
    host.recordActivity(job, { type: "error", message });
  } finally {
    host.deleteJobController(job.id);
    host.deletePauseGate(job.id);
  }

  if (job.cancelled) return;

  job.status = job.errors.length > 0 ? "completed_with_errors" : "completed";
  if (job.status === "completed") {
    host.incrementJobsCompleted();
  }
  job.pendingStage = null;
  job.updatedAt = Date.now();
  host.recordActivity(job, {
    type: "project_completed",
    status: job.status,
    message:
      job.status === "completed"
        ? "Proyecto completado y listo para exportar en ZIP."
        : "Proyecto finalizado con observaciones pendientes.",
  });
  host.broadcastSnapshot(true);
}
