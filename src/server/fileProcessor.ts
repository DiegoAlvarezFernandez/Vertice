import type { FilePartRecord } from "../types";
import {
  buildWaveContextDigest,
  extractFileOutlineSummary,
  orderIntoTopologicalWaves,
} from "../lib/blueprint";
import {
  findSeamAuditErrors,
  getPartSeamLines,
  getRepairableErrors,
  isStructuralSeamRule,
  runStaticAudit,
  splitTextSmart,
  unwrapCodeFence,
} from "../lib/projectRules";
import { createThrottledProgressReporter } from "./documentPipeline";
import {
  pickPreferredFloor,
  type InternalJob,
  type InternalSourceFile,
  type OrchestratorRuntimeHost,
} from "./jobTypes";
import { attemptSelfRepair } from "./qualityRunner";

export { pickPreferredFloor };

export async function processAllFiles(
  host: OrchestratorRuntimeHost,
  job: InternalJob
): Promise<void> {
  const byPath = new Map(job.sourceFiles.map((s) => [s.path, s]));
  const { waves } = orderIntoTopologicalWaves(
    job.sourceFiles.map((s) => ({
      id: s.path,
      dependsOn: s.dependsOn ?? [],
    })),
    { onCycle: "break" }
  );

  // Seed with preserved text files so modified files can read their contracts
  const completedForDigest: { path: string; purpose?: string; content: string }[] = job.sourceFiles
    .filter((s) => !s.editable && s.isText && s.content.trim().length > 0)
    .map((s) => ({ path: s.path, purpose: s.purpose, content: s.content }));

  // Track editable files per floor so we snapshot each floor once its assigned files complete
  const remainingByFloor = new Map<number, number>();
  for (const s of job.sourceFiles) {
    if (!s.editable) continue;
    const fl = pickPreferredFloor(s);
    remainingByFloor.set(fl, (remainingByFloor.get(fl) ?? 0) + 1);
  }
  const checkpointedFloors = new Set<number>();

  for (const wave of waves) {
    await host.waitIfPaused(job);
    if (job.cancelled) return;
    const waveSources = wave
      .map((node) => byPath.get(node.id))
      .filter((s): s is InternalSourceFile => Boolean(s));

    const results = await Promise.allSettled(
      waveSources.map((source) => {
        const fileContext = buildWaveContextDigest(completedForDigest, job.blueprint, {
          priorityPaths: source.dependsOn,
          maxChars: 8000,
        });
        return processSingleFile(host, job, source, fileContext);
      })
    );

    const touchedFloorsThisWave = new Set<number>();
    results.forEach((result, index) => {
      const file = waveSources[index];
      if (file.editable) {
        const fl = pickPreferredFloor(file);
        remainingByFloor.set(fl, Math.max(0, (remainingByFloor.get(fl) ?? 1) - 1));
        touchedFloorsThisWave.add(fl);
      }
      if (result.status === "rejected") {
        const msg = result.reason instanceof Error ? result.reason.message : String(result.reason);
        host.incrementFailedFiles(1);
        job.errors.push({ file: file.path, message: msg });
      } else if (
        file.isText &&
        file.content.trim() &&
        !completedForDigest.some((c) => c.path === file.path)
      ) {
        completedForDigest.push({
          path: file.path,
          purpose: file.purpose,
          content: file.content,
        });
      }
    });

    const finishedFloors = Array.from(touchedFloorsThisWave)
      .filter((fl) => !checkpointedFloors.has(fl) && (remainingByFloor.get(fl) ?? 0) === 0)
      .sort((a, b) => a - b);
    for (const fl of finishedFloors) {
      checkpointedFloors.add(fl);
      host.captureFloorCheckpoint(job, fl, `Planta ${fl} completada`);
    }
    if (finishedFloors.length > 0) {
      host.broadcastSnapshot();
    }
  }
}

export async function processSingleFile(
  host: OrchestratorRuntimeHost,
  job: InternalJob,
  source: InternalSourceFile,
  waveContext = ""
): Promise<void> {
  if (job.cancelled) return;
  const record = job.files.find((f) => f.path === source.path)!;
  if (!source.editable) {
    record.status = "preserved";
    record.changed = false;
    return;
  }

  record.status = "working";
  record.autoRepaired = false;
  host.broadcastSnapshot();

  const fileOutline =
    job.mode === "modify"
      ? extractFileOutlineSummary(source.originalContent, source.path, 900)
      : "";

  const partResults = await Promise.all(
    source.parts.map((chunk, idx) =>
      processPart(host, job, source, record.parts[idx], chunk, waveContext, fileOutline)
    )
  );
  if (job.cancelled) return;

  let updated = partResults.join("");

  // Seam validation when joining multiple modify fragments
  const seamLines = source.parts.length > 1 ? getPartSeamLines(partResults) : [];
  const auditFindings = runStaticAudit([{ path: source.path, content: updated, isText: true }]);
  const auditErrors = getRepairableErrors(auditFindings);
  const seamErrors = seamLines.length > 0 ? findSeamAuditErrors(auditErrors, seamLines) : [];
  const hasStructuralSeamError =
    seamLines.length > 0 &&
    (seamErrors.length > 0 || auditErrors.some((e) => isStructuralSeamRule(e.rule)));

  // Automatic 1-pass self-repair if static audit detects critical errors (including seam errors)
  if (auditErrors.length > 0 && !job.cancelled && !job.pausedByBudget) {
    const repairErrorContext = hasStructuralSeamError
      ? [
          ...auditErrors.map((e) => ({ line: e.line, message: e.message })),
          {
            message: `Error estructural tras unir ${source.parts.length} fragmentos (costuras cerca de las líneas ${seamLines.join(", ")}). Revisa delimitadores, llaves y etiquetas HTML en el archivo completo unido.`,
          },
        ]
      : auditErrors.map((e) => ({ line: e.line, message: e.message }));

    try {
      const repaired = await attemptSelfRepair(host, job, source, updated, repairErrorContext, {
        isSeamValidation: hasStructuralSeamError,
        seamLines,
        stage: "development",
      });
      const postErrors = getRepairableErrors(
        runStaticAudit([{ path: source.path, content: repaired, isText: true }])
      );
      if (repaired.trim() && postErrors.length < auditErrors.length) {
        updated = repaired;
        record.autoRepaired = true;
        host.incrementAutoRepair(1);
        host.recordActivity(job, {
          type: "file_repaired",
          stage: "development",
          file: source.path,
          message: hasStructuralSeamError
            ? `Auto-corrección de costuras aplicada en ${source.path} (${auditErrors.length} → ${postErrors.length} error(es)).`
            : `Auto-corrección aplicada en ${source.path}.`,
        });
      }
    } catch {
      // Keep original output; Quality stage will surface any remaining issue
    }
  }

  source.content = updated;
  const size = Buffer.byteLength(updated, "utf-8");
  const changed = updated !== source.originalContent;
  record.status = "completed";
  record.changed = changed;
  record.size = size;
  record.error = undefined;
  host.incrementFilesGenerated(1);

  host.recordActivity(job, {
    type: "file_completed",
    stage: "development",
    file: source.path,
  });
  host.broadcastSnapshot();
}

export async function processPart(
  host: OrchestratorRuntimeHost,
  job: InternalJob,
  source: InternalSourceFile,
  partRecord: FilePartRecord,
  chunk: ReturnType<typeof splitTextSmart>[number],
  waveContext = "",
  fileOutline = ""
): Promise<string> {
  const agentId = await host.acquireAgent(pickPreferredFloor(source), host.getJobSignal(job.id));
  const agent = host.getAgentOrThrow(agentId);
  agent.state = "Working";
  agent.jobId = job.id;
  agent.file = source.path;
  agent.part = partRecord.number;
  agent.activity = job.mode === "scratch" ? "Escribiendo código" : "Optimizando bloque";

  partRecord.status = "working";
  partRecord.agentId = agentId;
  host.recordActivity(job, {
    type: "agent_started",
    actor: agentId,
    stage: "development",
    file: source.path,
    part: partRecord.number,
  });
  host.broadcastSnapshot();

  let succeeded = false;
  try {
    const projectTree = job.sourceFiles
      .map((s) => `- ${s.path}${s.purpose ? `: ${s.purpose}` : ""}`)
      .join("\n");
    const feedback = job.reviewFeedback.development ?? "";

    const systemInstruction = [
      "Eres un ingeniero de software senior en un equipo coordinado.",
      "Implementa código completo, limpio, tipado y listo para producción sin placeholders, pseudocódigo ni comentarios TODO.",
      "Respeta el contexto vecino y la arquitectura del resto de archivos del proyecto.",
      "Devuelve ÚNICAMENTE el contenido del archivo o fragmento editado, sin explicaciones ni cercas Markdown (```).",
    ].join(" ");

    const prompt =
      job.mode === "scratch"
        ? [
            `Objetivo del proyecto:\n${job.goal}`,
            feedback ? `\nObservaciones de revisión a aplicar:\n${feedback}` : "",
            `\nArchivos del proyecto:\n${projectTree}`,
            waveContext ? `\nContratos y convenciones compartidas:\n${waveContext}` : "",
            `\nTu archivo asignado: ${source.path}`,
            source.purpose ? `Responsabilidad: ${source.purpose}` : "",
            "\nEscribe el código completo y funcional para este archivo.",
          ].join("\n")
        : [
            `Objetivo del proyecto:\n${job.goal}`,
            feedback ? `\nObservaciones de revisión a aplicar:\n${feedback}` : "",
            `\nArchivos del proyecto:\n${projectTree}`,
            waveContext ? `\nContratos y convenciones compartidas:\n${waveContext}` : "",
            fileOutline
              ? `\nResumen estructural completo de ${source.path} (solo lectura para mantener coherencia entre fragmentos):\n${fileOutline}`
              : "",
            `\nArchivo: ${source.path}`,
            `Fragmento asignado: líneas ${partRecord.lineStart} a ${partRecord.lineEnd} (parte ${partRecord.number} de ${partRecord.total}).`,
            "Modifica solo el fragmento asignado; el contexto anterior y siguiente es de solo lectura.",
            `\nContexto anterior:\n${chunk.before || "(inicio del archivo)"}`,
            `\n<fragmento_asignado>\n${chunk.content}\n</fragmento_asignado>`,
            `\nContexto siguiente:\n${chunk.after || "(fin del archivo)"}`,
            "\nDevuelve únicamente el texto completo del fragmento editado.",
          ].join("\n");

    const partProgress = createThrottledProgressReporter(
      (ev) => host.emitProgress(job, ev),
      {
        stage: "development",
        floor: agent.floor,
        file: source.path,
        part: partRecord.number,
      }
    );
    partProgress.start(
      job.mode === "scratch" ? `Generando ${source.path}…` : `Optimizando ${source.path}…`
    );

    const output = unwrapCodeFence(
      await host.runLimited(() =>
        host.llm.generateText({
          systemInstruction,
          prompt,
          thinkingLevel: "low",
          signal: host.getJobSignal(job.id),
          onUsage: (usage) => host.recordTokenUsage(job, usage),
          onProgress: partProgress.onChunk,
        })
      )
    );

    if (!output.trim() && chunk.content.trim()) {
      partProgress.finish("", "El agente devolvió un fragmento vacío.");
      throw new Error("El agente devolvió un fragmento vacío.");
    }

    partProgress.finish(output);
    partRecord.status = "completed";
    partRecord.error = undefined;
    agent.tasksCompleted += 1;
    succeeded = true;
    host.recordActivity(job, {
      type: "agent_completed",
      actor: agentId,
      stage: "development",
      file: source.path,
      part: partRecord.number,
    });
    return output;
  } catch (error) {
    partRecord.status = "error";
    partRecord.error = error instanceof Error ? error.message : String(error);
    throw error;
  } finally {
    if (succeeded && !job.cancelled) {
      const originFloor = agent.floor;
      agent.state = "Handoff";
      agent.activity = "Entregando archivo";
      host.recordActivity(job, {
        type: "agent_handoff",
        actor: agentId,
        stage: "development",
        fromFloor: originFloor,
        toFloor: originFloor < 6 ? originFloor + 1 : 6,
        file: source.path,
        part: partRecord.number,
      });
      host.broadcastSnapshot();
      await new Promise((r) => setTimeout(r, host.handoffMs));
    }
    host.releaseAgent(agentId);
  }
}
