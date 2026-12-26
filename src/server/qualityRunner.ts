import type { QualityReport } from "../types";
import {
  buildQualityAuditDigest,
  extractJsonObject,
  getRepairableErrors,
  runStaticAudit,
  unwrapCodeFence,
} from "../lib/projectRules";
import { mergeAuditFindings, verifyProjectCode } from "./codeVerifier";
import { createThrottledProgressReporter } from "./documentPipeline";
import type { InternalJob, InternalSourceFile, OrchestratorRuntimeHost } from "./jobTypes";

export interface SelfRepairOptions {
  existingAgentId?: string;
  isSeamValidation?: boolean;
  seamLines?: number[];
  stage?: "development" | "quality";
}

export async function attemptSelfRepair(
  host: OrchestratorRuntimeHost,
  job: InternalJob,
  source: InternalSourceFile,
  brokenCode: string,
  errors: { line?: number; message: string }[],
  options?: SelfRepairOptions
): Promise<string> {
  const reuseExisting = Boolean(options?.existingAgentId);
  const agentId =
    options?.existingAgentId ?? (await host.acquireAgent(6, host.getJobSignal(job.id)));
  const agent = host.getAgentOrThrow(agentId);
  const prevFile = agent.file;
  const prevActivity = agent.activity;
  const prevPart = agent.part;
  agent.state = "Working";
  agent.jobId = job.id;
  agent.file = source.path;
  agent.part = 1;
  agent.activity = options?.isSeamValidation
    ? "Corrigiendo costuras entre fragmentos"
    : "Auto-corrigiendo archivo";
  host.broadcastSnapshot();

  try {
    const errorList = errors
      .map((e) => `- ${e.line ? `Línea ${e.line}: ` : ""}${e.message}`)
      .join("\n");
    const seamHint =
      options?.isSeamValidation && options.seamLines && options.seamLines.length > 0
        ? `\nContexto de ensamblado: este archivo se unió a partir de múltiples fragmentos en las líneas ${options.seamLines.join(", ")}. Corrige cualquier desajuste de delimitadores, llaves o etiquetas HTML en el archivo completo unido.\n`
        : "";

    const repairStage = options?.stage ?? "development";
    const repairProgress = createThrottledProgressReporter(
      (ev) => host.emitProgress(job, ev),
      { stage: repairStage, floor: 6, file: `Auto-fix ${source.path}`, part: 1 }
    );
    repairProgress.start(`Corrigiendo errores detectados en ${source.path}…`);
    const result = await host.runLimited(() =>
      host.llm.generateText({
        systemInstruction:
          "Eres un ingeniero senior especialista en depuración. Corrige exclusivamente los errores detectados sin alterar la funcionalidad prevista. Devuelve únicamente el archivo completo corregido, sin explicaciones ni cercas Markdown.",
        prompt: `Archivo: ${source.path}\n${seamHint}\nErrores detectados por la auditoría:\n${errorList}\n\nCódigo actual:\n${brokenCode}`,
        thinkingLevel: "low",
        maxRetries: 1,
        signal: host.getJobSignal(job.id),
        onUsage: (usage) => host.recordTokenUsage(job, usage),
        onProgress: repairProgress.onChunk,
      })
    );
    const cleaned = unwrapCodeFence(result);
    repairProgress.finish(cleaned);
    return cleaned;
  } finally {
    if (reuseExisting) {
      agent.file = prevFile;
      agent.activity = prevActivity;
      agent.part = prevPart;
    } else {
      host.releaseAgent(agentId);
    }
  }
}

export async function runQualityStage(
  host: OrchestratorRuntimeHost,
  job: InternalJob
): Promise<QualityReport> {
  const agentId = await host.acquireAgent(6, host.getJobSignal(job.id));
  const agent = host.getAgentOrThrow(agentId);
  agent.state = "Working";
  agent.jobId = job.id;
  agent.file = "Auditoría";
  agent.part = 1;
  agent.activity = "Auditando código";
  host.recordActivity(job, {
    type: "agent_started",
    actor: agentId,
    stage: "quality",
    file: "Auditoría de calidad",
  });
  host.broadcastSnapshot();

  try {
    const textFiles = job.sourceFiles.filter((f) => f.isText);
    const staticInputs = textFiles.map((f) => ({
      path: f.path,
      content: f.content,
      isText: f.isText,
    }));
    const initialStaticFindings = runStaticAudit(staticInputs);
    const initialVerification = await verifyProjectCode(staticInputs);
    let findings = mergeAuditFindings(initialStaticFindings, initialVerification.findings);
    let verificationSummary = initialVerification.summary;

    // 1-pass bounded auto-repair in P6 for software/game/script projects (max 3 files)
    const MAX_P6_REPAIRS = 3;
    const repairedInP6: string[] = [];
    if (!job.cancelled && !job.pausedByBudget) {
      const initialRepairable = getRepairableErrors(findings);
      if (initialRepairable.length > 0) {
        const errorCountsByFile = new Map<string, number>();
        for (const err of initialRepairable) {
          errorCountsByFile.set(err.file, (errorCountsByFile.get(err.file) ?? 0) + 1);
        }
        const repairCandidates = Array.from(errorCountsByFile.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([filePath]) => filePath)
          .filter((filePath) => {
            const src = job.sourceFiles.find((f) => f.path === filePath);
            return Boolean(src && src.isText && src.editable);
          })
          .slice(0, MAX_P6_REPAIRS);

        for (const filePath of repairCandidates) {
          if (job.cancelled || job.pausedByBudget) break;
          const source = job.sourceFiles.find((f) => f.path === filePath);
          const record = job.files.find((f) => f.path === filePath);
          if (!source || !record) continue;

          const beforeErrors = getRepairableErrors(findings).filter((e) => e.file === filePath);
          if (beforeErrors.length === 0) continue;

          try {
            const candidateContent = await attemptSelfRepair(
              host,
              job,
              source,
              source.content,
              beforeErrors.map((e) => ({ line: e.line, message: e.message })),
              { existingAgentId: agentId, stage: "quality" }
            );
            if (job.cancelled) break;
            if (!candidateContent.trim()) continue;

            const simulatedFiles = textFiles.map((f) =>
              f.path === filePath
                ? { path: f.path, content: candidateContent, isText: true }
                : { path: f.path, content: f.content, isText: f.isText }
            );
            const candidateStaticFindings = runStaticAudit(simulatedFiles);
            const candidateVerification = await verifyProjectCode(simulatedFiles);
            const candidateFindings = mergeAuditFindings(
              candidateStaticFindings,
              candidateVerification.findings
            );
            const afterFileErrorCount = getRepairableErrors(candidateFindings).filter(
              (e) => e.file === filePath
            ).length;
            const beforeTotalErrorCount = getRepairableErrors(findings).length;
            const afterTotalErrorCount = getRepairableErrors(candidateFindings).length;

            // Accept repair strictly only if it reduces errors without introducing regressions
            if (
              afterFileErrorCount < beforeErrors.length &&
              afterTotalErrorCount < beforeTotalErrorCount
            ) {
              source.content = candidateContent;
              record.size = Buffer.byteLength(candidateContent, "utf-8");
              record.changed = candidateContent !== source.originalContent;
              record.autoRepaired = true;
              host.incrementAutoRepair(1);
              repairedInP6.push(filePath);
              findings = candidateFindings;
              verificationSummary = candidateVerification.summary;
              host.recordActivity(job, {
                type: "file_repaired",
                actor: agentId,
                stage: "quality",
                file: filePath,
                message: `Auto-corrección P6 aplicada en ${filePath} (${beforeErrors.length} → ${afterFileErrorCount} error(es)).`,
              });
            }
          } catch {
            // Preserve original file intact; continue checking budget/cancellation for next file
          }
        }
      }
    }

    const remainingErrorFiles = Array.from(
      new Set(getRepairableErrors(findings).map((f) => f.file))
    );
    const errorCount = findings.filter((f) => f.severity === "error").length;
    const warnCount = findings.filter(
      (f) => f.severity === "warning" || f.severity === "info"
    ).length;

    const digest = buildQualityAuditDigest(
      textFiles.map((f) => ({ path: f.path, content: f.content, isText: f.isText })),
      findings,
      14000
    );

    const p6Progress = createThrottledProgressReporter(
      (ev) => host.emitProgress(job, ev),
      { stage: "quality", floor: 6, file: "Auditoría de calidad", part: 1 }
    );
    p6Progress.start("Redactando evaluación de calidad QA…");

    let aiCritique = "Revisión completada.";
    let actionableFindings: string[] = [];
    let repairFiles: string[] = [...remainingErrorFiles];

    if (job.pausedByBudget) {
      aiCritique =
        "Se ejecutó la auditoría estática automática. La evaluación narrativa de IA se omitió porque se alcanzó el presupuesto máximo de tokens.";
      p6Progress.finish(aiCritique);
    } else {
      try {
        const findingPreview = findings
          .slice(0, 15)
          .map(
            (f) =>
              `- [${f.severity}] ${f.file}${f.line ? `:${f.line}` : ""} (${f.rule}): ${f.message}`
          )
          .join("\n");

        const rawCritique = await host.runLimited(() =>
          host.llm.generateText({
            systemInstruction:
              'Eres un ingeniero QA senior. Evalúa la coherencia, calidad y riesgos del proyecto y responde ÚNICAMENTE con un objeto JSON válido con esta estructura: {"summary":"resumen directo en español (1-2 frases)","actionableFindings":["hallazgo accionable concreto"],"filesToRepair":["ruta/archivo"]}. Sin cercas Markdown ni texto extra.',
            prompt: `Objetivo:\n${job.goal}\n\nHallazgos estáticos: ${errorCount} errores, ${warnCount} avisos${repairedInP6.length > 0 ? `, ${repairedInP6.length} auto-reparado(s) en P6` : ""}.\n${findingPreview ? `\nDetalle de hallazgos:\n${findingPreview}\n` : ""}\nDigest priorizado de archivos:\n${digest}`,
            thinkingLevel: "minimal",
            signal: host.getJobSignal(job.id),
            onUsage: (usage) => host.recordTokenUsage(job, usage),
            onProgress: p6Progress.onChunk,
          })
        );

        const parsed = extractJsonObject(rawCritique);
        if (parsed && (typeof parsed.summary === "string" || Array.isArray(parsed.actionableFindings))) {
          const summaryText =
            typeof parsed.summary === "string" && parsed.summary.trim()
              ? parsed.summary.trim()
              : "Auditoría QA completada.";
          actionableFindings = Array.isArray(parsed.actionableFindings)
            ? parsed.actionableFindings
                .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
                .map((item) => item.trim())
                .slice(0, 8)
            : [];
          const llmRepairFiles = Array.isArray(parsed.filesToRepair)
            ? parsed.filesToRepair
                .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
                .map((item) => item.trim())
            : [];
          repairFiles = Array.from(new Set([...remainingErrorFiles, ...llmRepairFiles]));

          const lines = [summaryText];
          for (const finding of actionableFindings) {
            lines.push(`- ${finding}`);
          }
          if (repairFiles.length > 0) {
            lines.push(`Archivos a reparar: ${repairFiles.join(", ")}`);
          }
          aiCritique = lines.join("\n");
        } else {
          aiCritique = rawCritique.trim() || "Revisión completada.";
        }
        p6Progress.finish(aiCritique);
      } catch {
        aiCritique =
          "Se ejecutó la auditoría estática automática. La evaluación narrativa de IA no estuvo disponible en este intento.";
        p6Progress.finish(aiCritique);
      }
    }

    const status: QualityReport["status"] =
      errorCount > 0 ? "failed" : warnCount > 0 ? "warning" : "passed";
    const repairSuffix =
      repairedInP6.length > 0 ? ` (${repairedInP6.length} archivo(s) auto-reparado(s) en P6)` : "";
    const summary =
      status === "failed"
        ? `Se detectaron ${errorCount} error(es) crítico(s) en ${textFiles.length} archivo(s)${repairSuffix}.`
        : status === "warning"
          ? `Sin errores críticos. ${warnCount} observación(es) menor(es) en ${textFiles.length} archivo(s)${repairSuffix}.`
          : `Auditoría superada sin incidencias en ${textFiles.length} archivo(s)${repairSuffix}.`;

    agent.tasksCompleted += 1;
    host.recordActivity(job, {
      type: "agent_completed",
      actor: agentId,
      stage: "quality",
      file: "Auditoría de calidad",
    });

    return {
      status,
      summary,
      findings: findings.slice(0, 50),
      aiCritique: aiCritique.trim(),
      checkedFiles: textFiles.length,
      verification: verificationSummary,
      ...(actionableFindings.length > 0 ? { actionableFindings } : {}),
      ...(repairFiles.length > 0 ? { repairFiles } : {}),
    };
  } finally {
    host.releaseAgent(agentId);
  }
}
