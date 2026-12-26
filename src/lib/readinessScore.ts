import type { JobSummary } from "../types";
import { FLOOR_DEFINITIONS } from "./projectRules";
import { formatTokenCount } from "./tokenMetrics";

export interface ReadinessCheckItem {
  id: string;
  label: string;
  passed: boolean;
  points: number;
  maxPoints: number;
  detail: string;
}

export interface ProjectReadinessReport {
  score: number;
  grade: "Listo para entrega" | "Casi listo" | "En progreso" | "Requiere atención";
  tone: "green" | "blue" | "amber" | "red";
  items: ReadinessCheckItem[];
}

/**
 * Computes an objective 0-100 launch readiness score for a Vértice project
 * based on real stage completion, file health, QA audit status, and human floor signals.
 */
export function computeProjectReadiness(job: JobSummary): ProjectReadinessReport {
  const planDone = job.workflow.architecture.status === "completed";
  const devDone = job.workflow.development.status === "completed";
  const totalFiles = job.files.length;
  const errorFiles = job.files.filter((f) => f.status === "error").length;
  const repairedFiles = job.files.filter((f) => f.autoRepaired).length;

  const signals = Object.values(job.floorSignals ?? {});
  const redSignals = signals.filter((s) => s.state === "red").length;
  const yellowSignals = signals.filter((s) => s.state === "yellow").length;

  const planPoints = planDone ? 20 : job.workflow.architecture.plan?.length ? 10 : 0;

  let buildPoints = 0;
  if (totalFiles > 0) {
    const healthyRatio = (totalFiles - errorFiles) / totalFiles;
    buildPoints = Math.round((devDone ? 30 : 20) * healthyRatio);
  }

  let qaPoints = 0;
  if (job.quality) {
    if (job.quality.status === "passed") qaPoints = 30;
    else if (job.quality.status === "warning") qaPoints = 20;
    else qaPoints = 8;
  } else if (job.status === "completed") {
    qaPoints = 22;
  }

  let signalPoints = 20;
  if (redSignals > 0) signalPoints = 0;
  else if (yellowSignals > 0) signalPoints = Math.max(8, 20 - yellowSignals * 5);

  const rawScore = planPoints + buildPoints + qaPoints + signalPoints;
  const blocked = redSignals > 0 || errorFiles > 0 || job.quality?.status === "failed";
  const score = Math.max(0, Math.min(blocked ? 55 : 100, rawScore));

  let grade: ProjectReadinessReport["grade"];
  let tone: ProjectReadinessReport["tone"];
  if (redSignals > 0 || errorFiles > 0 || job.quality?.status === "failed") {
    grade = "Requiere atención";
    tone = "red";
  } else if (score >= 85 && job.status === "completed") {
    grade = "Listo para entrega";
    tone = "green";
  } else if (score >= 60) {
    grade = "Casi listo";
    tone = "amber";
  } else {
    grade = "En progreso";
    tone = "blue";
  }

  const items: ReadinessCheckItem[] = [
    {
      id: "plan",
      label: "Planificación (P1)",
      passed: planDone,
      points: planPoints,
      maxPoints: 20,
      detail: planDone
        ? "Plan de arquitectura aprobado."
        : "Pendiente de aprobación en P1.",
    },
    {
      id: "files",
      label: "Integridad de archivos (P3–P5)",
      passed: totalFiles > 0 && errorFiles === 0,
      points: buildPoints,
      maxPoints: 30,
      detail:
        totalFiles === 0
          ? "Aún no se han generado archivos."
          : errorFiles === 0
            ? `${totalFiles} archivos sanos${repairedFiles > 0 ? ` (${repairedFiles} auto-reparados)` : ""}.`
            : `${errorFiles} de ${totalFiles} archivos con error.`,
    },
    {
      id: "qa",
      label: "Auditoría de calidad (P6)",
      passed: job.quality?.status === "passed",
      points: qaPoints,
      maxPoints: 30,
      detail: job.quality
        ? job.quality.summary
        : "La auditoría de P6 aún no ha concluido.",
    },
    {
      id: "signals",
      label: "Control humano (semáforo)",
      passed: redSignals === 0 && yellowSignals === 0,
      points: signalPoints,
      maxPoints: 20,
      detail:
        redSignals > 0
          ? `${redSignals} planta(s) con error marcado.`
          : yellowSignals > 0
            ? `${yellowSignals} planta(s) con revisión pendiente.`
            : "Sin bloqueos reportados en las plantas.",
    },
  ];

  return { score, grade, tone, items };
}

/**
 * Generates Vértice's technical execution report for a job (score, floor signals, QA audit).
 * Never falls back to global studio tokens so each job's report stays strictly isolated.
 */
export function buildExecutiveDossierMarkdown(job: JobSummary): string {
  const readiness = computeProjectReadiness(job);
  const created = new Date(job.createdAt).toLocaleString("es-ES");
  const updated = new Date(job.updatedAt).toLocaleString("es-ES");
  const jobTokens = job.tokenUsage;

  const floorsOrdered = [...FLOOR_DEFINITIONS].sort((a, b) => a.id - b.id);
  const floorRows = floorsOrdered.map((floor) => {
    const signal = job.floorSignals?.[floor.id];
    const sigText = signal
      ? signal.state === "green"
        ? "Verde (Aprobada)"
        : signal.state === "yellow"
          ? `Amarillo (Revisión)${signal.note ? ` — ${signal.note}` : ""}`
          : `Rojo (Error)${signal.note ? ` — ${signal.note}` : ""}`
      : "Sin señal manual";
    return `| P${floor.id} · ${floor.name} | ${floor.subtitle} | ${sigText} |`;
  });

  const fileRows = job.files.map(
    (f) =>
      `- \`${f.path}\` — ${f.status}${f.autoRepaired ? " (auto-reparado)" : ""} (${f.size} bytes)`
  );

  const findings = job.quality?.findings ?? [];
  const findingsBlock =
    findings.length > 0
      ? findings
          .slice(0, 20)
          .map(
            (item) =>
              `- **[${item.severity.toUpperCase()}]** \`${item.file}\`${item.line ? `:${item.line}` : ""} — ${item.message} (\`${item.rule}\`)`
          )
          .join("\n")
      : "- Sin incidencias registradas en la auditoría automática.";

  const lines = [
    `# Dossier Ejecutivo — Vértice`,
    ``,
    `> **Informe técnico de ejecución** del proyecto **${job.id}** (no sustituye al documento o proyecto principal solicitado por el usuario).`,
    ``,
    `## 1. Resumen del proyecto`,
    `- **Objetivo:** ${job.goal}`,
    `- **Tipo:** ${job.projectType ?? "software"}`,
    `- **Modo:** ${job.mode === "scratch" ? "Desde cero" : "Modificación con archivos base"}`,
    `- **Estado:** ${job.status}`,
    `- **Índice de preparación:** **${readiness.score}/100** (${readiness.grade})`,
    `- **Creado:** ${created}`,
    `- **Actualizado:** ${updated}`,
    jobTokens
      ? `- **Consumo de tokens:** ${formatTokenCount(jobTokens.totalTokens)} (${formatTokenCount(jobTokens.inputTokens)} entrada / ${formatTokenCount(jobTokens.outputTokens)} salida)`
      : `- **Consumo de tokens:** No registrado`,
    ``,
    `## 2. Evaluación de preparación`,
    ...readiness.items.map(
      (item) =>
        `- [${item.passed ? "x" : " "}] **${item.label}** (${item.points}/${item.maxPoints} pts): ${item.detail}`
    ),
    ``,
    `## 3. Seguimiento por plantas (P1 → P6)`,
    `| Planta | Especialidad | Estado / Nota |`,
    `| :--- | :--- | :--- |`,
    ...floorRows,
    ``,
    `## 4. Auditoría de calidad (P6)`,
    job.quality ? `**Resumen:** ${job.quality.summary}` : `Pendiente de auditoría.`,
    job.quality?.aiCritique ? `\n**Crítica técnica:** ${job.quality.aiCritique}` : ``,
    ``,
    findingsBlock,
    ``,
    `## 5. Inventario de archivos (${job.files.length})`,
    fileRows.length > 0 ? fileRows.join("\n") : "- Sin archivos generados todavía.",
    ``,
    `---`,
    `*Generado con Vértice — Seis plantas que convergen en la cima.*`,
  ];

  return lines.filter((line) => line !== undefined).join("\n");
}
