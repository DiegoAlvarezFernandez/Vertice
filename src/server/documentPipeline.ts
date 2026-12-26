import type {
  ActivityEvent,
  AuditFinding,
  DocumentBlueprint,
  GenerationProgressEvent,
  PrimaryDeliverable,
  ProjectBlueprint,
  QualityReport,
  TokenUsage,
} from "../types";
import {
  normalizeProjectBlueprint,
  orderIntoTopologicalWaves,
} from "../lib/blueprint";
import {
  assembleDocumentHtml,
  assembleDocumentMarkdown,
  buildDefaultEditorialCss,
  runEditorialAudit,
  sanitizeInlineSvg,
} from "../lib/documentAssembly";
import { extractJsonObject, runStaticAudit, unwrapCodeFence } from "../lib/projectRules";
import type { TextCallOptions } from "./geminiClient";
import type { StrictFloorAgentPool } from "./agentPool";

export interface DocumentLlmClient {
  generateText: (options: TextCallOptions) => Promise<string>;
  generateJson: <T>(
    systemInstruction: string,
    prompt: string,
    schema: Record<string, unknown>,
    timeoutMs?: number,
    onUsage?: (usage: TokenUsage) => void,
    signal?: AbortSignal
  ) => Promise<T>;
}

export interface DocumentPipelineHost {
  pool: StrictFloorAgentPool;
  llm: DocumentLlmClient;
  runLimited: <T>(task: () => Promise<T>) => Promise<T>;
  handoffMs?: number;
  signal?: AbortSignal;
  isCancelled: () => boolean;
  waitIfPaused?: () => Promise<void>;
  onActivity: (event: Omit<ActivityEvent, "id" | "ts">) => void;
  onUsage: (usage: TokenUsage) => void;
  onBroadcast: () => void;
  onProgress?: (event: Omit<GenerationProgressEvent, "jobId" | "ts">) => void;
}

export interface GeneratedDocFile {
  path: string;
  mediaType: string;
  purpose: string;
  content: string;
}

export interface DocumentBuildOutput {
  files: GeneratedDocFile[];
  sectionsById: Record<string, string>;
  primaryDeliverable: PrimaryDeliverable;
  brokenSectionEdges: { from: string; to: string }[];
}

export interface DocumentAuditOutput {
  report: QualityReport;
  markdown: string;
  html: string;
  repaired: boolean;
}

const ANTI_HALLUCINATION_RULE =
  "Regla estricta de rigor: NUNCA inventes cifras, fechas, nombres reales, métricas, presupuestos, citas ni estudios. Si un dato concreto no está en el objetivo del usuario ni en las secciones previas, escribe literalmente [dato pendiente de confirmar].";

export function summarizeProgressSnippet(text: string, maxChars = 160): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (!collapsed) return "";
  if (collapsed.length <= maxChars) return collapsed;
  return `…${collapsed.slice(-(maxChars - 1)).trimStart()}`;
}

export interface ThrottledProgressMeta {
  stage: "architecture" | "development" | "quality";
  floor: number;
  file: string;
  part?: number;
}

export function createThrottledProgressReporter(
  onProgress: DocumentPipelineHost["onProgress"] | undefined,
  meta: ThrottledProgressMeta,
  throttleMs = 250
): {
  start: (snippet: string) => void;
  onChunk: ((charsReceived: number, delta: string, accumulated: string) => void) | undefined;
  finish: (finalText: string, snippetOverride?: string) => void;
} {
  let lastProgressAt = 0;
  let receivedStream = false;
  return {
    start: (snippet: string) => {
      onProgress?.({ ...meta, charsReceived: 0, snippet, done: false });
    },
    onChunk: onProgress
      ? (charsReceived: number, _delta: string, accumulated: string) => {
          receivedStream = true;
          const now = Date.now();
          if (now - lastProgressAt < throttleMs) return;
          lastProgressAt = now;
          onProgress({
            ...meta,
            charsReceived,
            snippet: summarizeProgressSnippet(accumulated),
            done: false,
          });
        }
      : undefined,
    finish: (finalText: string, snippetOverride?: string) => {
      onProgress?.({
        ...meta,
        charsReceived: finalText.length,
        snippet: snippetOverride ?? summarizeProgressSnippet(finalText),
        done: true,
      });
    },
  };
}

async function sleep(ms: number): Promise<void> {
  if (ms <= 0) return;
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function emitHandoff(
  host: DocumentPipelineHost,
  agentId: string,
  stage: "architecture" | "development" | "quality",
  fromFloor: number,
  toFloor: number,
  file: string
): Promise<void> {
  const agent = host.pool.get(agentId);
  if (agent) {
    agent.state = "Handoff";
    agent.activity = `Entregando a P${toFloor}`;
  }
  host.onActivity({
    type: "agent_handoff",
    actor: agentId,
    stage,
    fromFloor,
    toFloor,
    file,
  });
  host.onBroadcast();
  await sleep(host.handoffMs ?? 380);
}

/**
 * Floor 1 (strictly P1 specialists): plans the full editorial ProjectBlueprint
 * for a document request (audience, tone, target format, glossary, ordered sections).
 */
export async function runDocumentFloor1Plan(
  host: DocumentPipelineHost,
  jobId: string,
  goal: string,
  feedback: string
): Promise<ProjectBlueprint> {
  const agentId = await host.pool.acquire(1, host.signal);
  const agent = host.pool.get(agentId)!;
  agent.state = "Working";
  agent.jobId = jobId;
  agent.file = "Blueprint editorial";
  agent.part = 1;
  agent.activity = "Planificando índice y glosario";
  host.onActivity({
    type: "agent_started",
    actor: agentId,
    stage: "architecture",
    file: "Blueprint editorial (P1)",
  });
  host.onBroadcast();

  let succeeded = false;
  try {
    const systemInstruction = [
      "Eres el director editorial y arquitecto de documentos senior en la Planta 1 de Vértice.",
      "Diseña un blueprint editorial completo y accionable que responda exactamente al documento que pide el usuario.",
      "Define audiencia, tono, formato objetivo (pdf, docx, html o md), extensión aproximada, objetivo del resumen ejecutivo, glosario de términos clave y entre 4 y 7 secciones ordenadas con dependencias (dependsOn) usando IDs en kebab-case.",
      "Marca requiresTable=true y requiresVisual=true solo en las secciones que realmente se beneficien de una tabla comparativa, KPIs o diagrama SVG.",
      "Responde en español claro y profesional.",
    ].join(" ");

    const prompt = [
      `Encargo del usuario:\n${goal}`,
      feedback ? `\nObservaciones a incorporar:\n${feedback}` : "",
      "\nGenera el blueprint editorial JSON.",
    ].join("\n");

    const schema: Record<string, unknown> = {
      type: "object",
      properties: {
        title: { type: "string" },
        subtitle: { type: "string" },
        audience: { type: "string" },
        tone: { type: "string" },
        targetFormat: { type: "string", enum: ["pdf", "docx", "html", "md"] },
        targetWordCount: { type: "number" },
        executiveSummaryGoal: { type: "string" },
        coverNote: { type: "string" },
        glossary: {
          type: "array",
          items: {
            type: "object",
            properties: {
              term: { type: "string" },
              definition: { type: "string" },
            },
            required: ["term", "definition"],
          },
        },
        sections: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string" },
              title: { type: "string" },
              objective: { type: "string" },
              estimatedWords: { type: "number" },
              dependsOn: { type: "array", items: { type: "string" } },
              requiresTable: { type: "boolean" },
              requiresVisual: { type: "boolean" },
            },
            required: ["id", "title", "objective", "estimatedWords", "dependsOn"],
          },
        },
      },
      required: [
        "title",
        "audience",
        "tone",
        "targetFormat",
        "targetWordCount",
        "executiveSummaryGoal",
        "sections",
      ],
    };

    const p1Progress = createThrottledProgressReporter(host.onProgress, {
      stage: "architecture",
      floor: 1,
      file: "Blueprint editorial",
      part: 1,
    });
    p1Progress.start("Diseñando índice editorial, audiencia y glosario…");

    let raw: unknown;
    try {
      raw = await host.runLimited(() =>
        host.llm.generateJson<unknown>(
          systemInstruction,
          prompt,
          schema,
          undefined,
          host.onUsage,
          host.signal
        )
      );
    } catch (err) {
      if (host.signal?.aborted || host.isCancelled()) throw err;
      const text = await host.runLimited(() =>
        host.llm.generateText({
          systemInstruction: `${systemInstruction} Devuelve únicamente un objeto JSON válido.`,
          prompt,
          thinkingLevel: "low",
          signal: host.signal,
          onUsage: host.onUsage,
          onProgress: p1Progress.onChunk,
        })
      );
      raw = extractJsonObject(text) ?? {};
    }

    const blueprint = normalizeProjectBlueprint(raw, "document", goal);
    p1Progress.finish(
      JSON.stringify(blueprint.document ?? blueprint),
      `Blueprint listo (${blueprint.document?.sections.length ?? blueprint.files.length} secciones).`
    );
    agent.tasksCompleted += 1;
    succeeded = true;
    host.onActivity({
      type: "agent_completed",
      actor: agentId,
      stage: "architecture",
      file: "Blueprint editorial (P1)",
    });
    return blueprint;
  } finally {
    if (succeeded && !host.isCancelled()) {
      await emitHandoff(host, agentId, "architecture", 1, 2, "Blueprint editorial (P1)");
    }
    host.pool.release(agentId);
    host.onBroadcast();
  }
}

/**
 * Runs the real editorial assembly pipeline across Floors 2 → 3 → 4 → 5.
 * Every floor acquires ONLY its own specialists via StrictFloorAgentPool.
 */
export async function runDocumentBuildFloors(
  host: DocumentPipelineHost,
  jobId: string,
  goal: string,
  blueprint: DocumentBlueprint,
  feedback: string
): Promise<DocumentBuildOutput> {
  // ── Floor 2: Editorial design & A4 CSS system ──────────────────────────────
  if (host.waitIfPaused) await host.waitIfPaused();
  let editorialCss = buildDefaultEditorialCss();
  const p2AgentId = await host.pool.acquire(2, host.signal);
  const p2Agent = host.pool.get(p2AgentId)!;
  p2Agent.state = "Working";
  p2Agent.jobId = jobId;
  p2Agent.file = "styles.css";
  p2Agent.part = 1;
  p2Agent.activity = "Diseñando sistema visual A4";
  host.onActivity({
    type: "agent_started",
    actor: p2AgentId,
    stage: "development",
    file: "styles.css",
  });
  host.onBroadcast();

  try {
    const cssPrompt = [
      `Documento: "${blueprint.title}"`,
      `Audiencia: ${blueprint.audience}`,
      `Tono: ${blueprint.tone}`,
      `Objetivo del usuario: ${goal}`,
      "Genera únicamente overrides CSS breves (variables :root --doc-accent, --doc-accent-soft, --doc-ink, --doc-border, tipografía y estilo de .doc-cover o .doc-callout) coherentes con un documento profesional A4 imprimible.",
      "Mantén excelente contraste y legibilidad. No uses @import externos ni bloques <style>. Devuelve solo CSS limpio.",
    ].join("\n");

    const p2Progress = createThrottledProgressReporter(host.onProgress, {
      stage: "development",
      floor: 2,
      file: "styles.css",
      part: 1,
    });
    p2Progress.start("Diseñando paleta, tipografía y reglas de impresión A4…");

    try {
      const customOverrides = unwrapCodeFence(
        await host.runLimited(() =>
          host.llm.generateText({
            systemInstruction:
              "Eres el diseñador editorial senior en Planta 2 de Vértice. Devuelve únicamente reglas CSS válidas para complementar el tema base A4.",
            prompt: cssPrompt,
            thinkingLevel: "minimal",
            maxRetries: 1,
            signal: host.signal,
            onUsage: host.onUsage,
            onProgress: p2Progress.onChunk,
          })
        )
      ).trim();

      if (customOverrides && !/<\/?style/i.test(customOverrides) && customOverrides.includes("{")) {
        editorialCss = `${buildDefaultEditorialCss()}\n\n/* Acentos editoriales P2 */\n${customOverrides}`;
      }
      p2Progress.finish(editorialCss, "Estilos editoriales A4 preparados.");
    } catch (err) {
      if (host.signal?.aborted || host.isCancelled()) throw err;
      editorialCss = buildDefaultEditorialCss();
      p2Progress.finish(editorialCss, "Se aplicaron los estilos base A4.");
    }

    p2Agent.tasksCompleted += 1;
    host.onActivity({
      type: "agent_completed",
      actor: p2AgentId,
      stage: "development",
      file: "styles.css",
    });
    if (!host.isCancelled()) {
      await emitHandoff(host, p2AgentId, "development", 2, 3, "styles.css");
    }
  } finally {
    host.pool.release(p2AgentId);
    host.onBroadcast();
  }

  if (host.isCancelled()) {
    return {
      files: [],
      sectionsById: {},
      primaryDeliverable: {
        path: "documento.html",
        htmlPath: "documento.html",
        mdPath: "documento.md",
        format: blueprint.targetFormat,
        title: blueprint.title,
      },
      brokenSectionEdges: [],
    };
  }

  // ── Floor 3: Section drafting in topological waves ─────────────────────────
  const outline = blueprint.sections
    .map((s, idx) => `${idx + 1}. ${s.title} (${s.id}): ${s.objective}`)
    .join("\n");
  const glossaryText =
    blueprint.glossary.length > 0
      ? blueprint.glossary.map((g) => `- ${g.term}: ${g.definition}`).join("\n")
      : "Sin glosario específico.";

  const { waves, brokenEdges } = orderIntoTopologicalWaves(
    blueprint.sections.map((s) => ({ ...s, id: s.id, dependsOn: s.dependsOn })),
    { onCycle: "break" }
  );

  const sectionsById: Record<string, string> = {};
  let lastDraftAgentId = "";

  for (let waveIndex = 0; waveIndex < waves.length; waveIndex++) {
    if (host.waitIfPaused) await host.waitIfPaused();
    if (host.isCancelled()) break;
    const wave = waves[waveIndex];
    const priorDigest = Object.entries(sectionsById)
      .map(([secId, text]) => {
        const meta = blueprint.sections.find((s) => s.id === secId);
        return `### ${meta?.title ?? secId}\n${text.slice(0, 500)}`;
      })
      .join("\n\n")
      .slice(0, 2600);

    await Promise.all(
      wave.map(async (section) => {
        const agentId = await host.pool.acquire(3, host.signal);
        lastDraftAgentId = agentId;
        const agent = host.pool.get(agentId)!;
        agent.state = "Working";
        agent.jobId = jobId;
        agent.file = `Sección: ${section.title}`;
        agent.part = waveIndex + 1;
        agent.activity = `Redactando (${waveIndex + 1}/${waves.length})`;
        host.onActivity({
          type: "agent_started",
          actor: agentId,
          stage: "development",
          file: section.title,
          part: waveIndex + 1,
        });
        host.onBroadcast();

        try {
          const systemInstruction = [
            "Eres un redactor ejecutivo senior en la Planta 3 de Vértice.",
            "Redacta contenido sustancial, bien estructurado en Markdown (sin repetir el título principal ## de la sección; usa ### para subsecciones, listas y callouts '> ' cuando sumen claridad).",
            `Tono: ${blueprint.tone}. Audiencia: ${blueprint.audience}.`,
            ANTI_HALLUCINATION_RULE,
            "No uses placeholders como Lorem ipsum, XXX, TODO, TBD ni [insertar ...].",
          ].join(" ");

          const prompt = [
            `Documento: "${blueprint.title}"`,
            `Encargo original:\n${goal}`,
            feedback ? `\nObservaciones de revisión a aplicar:\n${feedback}` : "",
            `\nÍndice maestro del documento:\n${outline}`,
            `\nGlosario compartido:\n${glossaryText}`,
            priorDigest ? `\nResumen de secciones previas (mantén coherencia terminológica y narrativa):\n${priorDigest}` : "",
            `\nSección asignada: "${section.title}"`,
            `Objetivo específico: ${section.objective}`,
            `Extensión orientativa: ~${section.estimatedWords} palabras.`,
            "Devuelve únicamente el cuerpo Markdown de esta sección.",
          ].join("\n");

          const p3Progress = createThrottledProgressReporter(host.onProgress, {
            stage: "development",
            floor: 3,
            file: section.title,
            part: waveIndex + 1,
          });
          p3Progress.start("Iniciando redacción de la sección…");

          const drafted = unwrapCodeFence(
            await host.runLimited(() =>
              host.llm.generateText({
                systemInstruction,
                prompt,
                thinkingLevel: "low",
                signal: host.signal,
                onUsage: host.onUsage,
                onProgress: p3Progress.onChunk,
              })
            )
          ).trim();

          sectionsById[section.id] =
            drafted || `*[dato pendiente de confirmar] — Contenido pendiente para "${section.title}".*`;

          p3Progress.finish(sectionsById[section.id]);

          agent.tasksCompleted += 1;
          host.onActivity({
            type: "agent_completed",
            actor: agentId,
            stage: "development",
            file: section.title,
            part: waveIndex + 1,
          });
        } finally {
          host.pool.release(agentId);
          host.onBroadcast();
        }
      })
    );
  }

  if (lastDraftAgentId && !host.isCancelled()) {
    const handoffAgent = host.pool.get(lastDraftAgentId);
    if (handoffAgent && handoffAgent.jobId === null && handoffAgent.state === "Idle") {
      await emitHandoff(host, lastDraftAgentId, "development", 3, 4, "Borrador de secciones");
      const afterHandoff = host.pool.get(lastDraftAgentId);
      if (afterHandoff && afterHandoff.jobId === null && afterHandoff.state === "Handoff") {
        afterHandoff.state = "Idle";
        afterHandoff.activity = "Disponible";
        host.onBroadcast();
      }
    } else {
      host.onActivity({
        type: "agent_handoff",
        actor: lastDraftAgentId,
        stage: "development",
        fromFloor: 3,
        toFloor: 4,
        file: "Borrador de secciones",
      });
      host.onBroadcast();
    }
  }

  if (host.isCancelled()) {
    return {
      files: [],
      sectionsById,
      primaryDeliverable: {
        path: "documento.html",
        htmlPath: "documento.html",
        mdPath: "documento.md",
        format: blueprint.targetFormat,
        title: blueprint.title,
      },
      brokenSectionEdges: brokenEdges,
    };
  }

  // ── Floor 4: Tables, KPIs, checklists & sanitized inline SVG visual ────────
  if (host.waitIfPaused) await host.waitIfPaused();
  if (host.isCancelled()) {
    return {
      files: [],
      sectionsById,
      primaryDeliverable: {
        path: "documento.html",
        htmlPath: "documento.html",
        mdPath: "documento.md",
        format: blueprint.targetFormat,
        title: blueprint.title,
      },
      brokenSectionEdges: brokenEdges,
    };
  }
  let visualsMarkdown: string;
  const needsSupport = blueprint.sections.some((s) => s.requiresTable || s.requiresVisual);
  const p4AgentId = await host.pool.acquire(4, host.signal);
  const p4Agent = host.pool.get(p4AgentId)!;
  p4Agent.state = "Working";
  p4Agent.jobId = jobId;
  p4Agent.file = "Tablas y visuales";
  p4Agent.part = 1;
  p4Agent.activity = needsSupport ? "Estructurando tablas y SVG" : "Verificando datos y checklist";
  host.onActivity({
    type: "agent_started",
    actor: p4AgentId,
    stage: "development",
    file: "Tablas y visuales (P4)",
  });
  host.onBroadcast();

  try {
    const draftedDigest = blueprint.sections
      .map((s) => `### ${s.title}\n${(sectionsById[s.id] ?? "").slice(0, 480)}`)
      .join("\n\n")
      .slice(0, 3200);

    const visualRequest = blueprint.sections.some((s) => s.requiresVisual)
      ? "Incluye 1 diagrama vectorial inline <svg viewBox=\"0 0 720 220\" xmlns=\"http://www.w3.org/2000/svg\"> limpio, profesional y legible (solo <rect>, <line>, <path>, <circle>, <text>; cero <script>, cero foreignObject, cero event handlers) que ilustre el flujo o arquitectura conceptual descrita."
      : "";

    const p4Progress = createThrottledProgressReporter(host.onProgress, {
      stage: "development",
      floor: 4,
      file: "Tablas y visuales",
      part: 1,
    });
    p4Progress.start(
      needsSupport ? "Generando tablas comparativas, checklist y SVG…" : "Generando tabla resumen y checklist…"
    );

    try {
      const rawVisuals = unwrapCodeFence(
        await host.runLimited(() =>
          host.llm.generateText({
            systemInstruction: [
              "Eres el analista de datos y visualización editorial en la Planta 4 de Vértice.",
              "Genera un bloque de apoyo en Markdown con: (1) una tabla resumen o comparativa estrictamente derivada del texto, (2) una lista de verificación accionable (- [ ] ...) y, si se solicita, (3) un diagrama SVG inline limpio.",
              ANTI_HALLUCINATION_RULE,
              "NO incluyas encabezados # ni ## (usa ###). No uses placeholders como Lorem ipsum, XXX, TODO o TBD.",
            ].join(" "),
            prompt: [
              `Documento: "${blueprint.title}"`,
              `Encargo del usuario: ${goal}`,
              visualRequest,
              `\nResumen de secciones redactadas:\n${draftedDigest}`,
              "\nDevuelve únicamente el contenido Markdown (y el <svg>...</svg> limpio si aplica).",
            ].join("\n"),
            thinkingLevel: "low",
            maxRetries: 1,
            signal: host.signal,
            onUsage: host.onUsage,
            onProgress: p4Progress.onChunk,
          })
        )
      ).trim();

      // Sanitize any inline <svg> block before handing off to P5 and surface warnings visibly
      let svgSanitizedCount = 0;
      let svgDiscardedCount = 0;
      const sanitizedSvgText = rawVisuals.replace(/<svg[\s\S]*?<\/svg>/gi, (match) => {
        const cleaned = sanitizeInlineSvg(match);
        if (!cleaned.trim()) {
          svgDiscardedCount += 1;
          return "";
        }
        if (cleaned !== match) {
          svgSanitizedCount += 1;
        }
        return cleaned;
      });

      if (svgDiscardedCount > 0 || svgSanitizedCount > 0) {
        const details: string[] = [];
        if (svgDiscardedCount > 0) {
          details.push(`${svgDiscardedCount} bloque(s) SVG inválido(s) descartado(s)`);
        }
        if (svgSanitizedCount > 0) {
          details.push(`${svgSanitizedCount} bloque(s) SVG limpiado(s) de elementos o eventos inseguros`);
        }
        host.onActivity({
          type: "floor_signal",
          actor: p4AgentId,
          stage: "development",
          fromFloor: 4,
          signal: "yellow",
          file: "Tablas y visuales (P4)",
          message: `Aviso de sanitización SVG en Planta 4: ${details.join(" y ")}.`,
        });
      }

      visualsMarkdown = sanitizedSvgText.replace(/^#{1,2}\s+/gm, "### ");
      p4Progress.finish(visualsMarkdown);
    } catch (err) {
      if (host.signal?.aborted || host.isCancelled()) throw err;
      visualsMarkdown = "";
      const reason = err instanceof Error ? err.message : String(err);
      host.onActivity({
        type: "floor_signal",
        actor: p4AgentId,
        stage: "development",
        fromFloor: 4,
        signal: "yellow",
        file: "Tablas y visuales (P4)",
        message: `No se pudieron generar tablas/visuales en Planta 4 (${reason}). El documento continúa sin este bloque complementario.`,
      });
      p4Progress.finish("", "Sin bloque visual adicional por incidencia en Planta 4.");
    }

    p4Agent.tasksCompleted += 1;
    host.onActivity({
      type: "agent_completed",
      actor: p4AgentId,
      stage: "development",
      file: "Tablas y visuales (P4)",
    });
    if (!host.isCancelled()) {
      await emitHandoff(host, p4AgentId, "development", 4, 5, "Tablas y visuales (P4)");
    }
  } finally {
    host.pool.release(p4AgentId);
    host.onBroadcast();
  }

  // ── Floor 5: Deterministic editorial assembly ──────────────────────────────
  if (host.waitIfPaused) await host.waitIfPaused();
  const p5AgentId = await host.pool.acquire(5, host.signal);
  const p5Agent = host.pool.get(p5AgentId)!;
  p5Agent.state = "Working";
  p5Agent.jobId = jobId;
  p5Agent.file = "documento.html";
  p5Agent.part = 1;
  p5Agent.activity = "Ensamblando Markdown y HTML A4";
  host.onActivity({
    type: "agent_started",
    actor: p5AgentId,
    stage: "development",
    file: "documento.md + documento.html",
  });
  host.onBroadcast();

  let documentMd: string;
  let documentHtml: string;
  try {
    documentMd = assembleDocumentMarkdown(blueprint, sectionsById, visualsMarkdown);
    documentHtml = assembleDocumentHtml(blueprint, documentMd, editorialCss);

    p5Agent.tasksCompleted += 1;
    host.onActivity({
      type: "file_completed",
      stage: "development",
      file: "documento.md",
    });
    host.onActivity({
      type: "file_completed",
      stage: "development",
      file: "documento.html",
    });
    host.onActivity({
      type: "agent_completed",
      actor: p5AgentId,
      stage: "development",
      file: "documento.md + documento.html",
    });
    if (!host.isCancelled()) {
      await emitHandoff(host, p5AgentId, "development", 5, 6, "documento.html");
    }
  } finally {
    host.pool.release(p5AgentId);
    host.onBroadcast();
  }

  return {
    files: [
      {
        path: "styles.css",
        mediaType: "text/css",
        purpose: "Sistema visual editorial A4 y reglas de impresión",
        content: editorialCss,
      },
      {
        path: "documento.md",
        mediaType: "text/markdown",
        purpose: "Documento fuente completo y editable en Markdown",
        content: documentMd,
      },
      {
        path: "documento.html",
        mediaType: "text/html",
        purpose: "Documento autocontenido para vista previa e impresión A4 / PDF",
        content: documentHtml,
      },
    ],
    sectionsById,
    primaryDeliverable: {
      path: "documento.html",
      htmlPath: "documento.html",
      mdPath: "documento.md",
      format: blueprint.targetFormat,
      title: blueprint.title,
    },
    brokenSectionEdges: brokenEdges,
  };
}

/**
 * Floor 6 (strictly P6 specialists): runs deterministic editorial audit + static audit,
 * applies at most 1 auto-repair pass on documento.md if critical errors exist, and returns
 * a concise AI editorial critique.
 */
export async function runDocumentFloor6Audit(
  host: DocumentPipelineHost,
  jobId: string,
  goal: string,
  blueprint: DocumentBlueprint,
  initialMarkdown: string,
  initialHtml: string,
  customCss?: string
): Promise<DocumentAuditOutput> {
  if (host.waitIfPaused) await host.waitIfPaused();
  const agentId = await host.pool.acquire(6, host.signal);
  const agent = host.pool.get(agentId)!;
  agent.state = "Working";
  agent.jobId = jobId;
  agent.file = "Auditoría editorial";
  agent.part = 1;
  agent.activity = "Auditando estructura y rigor";
  host.onActivity({
    type: "agent_started",
    actor: agentId,
    stage: "quality",
    file: "Auditoría editorial (P6)",
  });
  host.onBroadcast();

  try {
    let currentMd = initialMarkdown;
    let currentHtml = initialHtml;
    let repaired = false;

    const collectFindings = (
      md: string,
      html: string
    ): { findings: AuditFinding[]; checkedFiles: number } => {
      const staticFiles = [
        { path: "documento.md", content: md, isText: true },
        { path: "documento.html", content: html, isText: true },
        ...(typeof customCss === "string" && customCss.trim().length > 0
          ? [{ path: "styles.css", content: customCss, isText: true }]
          : []),
      ];
      return {
        checkedFiles: staticFiles.length,
        findings: [
          ...runEditorialAudit({ blueprint, markdown: md, html, goal }),
          ...runStaticAudit(staticFiles),
        ],
      };
    };

    const initialAudit = collectFindings(currentMd, currentHtml);
    let findings = initialAudit.findings;
    let checkedFiles = initialAudit.checkedFiles;
    const initialErrors = findings.filter((f) => f.severity === "error");

    // 1-pass automatic repair strictly when critical editorial/structural errors exist
    if (initialErrors.length > 0 && !host.isCancelled()) {
      try {
        agent.activity = "Aplicando auto-reparación editorial";
        host.onBroadcast();
        const errorList = initialErrors
          .map((e) => `- [${e.file}${e.line ? `:${e.line}` : ""}] ${e.message}`)
          .join("\n");
        const repairProgress = createThrottledProgressReporter(host.onProgress, {
          stage: "quality",
          floor: 6,
          file: "Auto-reparación editorial",
          part: 1,
        });
        repairProgress.start("Corrigiendo incidencias críticas detectadas en documento.md…");
        const candidateMd = unwrapCodeFence(
          await host.runLimited(() =>
            host.llm.generateText({
              systemInstruction: [
                "Eres el editor jefe en la Planta 6 de Vértice.",
                "Corrige exclusivamente los errores detectados en documento.md (encabezados faltantes, duplicados, placeholders prohibidos o secciones omitidas) manteniendo intacto el contenido válido.",
                ANTI_HALLUCINATION_RULE,
                "Devuelve únicamente el documento.md completo y corregido.",
              ].join(" "),
              prompt: `Título: ${blueprint.title}\n\nErrores detectados:\n${errorList}\n\nSecciones obligatorias:\n${blueprint.sections.map((s) => `- ## ${s.title}`).join("\n")}\n\ndocumento.md actual:\n${currentMd}`,
              thinkingLevel: "low",
              maxRetries: 1,
              signal: host.signal,
              onUsage: host.onUsage,
              onProgress: repairProgress.onChunk,
            })
          )
        ).trim();
        repairProgress.finish(candidateMd);

        if (candidateMd) {
          const candidateHtml = assembleDocumentHtml(blueprint, candidateMd, customCss);
          const candidateAudit = collectFindings(candidateMd, candidateHtml);
          const candidateFindings = candidateAudit.findings;
          const candidateErrorCount = candidateFindings.filter((f) => f.severity === "error").length;
          if (candidateErrorCount < initialErrors.length) {
            currentMd = `${candidateMd}\n`;
            currentHtml = candidateHtml;
            findings = candidateFindings;
            checkedFiles = candidateAudit.checkedFiles;
            repaired = true;
            host.onActivity({
              type: "file_repaired",
              stage: "quality",
              file: "documento.md",
              message: `Auto-reparación editorial aplicada en P6 (${initialErrors.length} → ${candidateErrorCount} errores).`,
            });
          }
        }
      } catch {
        // Keep original output if auto-repair request fails
      }
    }

    const errorCount = findings.filter((f) => f.severity === "error").length;
    const warnCount = findings.filter((f) => f.severity === "warning").length;
    const pendingFactCount = findings.filter((f) => f.rule === "pending_fact").length;

    const p6Progress = createThrottledProgressReporter(host.onProgress, {
      stage: "quality",
      floor: 6,
      file: "Auditoría editorial",
      part: 1,
    });
    p6Progress.start("Redactando valoración editorial final…");

    let aiCritique = "Auditoría editorial completada.";
    try {
      aiCritique = await host.runLimited(() =>
        host.llm.generateText({
          systemInstruction:
            "Eres el director de calidad editorial en la Planta 6 de Vértice. Evalúa en español en máximo 5 líneas directas (sin títulos Markdown) la claridad, cobertura del encargo, rigor de datos y preparación de entrega del documento.",
          prompt: `Encargo: ${goal}\nErrores críticos: ${errorCount}\nAdvertencias: ${warnCount}\nMarcas [dato pendiente de confirmar]: ${pendingFactCount}\n\nExtracto:\n${currentMd.slice(0, 2600)}`,
          thinkingLevel: "minimal",
          signal: host.signal,
          onUsage: host.onUsage,
          onProgress: p6Progress.onChunk,
        })
      );
      p6Progress.finish(aiCritique);
    } catch {
      aiCritique =
        "Se ejecutó la auditoría editorial automática. La valoración narrativa no estuvo disponible en este intento.";
      p6Progress.finish(aiCritique);
    }

    const status: QualityReport["status"] =
      errorCount > 0 ? "failed" : warnCount > 0 ? "warning" : "passed";

    const pendingNote =
      pendingFactCount > 0
        ? ` (${pendingFactCount} dato(s) marcado(s) como pendiente de confirmar).`
        : "";
    const summary =
      status === "failed"
        ? `Se detectaron ${errorCount} error(es) editorial(es) crítico(s).${pendingNote}`
        : status === "warning"
          ? `Sin errores críticos. ${warnCount} observación(es) editorial(es)${pendingNote || "."}`
          : `Auditoría editorial superada sin errores${pendingNote || "."}`;

    agent.tasksCompleted += 1;
    host.onActivity({
      type: "agent_completed",
      actor: agentId,
      stage: "quality",
      file: "Auditoría editorial (P6)",
    });

    return {
      report: {
        status,
        summary,
        findings: findings.slice(0, 60),
        aiCritique: aiCritique.trim(),
        checkedFiles,
      },
      markdown: currentMd,
      html: currentHtml,
      repaired,
    };
  } finally {
    host.pool.release(agentId);
    host.onBroadcast();
  }
}
