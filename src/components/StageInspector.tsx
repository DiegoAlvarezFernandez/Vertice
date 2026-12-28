import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  FileCode2,
  Loader2,
  RotateCcw,
} from "lucide-react";
import type {
  GenerationProgressEvent,
  JobSummary,
  ReviewPayload,
  WorkflowStageId,
} from "../types";
import { formatBytes } from "../lib/projectRules";
import { formatTokenCount } from "../lib/tokenMetrics";
import { FILE_STATUS_LABELS, StageStatusText } from "./StatusText";
import { apiFetch, authorizedDownload } from "../lib/apiClient";
import { DEMO_BACKEND_REQUIRED_MESSAGE, IS_DEMO_ONLY } from "../lib/demoMode";
import { TraceabilityPanel } from "./TraceabilityPanel";

interface StageInspectorProps {
  job: JobSummary;
  selectedStage: WorkflowStageId;
  liveProgress?: GenerationProgressEvent[];
  onSelectStage: (stage: WorkflowStageId) => void;
  onReviewSubmit: (
    jobId: string,
    stage: WorkflowStageId,
    action: "approve" | "revise",
    feedback: string
  ) => Promise<void>;
  onCancelJob: (jobId: string) => Promise<void>;
  onRetryFile: (jobId: string, filePath: string) => Promise<void>;
  onResumeBudget?: (jobId: string, newBudget?: number) => Promise<void>;
  onOpenFiles: () => void;
}

const STAGES: { id: WorkflowStageId; label: string }[] = [
  { id: "architecture", label: "Planificación" },
  { id: "development", label: "Desarrollo" },
  { id: "quality", label: "Calidad" },
];

export function StageInspector({
  job,
  selectedStage,
  liveProgress,
  onSelectStage,
  onReviewSubmit,
  onCancelJob,
  onRetryFile,
  onResumeBudget,
  onOpenFiles,
}: StageInspectorProps) {
  const [reviewData, setReviewData] = useState<ReviewPayload | null>(null);
  const [loadingReview, setLoadingReview] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [pageOffset, setPageOffset] = useState(0);

  const handleAuthorizedDownload = async (
    key: string,
    url: string,
    fallbackFilename: string
  ) => {
    if (IS_DEMO_ONLY) {
      setDownloadError(DEMO_BACKEND_REQUIRED_MESSAGE);
      return;
    }
    setDownloadError("");
    setDownloadingKey(key);
    try {
      await authorizedDownload(url, fallbackFilename);
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : "No se pudo descargar el archivo."
      );
    } finally {
      setDownloadingKey((prev) => (prev === key ? null : prev));
    }
  };
  const [feedback, setFeedback] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState("");
  const [expandedFile, setExpandedFile] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [newBudgetInput, setNewBudgetInput] = useState("");
  const [resumingBudget, setResumingBudget] = useState(false);
  const [budgetError, setBudgetError] = useState("");
  const [showTraceTab, setShowTraceTab] = useState(false);

  const stageState = job.workflow[selectedStage];
  const waiting = stageState.status === "waiting_confirmation";

  useEffect(() => {
    if (!job.pausedByBudget) {
      setBudgetError("");
      return;
    }
    const used = job.tokenUsage?.totalTokens ?? 0;
    const base = job.maxTokensBudget ?? used;
    const suggested = Math.max(Math.round(base * 1.5), used + 1000);
    setNewBudgetInput(String(suggested));
    setBudgetError("");
  }, [job.id, job.pausedByBudget, job.maxTokensBudget, job.tokenUsage?.totalTokens]);

  useEffect(() => {
    setPageOffset(0);
    setFeedback("");
    setActionError("");
    setExpandedFile(null);
  }, [job.id, selectedStage]);

  useEffect(() => {
    if (!waiting || IS_DEMO_ONLY) {
      setReviewData(null);
      setReviewError(IS_DEMO_ONLY && waiting ? DEMO_BACKEND_REQUIRED_MESSAGE : "");
      setLoadingReview(false);
      return;
    }
    let cancelled = false;
    setLoadingReview(true);
    setReviewError("");
    apiFetch(
      `/api/jobs/${encodeURIComponent(job.id)}/review/${encodeURIComponent(
        selectedStage
      )}?offset=${pageOffset}&limit=20`,
      undefined,
      { promptOnUnauthorized: true }
    )
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "No se pudo cargar la revisión.");
        return data as ReviewPayload;
      })
      .then((data) => {
        if (!cancelled) setReviewData(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setReviewError(err instanceof Error ? err.message : "Error al cargar la vista previa.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingReview(false);
      });

    return () => {
      cancelled = true;
    };
  }, [job.id, selectedStage, waiting, pageOffset, stageState.reviewRound]);

  const handleDecision = async (action: "approve" | "revise") => {
    setActionError("");
    if (action === "revise" && !feedback.trim()) {
      setActionError("Describe qué cambios deben realizarse antes de devolver la entrega.");
      return;
    }
    setSubmitting(true);
    try {
      await onReviewSubmit(job.id, selectedStage, action, feedback.trim());
      setFeedback("");
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "No se pudo enviar tu decisión.");
    } finally {
      setSubmitting(false);
    }
  };

  const approveLabel =
    selectedStage === "architecture"
      ? "Aprobar plan"
      : selectedStage === "development"
        ? "Aprobar y pasar a Calidad"
        : job.quality?.status === "failed"
          ? "Finalizar con observaciones"
          : "Aprobar entrega";

  return (
    <aside
      aria-label="Inspector de fase"
      className="flex flex-col rounded-xl border border-[#E2E8F0] bg-[#FFFFFF]"
    >
      {/* Stage segmented tabs */}
      <div className="flex items-center gap-1 border-b border-[#E2E8F0] p-2">
        {STAGES.map((stage) => {
          const active = !showTraceTab && selectedStage === stage.id;
          const st = job.workflow[stage.id];
          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => {
                setShowTraceTab(false);
                onSelectStage(stage.id);
              }}
              className={`flex-1 rounded-lg px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8] ${
                active
                  ? "bg-[#F1F5F9] text-[#0F172A]"
                  : "text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC]"
              }`}
            >
              {stage.label}
              {st.status === "waiting_confirmation" && (
                <span className="ml-1 text-[#B45309]" aria-label="pendiente de revisión">
                  *
                </span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setShowTraceTab(true)}
          aria-pressed={showTraceTab}
          className={`flex-1 rounded-lg px-2 py-2 text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8] ${
            showTraceTab
              ? "bg-[#F1F5F9] text-[#0F172A]"
              : "text-[#64748B] hover:text-[#0F172A] hover:bg-[#F8FAFC]"
          }`}
        >
          Trazabilidad
        </button>
      </div>

      {showTraceTab ? (
        <div className="p-5">
          <TraceabilityPanel job={job} />
        </div>
      ) : (
      /* Active stage summary */
      <div className="space-y-4 p-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[#0F172A]">
              {stageState.label}
            </h2>
            <StageStatusText status={stageState.status} />
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-[#475569]">
            {stageState.detail}
          </p>
          {stageState.reviewRound && stageState.reviewRound > 1 && (
            <p className="mt-1 text-xs text-[#64748B] tabular-nums">
              Ronda de revisión {stageState.reviewRound} de 5
            </p>
          )}
        </div>

        {/* Token budget visibility bar & resume controls when paused by budget */}
        {((typeof job.maxTokensBudget === "number" && job.maxTokensBudget > 0) ||
          Boolean(job.pausedByBudget)) && (() => {
          const used = job.tokenUsage?.totalTokens ?? 0;
          const budget = typeof job.maxTokensBudget === "number" && job.maxTokensBudget > 0
            ? job.maxTokensBudget
            : null;
          const rawPct = budget ? Math.round((used / budget) * 100) : 100;
          const barPct = Math.min(100, Math.max(0, rawPct));
          const isReached = rawPct >= 100 || Boolean(job.pausedByBudget);
          const isWarning = !isReached && rawPct >= 80;
          const containerClass = isReached
            ? "border-[#FCA5A5] bg-[#FEF2F2]"
            : isWarning
              ? "border-[#FCD34D] bg-[#FFFBEB]"
              : "border-[#E2E8F0] bg-[#F8FAFC]";
          const labelClass = isReached
            ? "text-[#991B1B]"
            : isWarning
              ? "text-[#92400E]"
              : "text-[#0F172A]";
          const barClass = isReached
            ? "bg-[#DC2626]"
            : isWarning
              ? "bg-[#D97706]"
              : "bg-[#1D4ED8]";

          const handleResumeWithBudget = async () => {
            if (!onResumeBudget) return;
            setBudgetError("");
            const parsed = Number(newBudgetInput);
            if (!Number.isFinite(parsed) || parsed <= 0) {
              setBudgetError("Introduce un número de tokens mayor que 0.");
              return;
            }
            const rounded = Math.round(parsed);
            if (rounded <= used) {
              setBudgetError(`Debe ser mayor que el consumo actual (${used} tokens).`);
              return;
            }
            setResumingBudget(true);
            try {
              await onResumeBudget(job.id, rounded);
            } catch (err) {
              setBudgetError(err instanceof Error ? err.message : "No se pudo reanudar.");
            } finally {
              setResumingBudget(false);
            }
          };

          const handleResumeUnlimited = async () => {
            if (!onResumeBudget) return;
            setBudgetError("");
            setResumingBudget(true);
            try {
              await onResumeBudget(job.id, undefined);
            } catch (err) {
              setBudgetError(err instanceof Error ? err.message : "No se pudo reanudar.");
            } finally {
              setResumingBudget(false);
            }
          };

          return (
            <div
              role="region"
              aria-label="Presupuesto de tokens del proyecto"
              className={`rounded-lg border px-3 py-2.5 ${containerClass}`}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className={`text-[11px] font-semibold ${labelClass}`}>
                  Presupuesto de tokens
                </span>
                <span className={`font-mono text-[11px] font-semibold tabular-nums ${labelClass}`}>
                  {budget
                    ? `${formatTokenCount(used)} / ${formatTokenCount(budget)} (${rawPct}%)`
                    : `${formatTokenCount(used)} usados`}
                </span>
              </div>
              {budget && (
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]/80">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${barClass}`}
                    style={{ width: `${barPct}%` }}
                  />
                </div>
              )}
              {isReached && (
                <p role="alert" className="mt-1.5 text-[11px] font-medium text-[#991B1B]">
                  Límite de presupuesto alcanzado: ejecución en pausa.
                </p>
              )}
              {isWarning && (
                <p role="status" className="mt-1.5 text-[11px] font-medium text-[#92400E]">
                  Has consumido más del 80 % del presupuesto asignado.
                </p>
              )}
              {job.pausedByBudget && onResumeBudget && (
                <div className="mt-2.5 space-y-2 border-t border-[#FCA5A5]/60 pt-2.5">
                  <label
                    htmlFor="resume-budget-input"
                    className="block text-[11px] font-medium text-[#7F1D1D]"
                  >
                    Nuevo límite de tokens
                  </label>
                  <input
                    id="resume-budget-input"
                    type="number"
                    min={used + 1}
                    step={500}
                    value={newBudgetInput}
                    disabled={resumingBudget}
                    onChange={(e) => setNewBudgetInput(e.target.value)}
                    className="w-full rounded-md border border-[#FCA5A5] bg-[#FFFFFF] px-2.5 py-1.5 font-mono text-xs text-[#0F172A] tabular-nums focus:border-[#1D4ED8] focus:outline-none disabled:opacity-60"
                  />
                  {budgetError && (
                    <p role="alert" className="text-[11px] font-medium text-[#991B1B]">
                      {budgetError}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={resumingBudget}
                      onClick={() => void handleResumeWithBudget()}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-[#1D4ED8] px-3 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-50 whitespace-nowrap"
                    >
                      {resumingBudget && (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      )}
                      Ampliar presupuesto y reanudar
                    </button>
                    <button
                      type="button"
                      disabled={resumingBudget}
                      onClick={() => void handleResumeUnlimited()}
                      className="inline-flex items-center justify-center rounded-md border border-[#CBD5E1] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-50 whitespace-nowrap"
                    >
                      Continuar sin límite
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* Live SSE drafting progress (P3 streaming) */}
        {liveProgress && liveProgress.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            aria-label="Progreso en vivo de generación"
            className="rounded-lg border border-[#BFDBFE] bg-[#F8FAFC] px-3 py-2.5 space-y-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1D4ED8]">
                {liveProgress.some((item) => !item.done) ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <Check className="h-3.5 w-3.5 text-[#15803D] shrink-0" aria-hidden="true" />
                )}
                Progreso en vivo
              </span>
              <span className="font-mono text-[10px] font-medium text-[#64748B] tabular-nums">
                {liveProgress.filter((item) => !item.done).length > 0
                  ? `${liveProgress.filter((item) => !item.done).length} activo(s)`
                  : `${liveProgress.length} sección(es)`}
              </span>
            </div>
            <ul className="space-y-1.5">
              {liveProgress.map((item) => (
                <li
                  key={`${item.floor}-${item.file}`}
                  className="rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-2"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate text-xs font-medium text-[#0F172A]">
                      <span className="mr-1.5 font-mono text-[10px] font-semibold text-[#1D4ED8]">
                        P{item.floor}
                      </span>
                      {item.file}
                    </span>
                    <span className="shrink-0 font-mono text-[10px] text-[#475569] tabular-nums">
                      {item.charsReceived.toLocaleString("es-ES")} car.
                    </span>
                  </div>
                  {item.snippet && (
                    <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-[#64748B]">
                      {item.snippet}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Primary deliverable quick actions */}
        {job.primaryDeliverable && (
          <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF]/60 p-3">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#1D4ED8]">
              Entregable principal
            </p>
            <p className="mt-0.5 text-xs font-semibold text-[#0F172A] truncate">
              {job.primaryDeliverable.title ?? job.goal}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onOpenFiles}
                className="inline-flex items-center gap-1 rounded bg-[#1D4ED8] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1E40AF]"
              >
                Previsualizar
                <ArrowRight className="w-3 h-3" aria-hidden="true" />
              </button>
              {job.primaryDeliverable.mdPath && (
                <button
                  type="button"
                  disabled={IS_DEMO_ONLY || downloadingKey === "docx"}
                  title={IS_DEMO_ONLY ? DEMO_BACKEND_REQUIRED_MESSAGE : undefined}
                  onClick={() =>
                    void handleAuthorizedDownload(
                      "docx",
                      `/api/jobs/${encodeURIComponent(job.id)}/deliverable/docx`,
                      `documento-${job.id}.docx`
                    )
                  }
                  className="inline-flex items-center gap-1 rounded border border-[#93C5FD] bg-white px-2 py-1 text-[11px] font-semibold text-[#1E3A8A] hover:bg-[#F8FAFC] disabled:opacity-60"
                >
                  <Download className="w-3 h-3" aria-hidden="true" />
                  {downloadingKey === "docx" ? "…" : ".docx"}
                </button>
              )}
              {job.primaryDeliverable.htmlPath && (
                <button
                  type="button"
                  disabled={IS_DEMO_ONLY || downloadingKey === "html"}
                  title={IS_DEMO_ONLY ? DEMO_BACKEND_REQUIRED_MESSAGE : undefined}
                  onClick={() =>
                    void handleAuthorizedDownload(
                      "html",
                      `/api/jobs/${encodeURIComponent(job.id)}/deliverable/html?download=1`,
                      `documento-${job.id}.html`
                    )
                  }
                  className="rounded border border-[#CBD5E1] bg-white px-2 py-1 text-[11px] font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-60"
                >
                  {downloadingKey === "html" ? "…" : ".html A4"}
                </button>
              )}
              {job.primaryDeliverable.mdPath && (
                <button
                  type="button"
                  disabled={IS_DEMO_ONLY || downloadingKey === "md"}
                  title={IS_DEMO_ONLY ? DEMO_BACKEND_REQUIRED_MESSAGE : undefined}
                  onClick={() =>
                    void handleAuthorizedDownload(
                      "md",
                      `/api/jobs/${encodeURIComponent(job.id)}/deliverable/md`,
                      `documento-${job.id}.md`
                    )
                  }
                  className="rounded border border-[#CBD5E1] bg-white px-2 py-1 text-[11px] font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-60"
                >
                  {downloadingKey === "md" ? "…" : ".md"}
                </button>
              )}
            </div>
            {downloadError && (
              <p className="mt-2 text-[11px] font-medium text-[#B91C1C]" role="alert">
                {downloadError}
              </p>
            )}
          </div>
        )}

        {/* Architecture plan preview */}
        {selectedStage === "architecture" && stageState.blueprint?.document && (
          <div className="border-t border-[#E2E8F0] pt-4 space-y-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#0F172A]">
                Plan editorial ({stageState.blueprint.document.sections.length} secciones)
              </h3>
              <span className="text-[11px] font-medium text-[#475569]">
                {stageState.blueprint.document.targetFormat.toUpperCase()} · ~{stageState.blueprint.document.targetWordCount} palabras
              </span>
            </div>
            <p className="text-[11px] text-[#64748B]">
              Audiencia: <span className="text-[#0F172A] font-medium">{stageState.blueprint.document.audience}</span> · Tono: <span className="text-[#0F172A] font-medium">{stageState.blueprint.document.tone}</span>
            </p>
            <ol className="divide-y divide-[#E2E8F0]">
              {stageState.blueprint.document.sections.map((sec, idx) => (
                <li key={sec.id} className="py-2">
                  <p className="text-xs font-medium text-[#0F172A]">
                    {idx + 1}. {sec.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#64748B]">{sec.objective}</p>
                </li>
              ))}
            </ol>
          </div>
        )}

        {selectedStage === "architecture" &&
          !stageState.blueprint?.document &&
          stageState.plan &&
          stageState.plan.length > 0 && (
          <div className="border-t border-[#E2E8F0] pt-4">
            <h3 className="text-xs font-semibold text-[#0F172A]">
              Archivos propuestos ({stageState.plan.length})
            </h3>
            <ul className="mt-2 divide-y divide-[#E2E8F0]">
              {stageState.plan.map((entry) => (
                <li key={entry.path} className="py-2.5">
                  <p className="font-mono text-xs font-medium text-[#0F172A] break-all">
                    {entry.path}
                  </p>
                  <p className="mt-0.5 text-xs text-[#64748B]">{entry.purpose}</p>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Development files preview when waiting for review */}
        {selectedStage === "development" && waiting && (
          <div className="border-t border-[#E2E8F0] pt-4">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-xs font-semibold text-[#0F172A]">
                Vista previa ({reviewData?.totalFiles ?? job.files.length} archivos)
              </h3>
              <button
                type="button"
                onClick={onOpenFiles}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:text-[#1E40AF] whitespace-nowrap"
              >
                Explorador completo
                <ArrowRight className="w-3 h-3" aria-hidden="true" />
              </button>
            </div>
            {loadingReview && (
              <p className="text-xs text-[#64748B] py-3">Cargando archivos...</p>
            )}
            {reviewError && (
              <p className="text-xs text-[#B91C1C] py-2">{reviewError}</p>
            )}
            {reviewData && (
              <ul className="divide-y divide-[#E2E8F0] max-h-72 overflow-y-auto">
                {reviewData.files.map((file) => {
                  const open = expandedFile === file.path;
                  return (
                    <li key={file.path} className="py-2">
                      <button
                        type="button"
                        onClick={() => setExpandedFile(open ? null : file.path)}
                        className="flex w-full items-center justify-between gap-2 text-left"
                      >
                        <span className="font-mono text-xs font-medium text-[#0F172A] truncate">
                          {file.path}
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-[#64748B] tabular-nums shrink-0">
                          {FILE_STATUS_LABELS[file.status]} · {formatBytes(file.size)}
                          {open ? (
                            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </span>
                      </button>
                      {open && (
                        <div className="mt-2 rounded-lg bg-[#0F172A] p-3 text-[#E2E8F0] overflow-x-auto">
                          {file.isText ? (
                            <>
                              <pre className="text-[11px] leading-relaxed whitespace-pre-wrap break-words">
                                {file.preview || "(archivo vacío)"}
                              </pre>
                              {file.truncated && (
                                <p className="mt-2 text-[11px] text-[#94A3B8]">
                                  Vista previa recortada. Ábrelo en Archivos para ver el código completo.
                                </p>
                              )}
                            </>
                          ) : (
                            <p className="text-xs text-[#CBD5E1]">
                              Archivo binario conservado sin modificación.
                            </p>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {reviewData && reviewData.totalFiles > reviewData.limit && (
              <div className="mt-2 flex items-center justify-between text-xs text-[#64748B] tabular-nums">
                <button
                  type="button"
                  disabled={pageOffset === 0}
                  onClick={() => setPageOffset(Math.max(0, pageOffset - 20))}
                  className="font-medium text-[#0F172A] disabled:opacity-40"
                >
                  Anterior
                </button>
                <span>
                  {pageOffset + 1}–{Math.min(pageOffset + reviewData.limit, reviewData.totalFiles)} de{" "}
                  {reviewData.totalFiles}
                </span>
                <button
                  type="button"
                  disabled={pageOffset + reviewData.limit >= reviewData.totalFiles}
                  onClick={() => setPageOffset(pageOffset + 20)}
                  className="font-medium text-[#0F172A] disabled:opacity-40"
                >
                  Siguiente
                </button>
              </div>
            )}
          </div>
        )}

        {/* Quality report */}
        {selectedStage === "quality" && job.quality && (
          <div className="space-y-3 border-t border-[#E2E8F0] pt-4">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#0F172A]">
                Informe de auditoría
              </h3>
              <span
                className={`text-xs font-medium ${
                  job.quality.status === "passed"
                    ? "text-[#15803D]"
                    : job.quality.status === "warning"
                      ? "text-[#B45309]"
                      : "text-[#B91C1C]"
                }`}
              >
                {job.quality.status === "passed"
                  ? "Aprobado"
                  : job.quality.status === "warning"
                    ? "Con advertencias"
                    : "Incidencias críticas"}
              </span>
            </div>
            {job.quality.verification && (() => {
              const v = job.quality.verification;
              const syntaxTotal = v.syntaxPassed + v.syntaxFailed;
              const jsonPassed = Math.max(0, v.jsonChecked - v.jsonFailed);
              const importsPassed = Math.max(0, v.importsChecked - v.brokenImports);
              const failedVerificationFiles = Array.from(
                new Set(
                  job.quality.findings
                    .filter((f) =>
                      f.rule === "syntax_error" ||
                      f.rule === "invalid_json" ||
                      f.rule === "broken_import" ||
                      f.rule === "missing_named_export" ||
                      f.rule === "broken_html_link"
                    )
                    .map((f) => f.file)
                )
              );

              return (
                <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#334155]">
                      Verificación técnica P6
                    </span>
                    <span className="text-[11px] text-[#64748B]">
                      {v.filesChecked} archivo{v.filesChecked === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <div className="flex items-center justify-between gap-1.5 rounded border border-[#E2E8F0] bg-white px-2 py-1">
                      <span className="flex items-center gap-1 text-[#475569]">
                        {v.syntaxFailed === 0 ? (
                          <Check className="w-3 h-3 text-[#15803D] shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="w-3 h-3 text-[#B91C1C] shrink-0" aria-hidden="true" />
                        )}
                        Sintaxis (esbuild)
                      </span>
                      <span
                        className={`font-mono font-medium ${
                          v.syntaxFailed === 0 ? "text-[#15803D]" : "text-[#B91C1C]"
                        }`}
                      >
                        {syntaxTotal > 0 ? `${v.syntaxPassed}/${syntaxTotal}` : "—"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5 rounded border border-[#E2E8F0] bg-white px-2 py-1">
                      <span className="flex items-center gap-1 text-[#475569]">
                        {v.jsonFailed === 0 ? (
                          <Check className="w-3 h-3 text-[#15803D] shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="w-3 h-3 text-[#B91C1C] shrink-0" aria-hidden="true" />
                        )}
                        JSON
                      </span>
                      <span
                        className={`font-mono font-medium ${
                          v.jsonFailed === 0 ? "text-[#15803D]" : "text-[#B91C1C]"
                        }`}
                      >
                        {v.jsonChecked > 0 ? `${jsonPassed}/${v.jsonChecked}` : "—"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5 rounded border border-[#E2E8F0] bg-white px-2 py-1">
                      <span className="flex items-center gap-1 text-[#475569]">
                        {v.brokenImports === 0 ? (
                          <Check className="w-3 h-3 text-[#15803D] shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="w-3 h-3 text-[#B91C1C] shrink-0" aria-hidden="true" />
                        )}
                        Imports
                      </span>
                      <span
                        className={`font-mono font-medium ${
                          v.brokenImports === 0 ? "text-[#15803D]" : "text-[#B91C1C]"
                        }`}
                      >
                        {v.importsChecked > 0 ? `${importsPassed}/${v.importsChecked}` : "—"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5 rounded border border-[#E2E8F0] bg-white px-2 py-1">
                      <span className="flex items-center gap-1 text-[#475569]">
                        {v.htmlLinksBroken === 0 ? (
                          <Check className="w-3 h-3 text-[#15803D] shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertCircle className="w-3 h-3 text-[#B91C1C] shrink-0" aria-hidden="true" />
                        )}
                        Enlaces HTML
                      </span>
                      <span
                        className={`font-medium ${
                          v.htmlLinksBroken === 0 ? "text-[#15803D]" : "text-[#B91C1C]"
                        }`}
                      >
                        {v.htmlLinksBroken === 0 ? "OK" : `${v.htmlLinksBroken} roto${v.htmlLinksBroken === 1 ? "" : "s"}`}
                      </span>
                    </div>
                  </div>
                  {failedVerificationFiles.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      <span className="text-[11px] text-[#64748B]">Abrir:</span>
                      {failedVerificationFiles.slice(0, 4).map((filePath) => (
                        <button
                          key={filePath}
                          type="button"
                          onClick={onOpenFiles}
                          className="inline-flex items-center gap-1 rounded border border-[#FECACA] bg-[#FEF2F2] px-1.5 py-0.5 font-mono text-[11px] text-[#991B1B] hover:bg-[#FEE2E2] transition-colors"
                        >
                          <FileCode2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="truncate max-w-[150px]">{filePath}</span>
                        </button>
                      ))}
                      {failedVerificationFiles.length > 4 && (
                        <button
                          type="button"
                          onClick={onOpenFiles}
                          className="text-[11px] font-medium text-[#0F172A] hover:underline"
                        >
                          +{failedVerificationFiles.length - 4} más
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
            <p className="text-xs leading-relaxed text-[#475569]">
              {job.quality.aiCritique}
            </p>
            {job.quality.findings.length > 0 && (
              <ul className="divide-y divide-[#E2E8F0] max-h-52 overflow-y-auto">
                {job.quality.findings.map((finding, idx) => (
                  <li key={`${finding.file}-${idx}`} className="py-2 text-xs">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-mono font-medium text-[#0F172A] truncate">
                        {finding.file}
                        {finding.line ? `:${finding.line}` : ""}
                      </span>
                      <span
                        className={`text-[11px] font-medium shrink-0 ${
                          finding.severity === "error"
                            ? "text-[#B91C1C]"
                            : finding.severity === "warning"
                              ? "text-[#B45309]"
                              : "text-[#64748B]"
                        }`}
                      >
                        {finding.severity === "error"
                          ? "Error"
                          : finding.severity === "warning"
                            ? "Aviso"
                            : "Nota"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[#475569]">{finding.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {/* Job errors with single-file retry */}
        {job.errors.length > 0 && (
          <div className="rounded-lg bg-[#FEF2F2] p-3 text-xs text-[#991B1B]">
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Errores registrados
            </p>
            <ul className="mt-1.5 space-y-2">
              {job.errors.map((err, i) => (
                <li key={i} className="flex items-start justify-between gap-2">
                  <span className="min-w-0 break-words">
                    {err.file ? <span className="font-mono font-medium">{err.file}: </span> : null}
                    {err.message}
                  </span>
                  {err.file && (
                    <button
                      type="button"
                      onClick={() => {
                        void onRetryFile(job.id, err.file!).catch((e) =>
                          setActionError(e instanceof Error ? e.message : "Error al reintentar.")
                        );
                      }}
                      className="shrink-0 font-medium text-[#1D4ED8] hover:underline whitespace-nowrap"
                    >
                      Reintentar
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Cancel running execution */}
        {(job.status === "running" || job.status === "queued") && (
          <div className="border-t border-[#E2E8F0] pt-3">
            <button
              type="button"
              onClick={() => {
                void onCancelJob(job.id).catch((e) =>
                  setActionError(e instanceof Error ? e.message : "No se pudo detener.")
                );
              }}
              className="w-full rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] transition-colors"
            >
              Detener ejecución
            </button>
          </div>
        )}

        {/* Human review actions */}
        {waiting && (
          <div className="space-y-3 border-t border-[#E2E8F0] pt-4">
            <label
              htmlFor="review-feedback-input"
              className="block text-xs font-medium text-[#0F172A]"
            >
              Observaciones (opcional para aprobar, requeridas para cambios)
            </label>
            <textarea
              id="review-feedback-input"
              rows={3}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder="Ej.: añade validación de errores en el formulario o divide la lógica en módulos."
              className="w-full resize-y rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus:bg-[#FFFFFF] focus:outline-none"
            />
            {actionError && (
              <p className="text-xs font-medium text-[#B91C1C]" role="alert">
                {actionError}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDecision("approve")}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] disabled:opacity-50 whitespace-nowrap"
              >
                <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
                {approveLabel}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDecision("revise")}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3.5 py-2 text-sm font-medium text-[#0F172A] transition-colors hover:bg-[#F8FAFC] disabled:opacity-50 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Pedir cambios
              </button>
            </div>
          </div>
        )}

        {/* Quick deliverables actions */}
        {job.files.length > 0 && !waiting && (
          <div className="flex flex-wrap gap-2 border-t border-[#E2E8F0] pt-4">
            <button
              type="button"
              onClick={onOpenFiles}
              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3.5 py-2 text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC] transition-colors whitespace-nowrap"
            >
              <FileCode2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              Explorar archivos ({job.files.length})
            </button>
            <button
              type="button"
              disabled={IS_DEMO_ONLY || downloadingKey === "zip"}
              title={IS_DEMO_ONLY ? DEMO_BACKEND_REQUIRED_MESSAGE : undefined}
              onClick={() =>
                void handleAuthorizedDownload(
                  "zip",
                  `/api/jobs/${encodeURIComponent(job.id)}/download`,
                  `vertice-${job.id}.zip`
                )
              }
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 py-2 text-sm font-medium text-white hover:bg-[#1E293B] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
              {downloadingKey === "zip" ? "Descargando…" : "ZIP"}
            </button>
            {downloadError && !job.primaryDeliverable && (
              <p className="w-full text-[11px] font-medium text-[#B91C1C]" role="alert">
                {downloadError}
              </p>
            )}
          </div>
        )}

        {/* Collapsible chronological activity log */}
        <div className="border-t border-[#E2E8F0] pt-3">
          <button
            type="button"
            onClick={() => setShowLog(!showLog)}
            aria-expanded={showLog}
            className="flex w-full items-center justify-between py-1 text-xs font-medium text-[#475569] hover:text-[#0F172A]"
          >
            <span>Bitácora de actividad · {job.activity.length} eventos</span>
            {showLog ? (
              <ChevronUp className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
          {showLog && (
            <ol className="mt-2 max-h-52 space-y-1.5 overflow-y-auto pr-1 text-xs">
              {job.activity
                .slice()
                .reverse()
                .map((ev) => (
                  <li key={ev.id} className="flex items-baseline gap-2.5 text-[#475569]">
                    <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums shrink-0">
                      {new Date(ev.ts).toLocaleTimeString("es-ES", {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </span>
                    <span className="min-w-0 break-words">
                      {ev.actor ? `${ev.actor.replace("agent-", "Agente ")} · ` : ""}
                      {ev.message ??
                        (ev.type === "agent_started"
                          ? `Inició ${ev.file ?? "tarea"}${ev.part ? ` (parte ${ev.part})` : ""}`
                          : ev.type === "agent_completed"
                            ? `Completó ${ev.file ?? "tarea"}${ev.part ? ` (parte ${ev.part})` : ""}`
                            : ev.type === "agent_handoff"
                              ? `Entregó ${ev.file ?? "tarea"}`
                              : ev.type === "file_completed"
                                ? `Archivo listo: ${ev.file}`
                                : ev.type === "stage_started"
                                  ? `Iniciando fase ${ev.stage ?? ""}`
                                  : ev.type)}
                    </span>
                  </li>
                ))}
            </ol>
          )}
        </div>
      </div>
      )}
    </aside>
  );
}
