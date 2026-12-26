import type { ProjectBlueprint } from "../types";
import {
  extractFileOutlineSummary,
  inferPreferredFloor,
  normalizeProjectBlueprint,
} from "../lib/blueprint";
import { extractJsonArray, extractJsonObject } from "../lib/projectRules";
import { createThrottledProgressReporter } from "./documentPipeline";
import { isAbortError } from "./geminiClient";
import type { InternalJob, OrchestratorRuntimeHost } from "./jobTypes";

export async function createProjectBlueprint(
  host: OrchestratorRuntimeHost,
  job: InternalJob,
  feedback: string
): Promise<ProjectBlueprint> {
  const agentId = await host.acquireAgent(1, host.getJobSignal(job.id));
  const agent = host.getAgentOrThrow(agentId);
  agent.state = "Working";
  agent.jobId = job.id;
  agent.file = "Arquitectura";
  agent.part = 1;
  agent.activity = "Diseñando blueprint y dependencias";
  host.recordActivity(job, {
    type: "agent_started",
    actor: agentId,
    stage: "architecture",
    file: "Arquitectura del proyecto",
  });
  host.broadcastSnapshot();

  let succeeded = false;
  try {
    const typeGuidance =
      job.projectType === "game"
        ? "El usuario pide un juego 2D interactivo: prioriza un index.html autocontenido y jugable con Canvas, controles por teclado/táctil, puntuación y reinicio."
        : job.projectType === "script"
          ? "El usuario pide una utilidad o script CLI: incluye código claro, manejo de argumentos y README con ejemplos."
          : "El usuario pide software o aplicación web: diseña archivos limpios, modulares y listos para ejecutar.";

    const systemInstruction = [
      "Eres el arquitecto principal en Planta 1 de Vértice.",
      typeGuidance,
      "Devuelve un blueprint JSON con 'conventions' (naming, cssTokensOrRoutes) y 'files' (entre 1 y 10 archivos esenciales).",
      "Para cada archivo define: path relativo seguro (sin '..', sin .env), purpose en español, floor asignada (2 UI/CSS/HTML, 3 lógica/core, 4 API/servidor/datos, 5 config/docs, 6 tests) y dependsOn con rutas exactas de otros archivos del plan de los que depende.",
    ].join(" ");

    const prompt = [
      `Objetivo del usuario:\n${job.goal}`,
      feedback ? `\nObservaciones de revisión que debes incorporar:\n${feedback}` : "",
      "\nDefine el blueprint JSON con conventions y files.",
    ].join("\n");

    const p1Progress = createThrottledProgressReporter(
      (ev) => host.emitProgress(job, ev),
      { stage: "architecture", floor: 1, file: "Arquitectura del proyecto", part: 1 }
    );
    p1Progress.start("Diseñando blueprint, contratos y dependencias…");

    let rawBlueprint: unknown;
    try {
      rawBlueprint = await host.runLimited(() =>
        host.llm.generateJson<unknown>(
          systemInstruction,
          prompt,
          {
            type: "object",
            properties: {
              conventions: {
                type: "object",
                properties: {
                  naming: { type: "string" },
                  cssTokensOrRoutes: { type: "string" },
                },
              },
              files: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    path: { type: "string" },
                    purpose: { type: "string" },
                    floor: { type: "number" },
                    dependsOn: { type: "array", items: { type: "string" } },
                  },
                  required: ["path", "purpose", "floor", "dependsOn"],
                },
              },
            },
            required: ["files"],
          },
          undefined,
          (usage) => host.recordTokenUsage(job, usage),
          host.getJobSignal(job.id)
        )
      );
    } catch (err) {
      if (job.cancelled || isAbortError(err)) throw err;
      const rawText = await host.runLimited(() =>
        host.llm.generateText({
          systemInstruction: `${systemInstruction} Responde únicamente con JSON válido.`,
          prompt,
          thinkingLevel: "low",
          signal: host.getJobSignal(job.id),
          onUsage: (usage) => host.recordTokenUsage(job, usage),
          onProgress: p1Progress.onChunk,
        })
      );
      rawBlueprint = extractJsonObject(rawText) ?? extractJsonArray(rawText);
    }

    const blueprint = normalizeProjectBlueprint(
      rawBlueprint,
      job.projectType ?? "software",
      job.goal
    );

    if (blueprint.files.length === 0) {
      throw new Error("Ninguna ruta del blueprint generado fue válida.");
    }

    p1Progress.finish(
      JSON.stringify(blueprint),
      `Blueprint listo (${blueprint.files.length} archivos planificados).`
    );
    agent.tasksCompleted += 1;
    succeeded = true;
    host.recordActivity(job, {
      type: "agent_completed",
      actor: agentId,
      stage: "architecture",
      file: "Arquitectura del proyecto",
    });
    return blueprint;
  } finally {
    if (succeeded) {
      agent.state = "Handoff";
      agent.activity = "Entregando plano";
      host.recordActivity(job, {
        type: "agent_handoff",
        actor: agentId,
        stage: "architecture",
        fromFloor: 1,
        toFloor: 2,
        file: "Arquitectura del proyecto",
      });
      host.broadcastSnapshot();
      await new Promise((r) => setTimeout(r, host.handoffMs));
    }
    host.releaseAgent(agentId);
  }
}

export async function analyzeModifyPlan(
  host: OrchestratorRuntimeHost,
  job: InternalJob,
  originallyEditablePaths: Set<string>,
  feedback: string
): Promise<{ blueprint: ProjectBlueprint; preservedReasons: Map<string, string> }> {
  const agentId = await host.acquireAgent(1, host.getJobSignal(job.id));
  const agent = host.getAgentOrThrow(agentId);
  agent.state = "Working";
  agent.jobId = job.id;
  agent.file = "Plan de impacto";
  agent.part = 1;
  agent.activity = "Analizando impacto en archivos subidos";
  host.recordActivity(job, {
    type: "agent_started",
    actor: agentId,
    stage: "architecture",
    file: "Plan de impacto (P1)",
  });
  host.broadcastSnapshot();

  const p1Progress = createThrottledProgressReporter(
    (ev) => host.emitProgress(job, ev),
    { stage: "architecture", floor: 1, file: "Plan de impacto", part: 1 }
  );
  p1Progress.start("Analizando qué archivos modificar y conservar…");

  let succeeded = false;
  try {
    const editableSet = new Set(originallyEditablePaths);
    const uploadedByPath = new Map(job.sourceFiles.map((s) => [s.path, s]));
    const inventory = job.sourceFiles
      .map((s) => {
        const isEd = editableSet.has(s.path);
        const outline = s.isText ? extractFileOutlineSummary(s.content, s.path, 550) : "";
        const sizeBytes = s.isText
          ? Buffer.byteLength(s.content, "utf-8")
          : s.binaryBase64
            ? Buffer.from(s.binaryBase64, "base64").length
            : 0;
        return [
          `- ${s.path} (${isEd ? "texto editable" : s.isText ? "solo lectura" : "binario"}, ${sizeBytes} B)`,
          outline ? `  Contratos:\n${outline.split("\n").map((l) => `    ${l}`).join("\n")}` : "",
        ]
          .filter(Boolean)
          .join("\n");
      })
      .join("\n");

    const systemInstruction = [
      "Eres el arquitecto principal en Planta 1 de Vértice analizando un proyecto existente (modo modify).",
      "Evalúa el objetivo del usuario y los resúmenes de los archivos adjuntos.",
      "Identifica estrictamente qué archivos editables deben modificarse (filesToModify, con purpose, floor 2-6 y dependsOn exactos entre los archivos existentes) y cuáles deben conservarse sin cambios (filesToPreserve, con reason breve).",
      "NO inventes rutas nuevas ni modifiques archivos binarios o no editables.",
    ].join(" ");

    const prompt = [
      `Objetivo del usuario:\n${job.goal}`,
      feedback ? `\nObservaciones de revisión a incorporar:\n${feedback}` : "",
      `\nArchivos adjuntos y contratos:\n${inventory}`,
      "\nDevuelve JSON con conventions, filesToModify y filesToPreserve.",
    ].join("\n");

    let rawImpact: unknown = null;
    try {
      rawImpact = await host.runLimited(() =>
        host.llm.generateJson<unknown>(
          systemInstruction,
          prompt,
          {
            type: "object",
            properties: {
              conventions: {
                type: "object",
                properties: {
                  naming: { type: "string" },
                  cssTokensOrRoutes: { type: "string" },
                },
              },
              filesToModify: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    path: { type: "string" },
                    purpose: { type: "string" },
                    floor: { type: "number" },
                    dependsOn: { type: "array", items: { type: "string" } },
                  },
                  required: ["path", "purpose", "floor", "dependsOn"],
                },
              },
              filesToPreserve: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    path: { type: "string" },
                    reason: { type: "string" },
                  },
                  required: ["path", "reason"],
                },
              },
            },
            required: ["filesToModify", "filesToPreserve"],
          },
          undefined,
          (usage) => host.recordTokenUsage(job, usage),
          host.getJobSignal(job.id)
        )
      );
    } catch (err) {
      if (job.cancelled || isAbortError(err)) throw err;
      try {
        const rawText = await host.runLimited(() =>
          host.llm.generateText({
            systemInstruction: `${systemInstruction} Devuelve únicamente JSON válido.`,
            prompt,
            thinkingLevel: "low",
            signal: host.getJobSignal(job.id),
            onUsage: (usage) => host.recordTokenUsage(job, usage),
            onProgress: p1Progress.onChunk,
          })
        );
        rawImpact = extractJsonObject(rawText);
      } catch (fallbackErr) {
        if (job.cancelled || isAbortError(fallbackErr)) throw fallbackErr;
        rawImpact = null;
      }
    }

    const obj = rawImpact && typeof rawImpact === "object"
      ? (rawImpact as Record<string, unknown>)
      : {};
    const rawModify = Array.isArray(obj.filesToModify) ? obj.filesToModify : [];
    const rawPreserve = Array.isArray(obj.filesToPreserve) ? obj.filesToPreserve : [];

    const preservedReasons = new Map<string, string>();
    for (const entry of rawPreserve) {
      if (!entry || typeof entry !== "object") continue;
      const p = typeof (entry as { path?: unknown }).path === "string"
        ? (entry as { path: string }).path.trim()
        : "";
      const r = typeof (entry as { reason?: unknown }).reason === "string"
        ? (entry as { reason: string }).reason.trim().slice(0, 240)
        : "Conservado sin cambios según el plan de impacto.";
      if (uploadedByPath.has(p)) {
        preservedReasons.set(p, r || "Conservado sin cambios según el plan de impacto.");
      }
    }

    const validModifyEntries = rawModify
      .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === "object"))
      .map((entry) => {
        const p = typeof entry.path === "string" ? entry.path.trim() : "";
        const purpose = typeof entry.purpose === "string" && entry.purpose.trim()
          ? entry.purpose.trim().slice(0, 320)
          : "Actualizar según el objetivo del usuario.";
        const floorRaw = Number(entry.floor);
        const floor = Number.isInteger(floorRaw) && floorRaw >= 1 && floorRaw <= 6
          ? floorRaw
          : inferPreferredFloor(p);
        const dependsOn = Array.isArray(entry.dependsOn)
          ? entry.dependsOn.filter(
              (d): d is string =>
                typeof d === "string" && d.trim() !== p && uploadedByPath.has(d.trim())
            )
          : [];
        return { path: p, purpose, floor, dependsOn };
      })
      .filter((entry) => editableSet.has(entry.path));

    // Safe fallback: if the model omitted valid editable files, include all originally editable ones
    const finalModifyEntries =
      validModifyEntries.length > 0
        ? validModifyEntries
        : Array.from(editableSet).map((p) => ({
            path: p,
            purpose: "Actualizar según el objetivo del usuario.",
            floor: inferPreferredFloor(p),
            dependsOn: [] as string[],
          }));

    const modifySet = new Set(finalModifyEntries.map((e) => e.path));
    for (const source of job.sourceFiles) {
      if (!modifySet.has(source.path) && !preservedReasons.has(source.path)) {
        preservedReasons.set(
          source.path,
          editableSet.has(source.path)
            ? "No requiere modificaciones para este objetivo."
            : source.isText
              ? "Archivo de solo lectura conservado sin cambios."
              : "Archivo binario conservado sin cambios."
        );
      }
    }

    const rawConv = obj.conventions && typeof obj.conventions === "object"
      ? (obj.conventions as Record<string, unknown>)
      : {};
    const blueprint: ProjectBlueprint = {
      files: finalModifyEntries,
      conventions: {
        naming:
          typeof rawConv.naming === "string" && rawConv.naming.trim()
            ? rawConv.naming.trim().slice(0, 260)
            : undefined,
        cssTokensOrRoutes:
          typeof rawConv.cssTokensOrRoutes === "string" && rawConv.cssTokensOrRoutes.trim()
            ? rawConv.cssTokensOrRoutes.trim().slice(0, 360)
            : undefined,
        glossary: [],
      },
    };

    p1Progress.finish(
      JSON.stringify(blueprint),
      `Plan listo: ${blueprint.files.length} a modificar, ${preservedReasons.size} conservado(s).`
    );
    agent.tasksCompleted += 1;
    succeeded = true;
    host.recordActivity(job, {
      type: "agent_completed",
      actor: agentId,
      stage: "architecture",
      file: "Plan de impacto (P1)",
    });
    return { blueprint, preservedReasons };
  } finally {
    if (succeeded && !job.cancelled) {
      agent.state = "Handoff";
      agent.activity = "Entregando plan de impacto";
      host.recordActivity(job, {
        type: "agent_handoff",
        actor: agentId,
        stage: "architecture",
        fromFloor: 1,
        toFloor: 2,
        file: "Plan de impacto (P1)",
      });
      host.broadcastSnapshot();
      await new Promise((r) => setTimeout(r, host.handoffMs));
    }
    host.releaseAgent(agentId);
  }
}
