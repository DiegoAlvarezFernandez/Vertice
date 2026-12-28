import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Download,
  GitCompare,
  History,
  Loader2,
  RotateCcw,
  X,
} from "lucide-react";
import type {
  CheckpointDiffResult,
  FloorCheckpoint,
  FloorTraceMetric,
  JobSummary,
} from "../types";
import { apiFetch, authorizedDownload } from "../lib/apiClient";
import { DEMO_BACKEND_REQUIRED_MESSAGE, IS_DEMO_ONLY } from "../lib/demoMode";
import { formatTokenCount } from "../lib/tokenMetrics";

interface TraceabilityPanelProps {
  job: JobSummary;
}

function formatDuration(ms: number): string {
  if (ms <= 0) return "0 s";
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

export function TraceabilityPanel({ job }: TraceabilityPanelProps) {
  const [checkpoints, setCheckpoints] = useState<FloorCheckpoint[]>(
    job.checkpoints ?? []
  );
  const [floors, setFloors] = useState<FloorTraceMetric[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [downloadingFmt, setDownloadingFmt] = useState<"md" | "json" | null>(null);

  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState("");
  const [diffData, setDiffData] = useState<CheckpointDiffResult | null>(null);
  const [activeCheckpointId, setActiveCheckpointId] = useState<string | null>(null);

  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const isRunning = job.status === "running" || job.status === "queued";

  const loadData = useCallback(async () => {
    if (IS_DEMO_ONLY) {
      setLoading(false);
      setNotice(DEMO_BACKEND_REQUIRED_MESSAGE);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await apiFetch(
        `/api/jobs/${encodeURIComponent(job.id)}/checkpoints`,
        undefined,
        { promptOnUnauthorized: true }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "No se pudo cargar la trazabilidad.");
      }
      setCheckpoints(Array.isArray(data.checkpoints) ? data.checkpoints : []);
      setFloors(Array.isArray(data.floors) ? data.floors : []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo cargar la trazabilidad del proyecto."
      );
    } finally {
      setLoading(false);
    }
  }, [job.id]);

  useEffect(() => {
    void loadData();
  }, [loadData, job.checkpoints?.length, job.updatedAt]);

  useEffect(() => {
    if (!diffModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDiffModalOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [diffModalOpen]);

  const openDiff = async (checkpointId: string, path?: string) => {
    if (IS_DEMO_ONLY) {
      setNotice(DEMO_BACKEND_REQUIRED_MESSAGE);
      return;
    }
    setDiffModalOpen(true);
    setActiveCheckpointId(checkpointId);
    setDiffLoading(true);
    setDiffError("");
    try {
      const query = path ? `?path=${encodeURIComponent(path)}` : "";
      const res = await apiFetch(
        `/api/jobs/${encodeURIComponent(job.id)}/checkpoints/${encodeURIComponent(
          checkpointId
        )}/diff${query}`,
        undefined,
        { promptOnUnauthorized: true }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "No se pudo calcular el diff.");
      }
      setDiffData(data as CheckpointDiffResult);
    } catch (err) {
      setDiffError(
        err instanceof Error ? err.message : "No se pudo cargar el diff."
      );
    } finally {
      setDiffLoading(false);
    }
  };

  const handleRestore = async (checkpoint: FloorCheckpoint) => {
    if (IS_DEMO_ONLY) {
      setNotice(DEMO_BACKEND_REQUIRED_MESSAGE);
      return;
    }
    setError("");
    setNotice("");
    setRestoringId(checkpoint.id);
    try {
      const res = await apiFetch(
        `/api/jobs/${encodeURIComponent(job.id)}/checkpoints/${encodeURIComponent(
          checkpoint.id
        )}/restore`,
        { method: "POST" },
        { promptOnUnauthorized: true }
      );
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "No se pudo restaurar el checkpoint.");
      }
      setConfirmRestoreId(null);
      setNotice(
        `Archivos restaurados al checkpoint P${checkpoint.floor} (${checkpoint.label}).`
      );
      await loadData();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo restaurar la planta."
      );
    } finally {
      setRestoringId(null);
    }
  };

  const handleDownloadTrace = async (format: "md" | "json") => {
    if (IS_DEMO_ONLY) {
      setNotice(DEMO_BACKEND_REQUIRED_MESSAGE);
      return;
    }
    setError("");
    setDownloadingFmt(format);
    try {
      await authorizedDownload(
        `/api/jobs/${encodeURIComponent(job.id)}/trace-report?format=${format}`,
        `vertice-trace-${job.id}.${format}`
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo descargar el informe de trazabilidad."
      );
    } finally {
      setDownloadingFmt(null);
    }
  };

  const maxTokens = Math.max(
    1,
    ...floors.map((f) => f.tokens)
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
            Trazabilidad y versiones
          </h3>
          <p className="text-xs text-[#64748B] dark:text-[#94A3B8]">
            Coste por planta, snapshots y rollback verificable.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={IS_DEMO_ONLY || downloadingFmt !== null}
            title={IS_DEMO_ONLY ? DEMO_BACKEND_REQUIRED_MESSAGE : undefined}
            onClick={() => void handleDownloadTrace("md")}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50 transition-colors dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B]"
          >
            <Download className="w-3 h-3 shrink-0" aria-hidden="true" />
            {downloadingFmt === "md" ? "…" : "Trace .md"}
          </button>
          <button
            type="button"
            disabled={IS_DEMO_ONLY || downloadingFmt !== null}
            title={IS_DEMO_ONLY ? DEMO_BACKEND_REQUIRED_MESSAGE : undefined}
            onClick={() => void handleDownloadTrace("json")}
            className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50 transition-colors dark:border-[#334155] dark:bg-[#0F172A] dark:text-[#E2E8F0] dark:hover:bg-[#1E293B]"
          >
            <Download className="w-3 h-3 shrink-0" aria-hidden="true" />
            {downloadingFmt === "json" ? "…" : ".json"}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-1.5 rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-2.5 text-xs text-[#991B1B] dark:border-[#7F1D1D] dark:bg-[#450A0A]/40 dark:text-[#FCA5A5]"
        >
          <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-2.5 text-xs text-[#166534] dark:border-[#14532D] dark:bg-[#052E16]/40 dark:text-[#86EFAC]"
        >
          {notice}
        </div>
      )}

      {/* Per-floor metrics bars */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#94A3B8]">
          <span>Métricas por planta (P1–P6)</span>
          {loading && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
        </div>
        {floors.length === 0 && !loading ? (
          <p className="text-xs text-[#64748B]">Sin métricas registradas todavía.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-[#E2E8F0] dark:border-[#334155]">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[#F8FAFC] text-[#64748B] dark:bg-[#1E293B] dark:text-[#94A3B8]">
                <tr>
                  <th className="px-2 py-1.5 font-medium">Planta</th>
                  <th className="px-2 py-1.5 font-medium text-right">Tokens</th>
                  <th className="px-1.5 py-1.5 font-medium text-right">Llam.</th>
                  <th className="px-1.5 py-1.5 font-medium text-right">Reint.</th>
                  <th className="px-2 py-1.5 font-medium text-right">Arch.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0] bg-white dark:divide-[#334155] dark:bg-[#0F172A]">
                {floors.map((f) => {
                  const pct = f.tokens > 0 ? Math.max(4, Math.round((f.tokens / maxTokens) * 100)) : 0;
                  return (
                    <tr key={f.floor}>
                      <td className="px-2 py-1.5">
                        <div className="font-medium text-[#0F172A] dark:text-[#F1F5F9]">
                          P{f.floor}
                        </div>
                        <div className="mt-0.5 h-1 w-14 rounded-full bg-[#E2E8F0] overflow-hidden dark:bg-[#334155]">
                          <div
                            className="h-full rounded-full bg-[#1D4ED8] dark:bg-[#60A5FA]"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#334155] dark:text-[#CBD5E1]">
                        <div>{formatTokenCount(f.tokens)}</div>
                        {f.durationMs > 0 && (
                          <div className="text-[10px] text-[#94A3B8]">
                            {formatDuration(f.durationMs)}
                          </div>
                        )}
                      </td>
                      <td className="px-1.5 py-1.5 text-right font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1]">
                        {f.calls}
                      </td>
                      <td
                        className={`px-1.5 py-1.5 text-right font-mono tabular-nums ${
                          f.retries > 0
                            ? "font-semibold text-[#B45309] dark:text-[#FCD34D]"
                            : "text-[#64748B] dark:text-[#94A3B8]"
                        }`}
                      >
                        {f.retries}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums text-[#475569] dark:text-[#CBD5E1]">
                        {f.filesTouched.length}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Checkpoints timeline */}
      <div className="space-y-2 border-t border-[#E2E8F0] pt-3 dark:border-[#334155]">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#475569] dark:text-[#94A3B8]">
            <History className="w-3.5 h-3.5" aria-hidden="true" />
            Checkpoints por planta
          </span>
          <span className="text-[11px] text-[#64748B] tabular-nums">
            {checkpoints.length}
          </span>
        </div>

        {checkpoints.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-3 text-xs text-[#64748B] dark:border-[#334155] dark:bg-[#0F172A]/40 dark:text-[#94A3B8]">
            Aún no hay checkpoints guardados. Los snapshots se generan automáticamente al completar cada planta.
          </p>
        ) : (
          <ol className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
            {checkpoints
              .slice()
              .reverse()
              .map((cp) => {
                const confirming = confirmRestoreId === cp.id;
                const restoring = restoringId === cp.id;
                return (
                  <li
                    key={cp.id}
                    className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-2.5 text-xs dark:border-[#334155] dark:bg-[#0F172A]"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9]">
                        P{cp.floor} · {cp.label}
                      </span>
                      <span className="font-mono text-[10px] text-[#64748B] tabular-nums shrink-0">
                        {new Date(cp.ts).toLocaleTimeString("es-ES", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                      {cp.fileCount} archivo{cp.fileCount === 1 ? "" : "s"} ·{" "}
                      {cp.changedPaths.length} cambio{cp.changedPaths.length === 1 ? "" : "s"} ·{" "}
                      {formatTokenCount(cp.totalTokens)} tok
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openDiff(cp.id)}
                        className="inline-flex items-center gap-1 rounded border border-[#CBD5E1] bg-white px-2 py-1 text-[11px] font-medium text-[#0F172A] hover:bg-[#F1F5F9] transition-colors dark:border-[#475569] dark:bg-[#1E293B] dark:text-[#F1F5F9] dark:hover:bg-[#334155]"
                      >
                        <GitCompare className="w-3 h-3 shrink-0" aria-hidden="true" />
                        Ver diff
                      </button>
                      {!confirming ? (
                        <button
                          type="button"
                          disabled={isRunning || restoringId !== null}
                          title={
                            isRunning
                              ? "Detén la ejecución actual antes de restaurar."
                              : "Restaurar los archivos al estado de esta planta"
                          }
                          onClick={() => setConfirmRestoreId(cp.id)}
                          className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-white px-2 py-1 text-[11px] font-medium text-[#B45309] hover:bg-[#FFFBEB] disabled:opacity-45 transition-colors dark:border-[#475569] dark:bg-[#1E293B] dark:text-[#FCD34D] dark:hover:bg-[#451A03]/40"
                        >
                          <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
                          Restaurar planta
                        </button>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={restoring}
                            onClick={() => void handleRestore(cp)}
                            className="inline-flex items-center gap-1 rounded bg-[#B45309] px-2 py-1 text-[11px] font-medium text-white hover:bg-[#92400E] disabled:opacity-50 transition-colors"
                          >
                            {restoring ? (
                              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                            ) : null}
                            Confirmar restauración
                          </button>
                          <button
                            type="button"
                            disabled={restoring}
                            onClick={() => setConfirmRestoreId(null)}
                            className="rounded border border-[#CBD5E1] bg-white px-2 py-1 text-[11px] text-[#475569] hover:bg-[#F1F5F9] dark:border-[#475569] dark:bg-[#1E293B] dark:text-[#CBD5E1]"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
          </ol>
        )}
      </div>

      {/* Unified diff modal */}
      {diffModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Diff de checkpoint"
          onClick={() => setDiffModalOpen(false)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-xl border border-[#E2E8F0] bg-white shadow-2xl dark:border-[#334155] dark:bg-[#0F172A]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#E2E8F0] px-4 py-3 dark:border-[#334155]">
              <div className="min-w-0">
                <h4 className="text-sm font-semibold text-[#0F172A] truncate dark:text-[#F1F5F9]">
                  {diffData
                    ? `Diff P${diffData.floor} · ${diffData.label}`
                    : "Diff de checkpoint"}
                </h4>
                {diffData && (
                  <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                    {diffData.comparedTo
                      ? `Comparado con ${diffData.comparedTo}`
                      : "Comparado con estado inicial vacío"}{" "}
                    · {diffData.files.length} archivo{diffData.files.length === 1 ? "" : "s"} con cambios
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Cerrar diff"
                onClick={() => setDiffModalOpen(false)}
                className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-white"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {diffLoading && (
              <div className="flex items-center justify-center gap-2 p-8 text-xs text-[#64748B]">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                Calculando diferencias…
              </div>
            )}

            {!diffLoading && diffError && (
              <div className="p-4 text-xs text-[#991B1B] dark:text-[#FCA5A5]">
                {diffError}
              </div>
            )}

            {!diffLoading && !diffError && diffData && (
              <div className="flex min-h-0 flex-1 flex-col">
                {diffData.files.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2 dark:border-[#334155] dark:bg-[#1E293B]">
                    {diffData.files.map((file) => {
                      const active = diffData.selectedPath === file.path;
                      return (
                        <button
                          key={file.path}
                          type="button"
                          onClick={() =>
                            activeCheckpointId && void openDiff(activeCheckpointId, file.path)
                          }
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 font-mono text-[11px] transition-colors ${
                            active
                              ? "border-[#1D4ED8] bg-[#EFF6FF] text-[#1E3A8A] dark:border-[#60A5FA] dark:bg-[#1E3A8A]/40 dark:text-[#BFDBFE]"
                              : "border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F1F5F9] dark:border-[#475569] dark:bg-[#0F172A] dark:text-[#CBD5E1]"
                          }`}
                        >
                          <span className="truncate max-w-[190px]">{file.path}</span>
                          <span className="text-[#166534] dark:text-[#86EFAC]">
                            +{file.addedLines}
                          </span>
                          <span className="text-[#991B1B] dark:text-[#FCA5A5]">
                            -{file.removedLines}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex-1 overflow-auto p-4 font-mono text-[11px] leading-relaxed">
                  {diffData.hunks.length === 0 ? (
                    <p className="font-sans text-xs text-[#64748B] dark:text-[#94A3B8]">
                      No hay cambios de texto en este archivo respecto al estado anterior.
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {diffData.hunks.map((hunk, hIdx) => (
                        <div
                          key={hIdx}
                          className="overflow-hidden rounded-lg border border-[#E2E8F0] dark:border-[#334155]"
                        >
                          <div className="bg-[#F1F5F9] px-3 py-1 text-[10px] font-semibold text-[#475569] dark:bg-[#1E293B] dark:text-[#94A3B8]">
                            @@ -{hunk.oldStart},{hunk.oldLines} +{hunk.newStart},{hunk.newLines} @@
                          </div>
                          <div>
                            {hunk.lines.map((line, lIdx) => {
                              const rowClass =
                                line.type === "added"
                                  ? "bg-[#F0FDF4] text-[#14532D] dark:bg-[#052E16]/70 dark:text-[#86EFAC]"
                                  : line.type === "removed"
                                    ? "bg-[#FEF2F2] text-[#7F1D1D] dark:bg-[#450A0A]/70 dark:text-[#FCA5A5]"
                                    : "bg-white text-[#334155] dark:bg-[#0F172A] dark:text-[#CBD5E1]";
                              const marker =
                                line.type === "added" ? "+" : line.type === "removed" ? "-" : " ";
                              return (
                                <div
                                  key={lIdx}
                                  className={`flex gap-2 whitespace-pre-wrap break-all px-2.5 py-0.5 ${rowClass}`}
                                >
                                  <span className="w-8 shrink-0 select-none text-right opacity-60 tabular-nums">
                                    {line.oldLine ?? ""}
                                  </span>
                                  <span className="w-8 shrink-0 select-none text-right opacity-60 tabular-nums">
                                    {line.newLine ?? ""}
                                  </span>
                                  <span className="w-3 shrink-0 select-none font-bold">
                                    {marker}
                                  </span>
                                  <span className="min-w-0 flex-1">{line.content}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                      {diffData.truncated && (
                        <p className="font-sans text-[11px] font-medium text-[#B45309] dark:text-[#FCD34D]">
                          Diff acotado al límite seguro de líneas para mantener la respuesta ágil.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
