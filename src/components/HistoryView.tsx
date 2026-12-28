import { useMemo, useState } from "react";
import { ArrowUpRight, Clock, FileText, Play, Plus, Search, Trash2 } from "lucide-react";
import type { JobSummary, TokenUsage } from "../types";
import { computeProjectReadiness } from "../lib/readinessScore";
import { formatTokenCount } from "../lib/tokenMetrics";
import { JobStatusText } from "./StatusText";
import { authorizedDownload } from "../lib/apiClient";
import { DEMO_BACKEND_REQUIRED_MESSAGE, IS_DEMO_ONLY } from "../lib/demoMode";

interface HistoryViewProps {
  jobs: JobSummary[];
  activeJobId: string | null;
  totalTokenUsage: TokenUsage;
  onOpenJob: (jobId: string) => void;
  onOpenJobFiles?: (jobId: string) => void;
  onDeleteJob: (jobId: string) => void;
  onNewProject?: () => void;
  onTryDemo?: () => void;
}

export function HistoryView({
  jobs,
  activeJobId,
  totalTokenUsage,
  onOpenJob,
  onOpenJobFiles,
  onDeleteJob,
  onNewProject,
  onTryDemo,
}: HistoryViewProps) {
  const [query, setQuery] = useState("");
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState("");

  const handleDownloadDocx = async (jobId: string) => {
    if (IS_DEMO_ONLY) {
      setDownloadError(DEMO_BACKEND_REQUIRED_MESSAGE);
      return;
    }
    setDownloadError("");
    setDownloadingId(jobId);
    try {
      await authorizedDownload(
        `/api/jobs/${encodeURIComponent(jobId)}/deliverable/docx`,
        `documento-${jobId}.docx`
      );
    } catch (err) {
      setDownloadError(
        err instanceof Error ? err.message : "No se pudo descargar el archivo .docx."
      );
    } finally {
      setDownloadingId((prev) => (prev === jobId ? null : prev));
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return jobs;
    return jobs.filter(
      (j) =>
        j.goal.toLowerCase().includes(q) ||
        j.id.toLowerCase().includes(q)
    );
  }, [jobs, query]);

  const totalFiles = useMemo(
    () => jobs.reduce((sum, j) => sum + j.files.length, 0),
    [jobs]
  );
  const completedCount = useMemo(
    () => jobs.filter((j) => j.status === "completed").length,
    [jobs]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E2E8F0] pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
            Historial de proyectos
          </h1>
          <p className="mt-1 text-sm text-[#475569] tabular-nums">
            {jobs.length} {jobs.length === 1 ? "proyecto ejecutado" : "proyectos ejecutados"} ·{" "}
            {formatTokenCount(totalTokenUsage.totalTokens)} tokens acumulados
          </p>
        </div>

        {jobs.length > 0 && (
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-2.5 w-4 h-4 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por objetivo o ID..."
              aria-label="Buscar proyectos"
              className="w-full rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] py-2 pl-9 pr-3 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
            />
          </div>
        )}
      </div>

      {downloadError && (
        <div
          role="alert"
          className="rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]"
        >
          {downloadError}
        </div>
      )}

      {jobs.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3.5 transition-colors hover:border-[#CBD5E1]">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#64748B]">
              Proyectos
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-[#0F172A] tabular-nums">
              {jobs.length}
            </p>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3.5 transition-colors hover:border-[#CBD5E1]">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#64748B]">
              Completados
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-[#15803D] tabular-nums">
              {completedCount}
            </p>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3.5 transition-colors hover:border-[#CBD5E1]">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#64748B]">
              Archivos generados
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-[#0F172A] tabular-nums">
              {totalFiles}
            </p>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3.5 transition-colors hover:border-[#CBD5E1]">
            <p className="text-[11px] font-medium uppercase tracking-wide text-[#64748B]">
              Tokens reales
            </p>
            <p className="mt-1.5 font-mono text-2xl font-bold tracking-tight text-[#1D4ED8] tabular-nums">
              {formatTokenCount(totalTokenUsage.totalTokens)}
            </p>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-6 py-20 text-center">
          <Clock className="mx-auto w-8 h-8 text-[#94A3B8]" aria-hidden="true" />
          <h2 className="mt-4 text-lg font-semibold text-[#0F172A]">
            {jobs.length === 0
              ? "Todavía no hay proyectos en el historial"
              : "Ningún proyecto coincide con tu búsqueda"}
          </h2>
          <p className="mt-1 text-sm text-[#64748B]">
            {jobs.length === 0
              ? "Los encargos que ejecutes aparecerán aquí con sus archivos y bitácora."
              : "Prueba con otro término o limpia el filtro para ver todos los proyectos."}
          </p>
          {jobs.length === 0 ? (
            (onNewProject || onTryDemo) && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                {onNewProject && (
                  <button
                    type="button"
                    onClick={onNewProject}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    Nuevo proyecto
                  </button>
                )}
                {onTryDemo && (
                  <button
                    type="button"
                    onClick={onTryDemo}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] px-4 py-2 text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                  >
                    <Play className="w-4 h-4 text-[#475569]" aria-hidden="true" />
                    Probar recorrido
                  </button>
                )}
              </div>
            )
          ) : (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="mt-4 inline-flex items-center rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] px-3.5 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#F8FAFC] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
            >
              Limpiar búsqueda
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#FFFFFF]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-medium text-[#475569]">
                <tr>
                  <th className="px-5 py-3">Proyecto</th>
                  <th className="px-5 py-3">Modo</th>
                  <th className="px-5 py-3 text-right">Archivos</th>
                  <th className="px-5 py-3 text-right">Preparación</th>
                  <th className="px-5 py-3 text-right">Tokens</th>
                  <th className="px-5 py-3">Estado</th>
                  <th className="px-5 py-3">Creado</th>
                  <th className="px-5 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {filtered.map((job) => {
                  const isCurrent = job.id === activeJobId;
                  const readiness = computeProjectReadiness(job);
                  const hasPrimary = Boolean(job.primaryDeliverable);
                  const deliverableLabel =
                    job.projectType === "document" ||
                    Boolean(job.primaryDeliverable?.mdPath || job.primaryDeliverable?.htmlPath)
                      ? "Documento"
                      : "Entregable";
                  const scoreTone =
                    readiness.tone === "green"
                      ? "text-[#15803D]"
                      : readiness.tone === "red"
                        ? "text-[#B91C1C]"
                        : readiness.tone === "amber"
                          ? "text-[#B45309]"
                          : "text-[#1D4ED8]";
                  return (
                    <tr
                      key={job.id}
                      className={`transition-colors duration-150 ${
                        isCurrent
                          ? "bg-[#EFF6FF]/45 hover:bg-[#EFF6FF]/75"
                          : "hover:bg-[#F8FAFC]"
                      }`}
                    >
                      <td className="px-5 py-3.5 max-w-md">
                        <div className="flex items-center gap-2 min-w-0">
                          <p className="font-medium text-[#0F172A] truncate">
                            {job.goal}
                          </p>
                          {hasPrimary && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#1E3A8A]">
                              <FileText className="w-3 h-3" aria-hidden="true" />
                              {deliverableLabel}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] text-[#64748B]">
                          {job.id}
                        </p>
                      </td>
                      <td className="px-5 py-3.5 text-xs text-[#475569] whitespace-nowrap">
                        {job.mode === "scratch" ? "Desde cero" : "Con archivos"}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-xs text-[#0F172A] tabular-nums">
                        {job.files.length}
                      </td>
                      <td className={`px-5 py-3.5 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${scoreTone}`}>
                        {readiness.score}/100
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-xs text-[#475569] tabular-nums whitespace-nowrap">
                        {formatTokenCount(job.tokenUsage?.totalTokens ?? 0)}
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <JobStatusText status={job.status} />
                      </td>
                      <td className="px-5 py-3.5 text-xs text-[#64748B] whitespace-nowrap tabular-nums">
                        {new Date(job.createdAt).toLocaleTimeString("es-ES", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {hasPrimary && onOpenJobFiles && (
                            <button
                              type="button"
                              onClick={() => onOpenJobFiles(job.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-[#CBD5E1] bg-[#FFFFFF] px-2 py-1 text-[11px] font-medium text-[#0F172A] hover:border-[#1D4ED8] hover:text-[#1D4ED8] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                            >
                              Ver archivos
                            </button>
                          )}
                          {job.primaryDeliverable?.mdPath && (
                            <button
                              type="button"
                              disabled={IS_DEMO_ONLY || downloadingId === job.id}
                              onClick={() => void handleDownloadDocx(job.id)}
                              title={
                                IS_DEMO_ONLY
                                  ? DEMO_BACKEND_REQUIRED_MESSAGE
                                  : "Descargar documento principal (.docx)"
                              }
                              className="rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-1 text-[11px] font-semibold text-[#1E3A8A] hover:bg-[#DBEAFE] disabled:opacity-60 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                            >
                              {downloadingId === job.id ? "…" : ".docx"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenJob(job.id)}
                            className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium text-[#1D4ED8] hover:bg-[#EFF6FF] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                          >
                            Abrir
                            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={IS_DEMO_ONLY}
                            title={IS_DEMO_ONLY ? DEMO_BACKEND_REQUIRED_MESSAGE : undefined}
                            onClick={() => onDeleteJob(job.id)}
                            aria-label={`Eliminar proyecto ${job.id}`}
                            className="rounded-md p-1.5 text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#B91C1C] disabled:opacity-45 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B91C1C]"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
