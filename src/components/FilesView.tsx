import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileText,
  Maximize2,
  Minimize2,
  Monitor,
  Plus,
  Printer,
  Search,
  Smartphone,
  Tablet,
  X,
} from "lucide-react";
import type { FileRecord, JobSummary } from "../types";
import {
  computeLineDiff,
  formatBytes,
  getFileLanguage,
} from "../lib/projectRules";
import {
  buildExecutiveDossierMarkdown,
  computeProjectReadiness,
} from "../lib/readinessScore";
import { bundleHtmlPreview, bundleMarkdownPreview } from "../lib/previewBundler";
import {
  SYNTAX_TOKEN_CLASS,
  detectHighlightLanguage,
  tokenizeCode,
} from "../lib/syntaxHighlight";
import { FILE_STATUS_LABELS } from "./StatusText";
import { apiFetch, authorizedDownload } from "../lib/apiClient";
import { DEMO_BACKEND_REQUIRED_MESSAGE, IS_DEMO_ONLY } from "../lib/demoMode";

interface PreviewRuntimeError {
  source: string;
  message: string;
  line?: number;
  column?: number;
}

type PreviewViewport = "desktop" | "tablet" | "mobile";

const PREVIEW_VIEWPORTS: {
  id: PreviewViewport;
  label: string;
  maxWidthClass: string;
  hint: string;
}[] = [
  { id: "desktop", label: "Escritorio", maxWidthClass: "max-w-full", hint: "100%" },
  { id: "tablet", label: "Tablet", maxWidthClass: "max-w-[768px]", hint: "768px" },
  { id: "mobile", label: "Móvil", maxWidthClass: "max-w-[390px]", hint: "390px" },
];

interface FilesViewProps {
  activeJob: JobSummary | null;
  requestedFile?: { path: string; nonce: number } | null;
  onNewProject: () => void;
  onRetryFile: (jobId: string, filePath: string) => Promise<void>;
}

export function FilesView({
  activeJob,
  requestedFile = null,
  onNewProject,
  onRetryFile,
}: FilesViewProps) {
  const [files, setFiles] = useState<FileRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"code" | "diff" | "edit" | "preview">("code");
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [previewErrors, setPreviewErrors] = useState<PreviewRuntimeError[]>([]);
  const [previewViewport, setPreviewViewport] = useState<PreviewViewport>("desktop");
  const [previewFullscreen, setPreviewFullscreen] = useState(false);
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);
  const [pendingDiscardAction, setPendingDiscardAction] = useState<(() => void) | null>(null);
  const previewFrameRef = useRef<HTMLIFrameElement | null>(null);
  const printFrameRef = useRef<HTMLIFrameElement | null>(null);
  const handledRequestNonceRef = useRef<number | null>(null);

  const handleAuthorizedDownload = async (
    key: string,
    url: string,
    fallbackFilename: string
  ) => {
    if (IS_DEMO_ONLY) {
      setError(DEMO_BACKEND_REQUIRED_MESSAGE);
      return;
    }
    setError("");
    setDownloadingKey(key);
    try {
      await authorizedDownload(url, fallbackFilename);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo descargar el archivo."
      );
    } finally {
      setDownloadingKey((prev) => (prev === key ? null : prev));
    }
  };

  useEffect(() => {
    if (!activeJob) {
      setFiles([]);
      setSelectedPath(null);
      return;
    }
    if (IS_DEMO_ONLY) {
      setLoading(false);
      setFiles([]);
      setSelectedPath(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    apiFetch(
      `/api/jobs/${encodeURIComponent(activeJob.id)}/files`,
      undefined,
      { promptOnUnauthorized: true }
    )
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "No se pudieron cargar los archivos.");
        return data.files as FileRecord[];
      })
      .then((list) => {
        if (cancelled) return;
        setFiles(list);
        const requestedMatch =
          requestedFile &&
          handledRequestNonceRef.current !== requestedFile.nonce &&
          list.some((f) => f.path === requestedFile.path)
            ? requestedFile
            : null;
        const primaryHtml = activeJob.primaryDeliverable?.htmlPath;
        const hasPrimaryHtml = Boolean(
          primaryHtml && list.some((f) => f.path === primaryHtml)
        );
        if (requestedMatch) {
          handledRequestNonceRef.current = requestedMatch.nonce;
          setSelectedPath(requestedMatch.path);
          setViewMode(
            /\.(?:html?|md)$/i.test(requestedMatch.path) ? "preview" : "code"
          );
          return;
        }
        setSelectedPath((prev) => {
          if (prev && list.some((f) => f.path === prev)) return prev;
          if (hasPrimaryHtml && primaryHtml) {
            setViewMode("preview");
            return primaryHtml;
          }
          return list[0]?.path ?? null;
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Error al cargar archivos.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeJob?.id, activeJob?.updatedAt]);

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return files;
    return files.filter((f) => f.path.toLowerCase().includes(q));
  }, [files, search]);

  const selectedFile = files.find((f) => f.path === selectedPath) ?? null;

  useEffect(() => {
    if (selectedFile?.isText) {
      setDraft(selectedFile.content ?? "");
    }
    setSavedNotice(false);
    setPendingDiscardAction(null);
  }, [selectedFile?.path, selectedFile?.content]);

  const isDirty = Boolean(selectedFile?.isText) && draft !== (selectedFile?.content ?? "");

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isDirty]);

  const runWithUnsavedGuard = (action: () => void) => {
    if (!isDirty) {
      action();
      return;
    }
    setPendingDiscardAction(() => action);
  };

  const isPreviewablePath = (filePath: string) => /\.(?:html?|md)$/i.test(filePath);

  const handleSelectFile = (file: FileRecord) => {
    if (file.path === selectedPath) return;
    const nextMode: "code" | "diff" | "edit" | "preview" =
      viewMode === "preview" && file.isText && isPreviewablePath(file.path)
        ? "preview"
        : "code";
    runWithUnsavedGuard(() => {
      setSelectedPath(file.path);
      setViewMode(nextMode);
    });
  };

  const handleChangeViewMode = (mode: "code" | "diff" | "edit" | "preview") => {
    if (mode === viewMode) return;
    if (viewMode === "edit" && mode !== "edit") {
      runWithUnsavedGuard(() => setViewMode(mode));
      return;
    }
    setViewMode(mode);
  };

  const canDiff =
    selectedFile?.isText &&
    activeJob?.mode === "modify" &&
    selectedFile.originalContent !== undefined &&
    selectedFile.content !== selectedFile.originalContent;

  const isHtmlFile =
    Boolean(selectedFile?.isText) &&
    /\.html?$/i.test(selectedFile?.path ?? "");
  const isMarkdownFile =
    Boolean(selectedFile?.isText) &&
    /\.md$/i.test(selectedFile?.path ?? "");
  const canPreview = isHtmlFile || isMarkdownFile;

  useEffect(() => {
    setPreviewErrors([]);
  }, [selectedFile?.path, selectedFile?.content, viewMode]);

  useEffect(() => {
    if (!requestedFile || handledRequestNonceRef.current === requestedFile.nonce) return;
    if (files.length === 0) return;
    const match = files.find((f) => f.path === requestedFile.path);
    if (!match) return;
    handledRequestNonceRef.current = requestedFile.nonce;
    const nextMode: "code" | "diff" | "edit" | "preview" =
      match.isText && isPreviewablePath(match.path) ? "preview" : "code";
    if (match.path === selectedPath) {
      setViewMode(nextMode);
      return;
    }
    runWithUnsavedGuard(() => {
      setSelectedPath(match.path);
      setViewMode(nextMode);
    });
  }, [requestedFile, files, selectedPath, isDirty]);

  useEffect(() => {
    if (!previewFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setPreviewFullscreen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [previewFullscreen]);

  useEffect(() => {
    if (viewMode !== "preview" || !canPreview) {
      setPreviewFullscreen(false);
    }
  }, [viewMode, canPreview]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!previewFrameRef.current?.contentWindow) return;
      if (event.source !== previewFrameRef.current.contentWindow) return;
      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== "object" || data.type !== "vertice-preview-error") return;
      const message = typeof data.message === "string" ? data.message.slice(0, 400) : "Error de ejecución";
      const source = typeof data.source === "string" ? data.source.slice(0, 40) : "runtime";
      const line = typeof data.line === "number" ? data.line : undefined;
      const column = typeof data.column === "number" ? data.column : undefined;
      setPreviewErrors((prev) => {
        if (prev.length >= 20) return prev;
        if (prev.some((item) => item.message === message && item.line === line)) return prev;
        return [...prev, { source, message, line, column }];
      });
    };
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  const bundledPreviewHtml = useMemo(() => {
    if (!selectedFile?.isText || !canPreview) return "";
    if (isMarkdownFile) {
      return bundleMarkdownPreview(selectedFile.path, selectedFile.content ?? "");
    }
    return bundleHtmlPreview(selectedFile.path, files);
  }, [selectedFile, canPreview, isMarkdownFile, files]);

  const diffLines = useMemo(() => {
    if (!selectedFile || !canDiff) return [];
    return computeLineDiff(
      selectedFile.originalContent ?? "",
      selectedFile.content ?? ""
    );
  }, [selectedFile, canDiff]);

  const highlightLanguage = useMemo(
    () => detectHighlightLanguage(selectedFile?.path ?? ""),
    [selectedFile?.path]
  );

  const highlightedLines = useMemo(() => {
    if (!selectedFile?.isText) return [];
    return tokenizeCode(selectedFile.content ?? "", highlightLanguage);
  }, [selectedFile?.isText, selectedFile?.content, highlightLanguage]);

  const handleCopy = async () => {
    if (!selectedFile?.content) return;
    setError("");
    try {
      await navigator.clipboard.writeText(selectedFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("El portapapeles está bloqueado en este navegador. Selecciona el texto y copia con Ctrl+C.");
    }
  };

  const handleSave = async () => {
    if (!activeJob || !selectedFile) return;
    if (IS_DEMO_ONLY) {
      setError(DEMO_BACKEND_REQUIRED_MESSAGE);
      return;
    }
    setSaving(true);
    setError("");
    setSavedNotice(false);
    try {
      const res = await apiFetch(`/api/jobs/${encodeURIComponent(activeJob.id)}/files`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: selectedFile.path, content: draft }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "No se pudo guardar el archivo.");
      setFiles((prev) =>
        prev.map((f) => (f.path === selectedFile.path ? (data as FileRecord) : f))
      );
      setViewMode("code");
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al guardar.");
    } finally {
      setSaving(false);
    }
  };

  const handleRetrySelected = async () => {
    if (!activeJob || !selectedFile) return;
    setRetrying(true);
    setError("");
    try {
      await onRetryFile(activeJob.id, selectedFile.path);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo reintentar el archivo.");
    } finally {
      setRetrying(false);
    }
  };

  if (!activeJob) {
    return (
      <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-6 py-20 text-center">
        <FileCode2 className="mx-auto w-8 h-8 text-[#94A3B8]" aria-hidden="true" />
        <h2 className="mt-4 text-lg font-semibold text-[#0F172A]">
          No hay un proyecto seleccionado
        </h2>
        <p className="mt-1 text-sm text-[#64748B]">
          Crea un proyecto o selecciona uno del Historial para explorar su código.
        </p>
        <button
          type="button"
          onClick={onNewProject}
          className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-4 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] transition-colors"
        >
          <Plus className="w-4 h-4" aria-hidden="true" />
          Nuevo proyecto
        </button>
      </div>
    );
  }

  const codeLines = highlightedLines;
  const activeViewport =
    PREVIEW_VIEWPORTS.find((v) => v.id === previewViewport) ?? PREVIEW_VIEWPORTS[0];
  const readiness = computeProjectReadiness(activeJob);

  const handleExportDossier = () => {
    const markdown = buildExecutiveDossierMarkdown(activeJob);
    const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `informe-ejecucion-vertice-${activeJob.id}.md`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const primaryDeliverable = activeJob.primaryDeliverable;
  const hasHtmlDeliverable = Boolean(
    primaryDeliverable?.htmlPath &&
      files.some((f) => f.path === primaryDeliverable.htmlPath)
  );
  const hasMdDeliverable = Boolean(
    primaryDeliverable?.mdPath &&
      files.some((f) => f.path === primaryDeliverable.mdPath)
  );

  const printBundledHtml = (html: string) => {
    const frame = printFrameRef.current;
    if (!frame || !html) return;
    frame.onload = () => {
      try {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
      } catch {
        setError("Tu navegador bloqueó la ventana de impresión. Descarga el HTML A4 para imprimirlo.");
      }
    };
    frame.srcdoc = html;
  };

  const handlePrintDeliverable = () => {
    const targetPath = primaryDeliverable?.htmlPath ?? "documento.html";
    const htmlFile = files.find((f) => f.path === targetPath);
    if (!htmlFile?.content) return;
    printBundledHtml(bundleHtmlPreview(targetPath, files, { includeErrorBridge: false }));
  };

  const handlePrintSelected = () => {
    if (!selectedFile?.isText || !canPreview) return;
    const html = isMarkdownFile
      ? bundleMarkdownPreview(selectedFile.path, selectedFile.content ?? "", {
          includeErrorBridge: false,
        })
      : bundleHtmlPreview(selectedFile.path, files, {
          includeErrorBridge: false,
        });
    printBundledHtml(html);
  };

  const readinessBarColor =
    readiness.tone === "green"
      ? "bg-[#16A34A]"
      : readiness.tone === "red"
        ? "bg-[#DC2626]"
        : readiness.tone === "amber"
          ? "bg-[#D97706]"
          : "bg-[#1D4ED8]";

  const readinessTextColor =
    readiness.tone === "green"
      ? "text-[#15803D]"
      : readiness.tone === "red"
        ? "text-[#B91C1C]"
        : readiness.tone === "amber"
          ? "text-[#B45309]"
          : "text-[#1D4ED8]";

  return (
    <div className="space-y-5">
      <iframe
        ref={printFrameRef}
        title="Impresión editorial A4"
        sandbox="allow-same-origin allow-modals"
        referrerPolicy="no-referrer"
        className="pointer-events-none fixed -left-[9999px] top-0 h-[1px] w-[1px] opacity-0"
      />
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E2E8F0] pb-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            Archivos del proyecto
          </h1>
          <p className="mt-1 text-sm text-[#64748B] truncate tabular-nums">
            {activeJob.id} · {files.length} archivos · {activeJob.goal}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportDossier}
            title="Informe técnico del proceso en Vértice (no es el documento solicitado por el usuario)"
            className="inline-flex items-center gap-2 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] px-3.5 py-2 text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC] transition-colors whitespace-nowrap"
          >
            <FileText className="w-4 h-4 text-[#475569]" aria-hidden="true" />
            Informe de ejecución
          </button>
          {files.length > 0 && (
            <button
              type="button"
              disabled={IS_DEMO_ONLY || downloadingKey === "zip"}
              title={IS_DEMO_ONLY ? DEMO_BACKEND_REQUIRED_MESSAGE : undefined}
              onClick={() =>
                void handleAuthorizedDownload(
                  "zip",
                  `/api/jobs/${encodeURIComponent(activeJob.id)}/download`,
                  `vertice-${activeJob.id}.zip`
                )
              }
              className="inline-flex items-center gap-2 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] px-3.5 py-2 text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4 text-[#475569]" aria-hidden="true" />
              {downloadingKey === "zip" ? "Descargando…" : "Descargar ZIP"}
            </button>
          )}
        </div>
      </div>

      {/* Primary Deliverable Card — separated cleanly from Vértice's execution report */}
      {primaryDeliverable && (hasHtmlDeliverable || hasMdDeliverable) && (
        <section
          aria-label="Entregable principal"
          className="overflow-hidden rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] shadow-xs"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-l-4 border-[#1D4ED8] px-5 py-4">
            <div className="min-w-0 flex-1">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#1D4ED8]">
                Entregable principal
              </p>
              <h2 className="mt-1 font-display text-lg font-bold tracking-tight text-[#0F172A] truncate">
                {primaryDeliverable.title ?? activeJob.goal}
              </h2>
              <p className="mt-0.5 text-xs text-[#475569]">
                Documento editorial ensamblado por P1→P6, listo para lectura, Word o impresión A4 a PDF.
              </p>
            </div>

            {/* Primary action pair */}
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {hasHtmlDeliverable && (
                <button
                  type="button"
                  onClick={() => {
                    const targetPath = primaryDeliverable.htmlPath!;
                    if (targetPath === selectedPath && viewMode === "preview") return;
                    runWithUnsavedGuard(() => {
                      setSelectedPath(targetPath);
                      setViewMode("preview");
                    });
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  Previsualizar
                </button>
              )}
              {hasHtmlDeliverable && (
                <button
                  type="button"
                  onClick={handlePrintDeliverable}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E293B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F172A] whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  Imprimir / Guardar como PDF
                </button>
              )}
            </div>
          </div>

          {/* Secondary downloads row */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] bg-[#F8FAFC] px-5 py-2.5">
            <span className="font-mono text-[11px] font-medium uppercase tracking-wider text-[#64748B]">
              Descargas directas
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {hasMdDeliverable && (
                <button
                  type="button"
                  disabled={IS_DEMO_ONLY || downloadingKey === "docx"}
                  title={IS_DEMO_ONLY ? DEMO_BACKEND_REQUIRED_MESSAGE : undefined}
                  onClick={() =>
                    void handleAuthorizedDownload(
                      "docx",
                      `/api/jobs/${encodeURIComponent(activeJob.id)}/deliverable/docx`,
                      `documento-${activeJob.id}.docx`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#93C5FD] bg-[#EFF6FF] px-3 py-1.5 text-xs font-semibold text-[#1E3A8A] transition-colors hover:bg-[#DBEAFE] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  {downloadingKey === "docx" ? "Descargando…" : ".docx"}
                </button>
              )}
              {hasHtmlDeliverable && (
                <button
                  type="button"
                  disabled={IS_DEMO_ONLY || downloadingKey === "html"}
                  title={IS_DEMO_ONLY ? DEMO_BACKEND_REQUIRED_MESSAGE : undefined}
                  onClick={() =>
                    void handleAuthorizedDownload(
                      "html",
                      `/api/jobs/${encodeURIComponent(activeJob.id)}/deliverable/html?download=1`,
                      `documento-${activeJob.id}.html`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F1F5F9] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
                  {downloadingKey === "html" ? "Descargando…" : ".html A4"}
                </button>
              )}
              {hasMdDeliverable && (
                <button
                  type="button"
                  disabled={IS_DEMO_ONLY || downloadingKey === "md"}
                  title={IS_DEMO_ONLY ? DEMO_BACKEND_REQUIRED_MESSAGE : undefined}
                  onClick={() =>
                    void handleAuthorizedDownload(
                      "md",
                      `/api/jobs/${encodeURIComponent(activeJob.id)}/deliverable/md`,
                      `documento-${activeJob.id}.md`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#CBD5E1] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#0F172A] transition-colors hover:bg-[#F1F5F9] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
                  {downloadingKey === "md" ? "Descargando…" : ".md"}
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Compact launch readiness bar */}
      <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#64748B]">
              Índice de preparación
            </span>
            <span className={`font-mono text-sm font-bold tabular-nums ${readinessTextColor}`}>
              {readiness.score}/100
            </span>
          </div>
          <span className={`text-xs font-semibold ${readinessTextColor}`}>
            {readiness.grade}
          </span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#F1F5F9]">
          <div
            className={`h-full rounded-full transition-all duration-500 ${readinessBarColor}`}
            style={{ width: `${readiness.score}%` }}
          />
        </div>
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {readiness.items.map((item) => (
            <div key={item.id} className="text-[11px] text-[#475569]">
              <p className="font-semibold text-[#0F172A]">
                {item.passed ? "✓ " : "· "}
                {item.label}
              </p>
              <p className="mt-0.5 text-[#64748B] leading-snug">{item.detail}</p>
            </div>
          ))}
        </div>
      </div>

      {pendingDiscardAction && (
        <div
          role="alertdialog"
          aria-labelledby="unsaved-guard-title"
          aria-describedby="unsaved-guard-desc"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FCD34D] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E]"
        >
          <div className="min-w-0">
            <p id="unsaved-guard-title" className="font-semibold text-[#78350F]">
              Tienes cambios sin guardar
            </p>
            <p id="unsaved-guard-desc" className="mt-0.5 text-[#92400E]">
              ¿Deseas descartar los cambios en{" "}
              <span className="font-mono font-medium">{selectedFile?.path}</span> y continuar?
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPendingDiscardAction(null)}
              className="rounded-md border border-[#FCD34D] bg-[#FFFFFF] px-3 py-1.5 font-medium text-[#78350F] hover:bg-[#FEF3C7] whitespace-nowrap"
            >
              Seguir editando
            </button>
            <button
              type="button"
              onClick={() => {
                const action = pendingDiscardAction;
                setPendingDiscardAction(null);
                if (selectedFile?.isText) {
                  setDraft(selectedFile.content ?? "");
                }
                action();
              }}
              className="rounded-md bg-[#B45309] px-3 py-1.5 font-medium text-white hover:bg-[#92400E] whitespace-nowrap"
            >
              Descartar cambios
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]">
          {error}
        </div>
      )}

      {files.length === 0 && !loading ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] px-6 py-16 text-center">
          <p className="text-sm font-medium text-[#0F172A]">
            Los archivos aparecerán cuando Planificación sea aprobada.
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            Vuelve a la pestaña Estudio para revisar o aprobar el plan.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] lg:grid-cols-[290px_1fr]">
          {/* File tree sidebar */}
          <div className="border-b border-[#E2E8F0] lg:border-b-0 lg:border-r">
            <div className="border-b border-[#E2E8F0] p-3">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-2.5 top-2.5 w-3.5 h-3.5 text-[#94A3B8]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filtrar archivos..."
                  aria-label="Filtrar archivos"
                  className="w-full rounded-md border border-[#E2E8F0] bg-[#F8FAFC] py-1.5 pl-8 pr-2.5 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus:bg-[#FFFFFF] focus:outline-none"
                />
              </div>
            </div>
            <ul className="max-h-72 overflow-y-auto divide-y divide-[#F1F5F9] lg:max-h-[620px]">
              {filteredFiles.map((file) => {
                const selected = file.path === selectedPath;
                return (
                  <li key={file.path}>
                    <button
                      type="button"
                      onClick={() => handleSelectFile(file)}
                      className={`w-full px-4 py-2.5 text-left transition-colors ${
                        selected
                          ? "bg-[#EFF6FF] text-[#0F172A]"
                          : "hover:bg-[#F8FAFC] text-[#334155]"
                      }`}
                    >
                      <p className="font-mono text-xs font-medium truncate">
                        {file.path}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#64748B] tabular-nums">
                        {FILE_STATUS_LABELS[file.status]} · {formatBytes(file.size)}
                        {file.changed ? " · modificado" : ""}
                      </p>
                    </button>
                  </li>
                );
              })}
              {filteredFiles.length === 0 && (
                <li className="px-4 py-6 text-xs text-[#64748B] text-center">
                  Sin coincidencias.
                </li>
              )}
            </ul>
          </div>

          {/* Code / Diff viewer */}
          <div className="min-w-0 flex flex-col">
            {selectedFile ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-4 py-3 bg-[#F8FAFC]">
                  <div className="min-w-0">
                    <p className="font-mono text-xs font-semibold text-[#0F172A] truncate">
                      {selectedFile.path}
                    </p>
                    <p className="text-[11px] text-[#64748B] tabular-nums">
                      {getFileLanguage(selectedFile.path)} · {formatBytes(selectedFile.size)} ·{" "}
                      {codeLines.length} líneas
                      {selectedFile.autoRepaired ? " · auto-corregido" : ""}
                      {savedNotice ? " · guardado" : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {selectedFile.isText && (
                      <div className="inline-flex rounded-md bg-[#E2E8F0]/70 p-0.5">
                        <button
                          type="button"
                          onClick={() => handleChangeViewMode("code")}
                          className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                            viewMode === "code"
                              ? "bg-[#FFFFFF] text-[#0F172A]"
                              : "text-[#64748B] hover:text-[#0F172A]"
                          }`}
                        >
                          Código
                        </button>
                        {canDiff && (
                          <button
                            type="button"
                            onClick={() => handleChangeViewMode("diff")}
                            className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                              viewMode === "diff"
                                ? "bg-[#FFFFFF] text-[#0F172A]"
                                : "text-[#64748B] hover:text-[#0F172A]"
                            }`}
                          >
                            Cambios
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleChangeViewMode("edit")}
                          className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                            viewMode === "edit"
                              ? "bg-[#FFFFFF] text-[#0F172A]"
                              : "text-[#64748B] hover:text-[#0F172A]"
                          }`}
                        >
                          Editar
                        </button>
                        {canPreview && (
                          <button
                            type="button"
                            onClick={() => handleChangeViewMode("preview")}
                            className={`rounded px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
                              viewMode === "preview"
                                ? "bg-[#FFFFFF] text-[#1D4ED8]"
                                : "text-[#64748B] hover:text-[#0F172A]"
                            }`}
                          >
                            Vista previa
                          </button>
                        )}
                      </div>
                    )}
                    {selectedFile.status === "error" && (
                      <button
                        type="button"
                        disabled={retrying}
                        onClick={handleRetrySelected}
                        className="rounded-md bg-[#1D4ED8] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50 whitespace-nowrap"
                      >
                        {retrying ? "Reintentando..." : "Reintentar"}
                      </button>
                    )}
                    {viewMode === "edit" && selectedFile.isText && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleSave}
                        className="rounded-md bg-[#1D4ED8] px-3 py-1 text-xs font-medium text-white hover:bg-[#1E40AF] disabled:opacity-50 whitespace-nowrap"
                      >
                        {saving ? "Guardando..." : "Guardar"}
                      </button>
                    )}
                    {selectedFile.isText && canPreview && viewMode === "preview" && (
                      <button
                        type="button"
                        onClick={handlePrintSelected}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] whitespace-nowrap"
                      >
                        <Printer className="w-3.5 h-3.5 text-[#475569]" aria-hidden="true" />
                        Imprimir / Guardar PDF
                      </button>
                    )}
                    {selectedFile.isText && viewMode !== "edit" && (
                      <button
                        type="button"
                        onClick={handleCopy}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] whitespace-nowrap"
                      >
                        {copied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#15803D]" aria-hidden="true" />
                            Copiado
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            Copiar
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {!selectedFile.isText ? (
                  <div className="p-10 text-center text-sm text-[#64748B]">
                    Archivo binario ({selectedFile.mediaType}) conservado intacto para descarga ZIP.
                  </div>
                ) : viewMode === "preview" && canPreview ? (
                  <div className="flex flex-col">
                    {/* Preview viewport & fullscreen toolbar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 sm:px-4">
                      <div
                        role="group"
                        aria-label="Ancho de vista previa"
                        className="inline-flex items-center rounded-md bg-[#F1F5F9] p-0.5"
                      >
                        {PREVIEW_VIEWPORTS.map((vp) => {
                          const active = previewViewport === vp.id;
                          const Icon =
                            vp.id === "desktop"
                              ? Monitor
                              : vp.id === "tablet"
                                ? Tablet
                                : Smartphone;
                          return (
                            <button
                              key={vp.id}
                              type="button"
                              onClick={() => setPreviewViewport(vp.id)}
                              aria-pressed={active}
                              title={`${vp.label} (${vp.hint})`}
                              className={`inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                active
                                  ? "bg-[#FFFFFF] text-[#0F172A] shadow-xs"
                                  : "text-[#64748B] hover:text-[#0F172A]"
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span className="hidden sm:inline">{vp.label}</span>
                              <span className="font-mono text-[10px] text-[#94A3B8] hidden md:inline">
                                {vp.hint}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => setPreviewFullscreen(true)}
                        aria-label="Abrir vista previa en pantalla completa"
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#0F172A] hover:bg-[#F8FAFC] transition-colors whitespace-nowrap"
                      >
                        <Maximize2 className="w-3.5 h-3.5 text-[#475569]" aria-hidden="true" />
                        <span>Pantalla completa</span>
                      </button>
                    </div>

                    {previewErrors.length > 0 && (
                      <div
                        role="alert"
                        className="flex items-start justify-between gap-3 border-b border-[#FECACA] bg-[#FEF2F2] px-4 py-2 text-xs text-[#991B1B]"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-semibold">
                            Errores en tiempo de ejecución detectados ({previewErrors.length})
                          </p>
                          <ul className="space-y-0.5 font-mono text-[11px]">
                            {previewErrors.slice(0, 4).map((item, idx) => (
                              <li key={`${item.source}-${idx}`} className="truncate">
                                [{item.source}] {item.message}
                                {item.line ? ` (lín. ${item.line})` : ""}
                              </li>
                            ))}
                          </ul>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPreviewErrors([])}
                          className="shrink-0 rounded px-2 py-0.5 text-[11px] font-medium hover:bg-[#FEE2E2]"
                        >
                          Limpiar
                        </button>
                      </div>
                    )}
                    <div className="bg-[#E2E8F0]/55 p-3 sm:p-4">
                      <div
                        className={`mx-auto w-full transition-[max-width] duration-200 overflow-hidden rounded-lg border border-[#CBD5E1]/80 bg-[#FFFFFF] shadow-[0_12px_32px_-12px_rgba(15,23,42,0.18)] ${activeViewport.maxWidthClass}`}
                      >
                        <iframe
                          ref={!previewFullscreen ? previewFrameRef : undefined}
                          title={`Vista previa de ${selectedFile.path}`}
                          sandbox="allow-scripts"
                          referrerPolicy="no-referrer"
                          srcDoc={bundledPreviewHtml}
                          className="h-[620px] w-full bg-[#FFFFFF] border-0 block"
                        />
                      </div>
                    </div>
                  </div>
                ) : viewMode === "edit" ? (
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    aria-label={`Editar ${selectedFile.path}`}
                    spellCheck={false}
                    className="min-h-[480px] max-h-[620px] w-full flex-1 resize-y bg-[#0F172A] p-4 font-mono text-xs leading-relaxed text-[#E2E8F0] focus:outline-none"
                  />
                ) : viewMode === "diff" && canDiff ? (
                  <div className="max-h-[620px] overflow-auto bg-[#0F172A] font-mono text-xs leading-relaxed text-[#E2E8F0]">
                    {diffLines.map((line, i) => (
                      <div
                        key={i}
                        className={`flex px-4 py-0.5 whitespace-pre ${
                          line.type === "added"
                            ? "bg-[#15803D]/25 text-[#DCFCE7]"
                            : line.type === "removed"
                              ? "bg-[#B91C1C]/25 text-[#FEE2E2]"
                              : "text-[#CBD5E1]"
                        }`}
                      >
                        <span className="w-10 shrink-0 select-none text-right pr-3 text-[#64748B] tabular-nums">
                          {line.oldLine ?? ""}
                        </span>
                        <span className="w-10 shrink-0 select-none text-right pr-3 text-[#64748B] tabular-nums">
                          {line.newLine ?? ""}
                        </span>
                        <span className="w-4 shrink-0 select-none">
                          {line.type === "added" ? "+" : line.type === "removed" ? "-" : " "}
                        </span>
                        <span>{line.text}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="max-h-[620px] overflow-auto bg-[#0F172A] font-mono text-xs leading-relaxed text-[#E2E8F0] py-3">
                    {highlightedLines.map((tokens, idx) => (
                      <div key={idx} className="flex px-4 hover:bg-[#1E293B]/60">
                        <span className="w-10 shrink-0 select-none pr-4 text-right text-[#64748B] tabular-nums">
                          {idx + 1}
                        </span>
                        <span className="whitespace-pre">
                          {tokens.length === 0
                            ? " "
                            : tokens.map((token, tIdx) => (
                                <span key={tIdx} className={SYNTAX_TOKEN_CLASS[token.type]}>
                                  {token.value}
                                </span>
                              ))}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="p-10 text-center text-sm text-[#64748B]">
                Selecciona un archivo de la lista.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Fullscreen preview modal overlay (closed via button or Escape) */}
      {previewFullscreen && selectedFile && canPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Vista previa a pantalla completa de ${selectedFile.path}`}
          className="fixed inset-0 z-50 flex flex-col bg-[#0F172A]/85 p-3 sm:p-5 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewFullscreen(false);
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-xl border border-b-0 border-[#CBD5E1] bg-[#FFFFFF] px-4 py-2.5">
            <div className="min-w-0 flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#1D4ED8] shrink-0" aria-hidden="true" />
              <span className="font-mono text-xs font-semibold text-[#0F172A] truncate">
                {selectedFile.path}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Ancho de vista previa en pantalla completa"
                className="inline-flex items-center rounded-md bg-[#F1F5F9] p-0.5"
              >
                {PREVIEW_VIEWPORTS.map((vp) => {
                  const active = previewViewport === vp.id;
                  const Icon =
                    vp.id === "desktop"
                      ? Monitor
                      : vp.id === "tablet"
                        ? Tablet
                        : Smartphone;
                  return (
                    <button
                      key={vp.id}
                      type="button"
                      onClick={() => setPreviewViewport(vp.id)}
                      aria-pressed={active}
                      className={`inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                        active
                          ? "bg-[#FFFFFF] text-[#0F172A] shadow-xs"
                          : "text-[#64748B] hover:text-[#0F172A]"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className="hidden sm:inline">{vp.label}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handlePrintSelected}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-medium text-[#0F172A] hover:bg-[#F8FAFC] whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5 text-[#475569]" aria-hidden="true" />
                <span className="hidden sm:inline">PDF</span>
              </button>

              <button
                type="button"
                onClick={() => setPreviewFullscreen(false)}
                aria-label="Cerrar pantalla completa"
                className="inline-flex items-center gap-1 rounded-md bg-[#0F172A] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#1E293B] whitespace-nowrap"
              >
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Salir</span>
                <X className="w-3.5 h-3.5 sm:hidden" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto rounded-b-xl border border-[#CBD5E1] bg-[#E2E8F0] p-3 sm:p-5">
            <div
              className={`mx-auto h-full w-full transition-[max-width] duration-200 overflow-hidden rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] shadow-xl ${activeViewport.maxWidthClass}`}
            >
              <iframe
                ref={previewFullscreen ? previewFrameRef : undefined}
                title={`Vista previa completa de ${selectedFile.path}`}
                sandbox="allow-scripts"
                referrerPolicy="no-referrer"
                srcDoc={bundledPreviewHtml}
                className="h-full min-h-[75vh] w-full bg-[#FFFFFF] border-0 block"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
