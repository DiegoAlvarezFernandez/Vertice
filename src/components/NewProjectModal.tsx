import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Code2,
  FileText,
  FolderOpen,
  Gamepad2,
  Loader2,
  RotateCcw,
  Sparkles,
  Terminal,
  Upload,
  X,
} from "lucide-react";
import type { ProjectType, UploadFilePayload } from "../types";
import { PROJECT_TYPE_OPTIONS } from "../lib/buildingSimulation";
import { apiFetch } from "../lib/apiClient";
import { DEMO_BACKEND_REQUIRED_MESSAGE, IS_DEMO_ONLY } from "../lib/demoMode";
import {
  MAX_GOAL_CHARS,
  formatBytes,
  validateUploadBatch,
} from "../lib/projectRules";
import {
  filterAndDedupeFiles,
  getRelativePath,
  readFilesToPayloads,
} from "../lib/fileUpload";

interface NewProjectModalProps {
  open: boolean;
  initialGoal?: string;
  onClose: () => void;
  onSubmit: (
    goal: string,
    files: UploadFilePayload[],
    projectType: ProjectType,
    maxTokensBudget?: number
  ) => Promise<void>;
}

const PROJECT_TYPE_META: Record<
  ProjectType,
  { icon: typeof Code2; description: string }
> = {
  software: {
    icon: Code2,
    description: "Código modular + auditoría P6.",
  },
  document: {
    icon: FileText,
    description: "Flujo editorial P1→P6 (.docx, HTML, .md).",
  },
  game: {
    icon: Gamepad2,
    description: "Canvas interactivo autocontenido.",
  },
  script: {
    icon: Terminal,
    description: "Utilidad lista para ejecutar.",
  },
};

const STARTER_GOALS: Record<ProjectType, { title: string; goal: string }[]> = {
  software: [
    {
      title: "Panel SaaS B2B",
      goal: "Crea un panel SaaS B2B responsive en HTML, CSS y JS con métricas KPI, tabla filtrable, estado vacío y menú lateral limpio",
    },
    {
      title: "API REST de tareas",
      goal: "Crea una API REST de tareas en TypeScript con validación de datos, manejo de errores y README",
    },
    {
      title: "Landing de lanzamiento",
      goal: "Construye una landing de producto minimalista y responsive con propuesta de valor, precios, FAQ y formulario de lista de espera",
    },
  ],
  document: [
    {
      title: "Pitch deck ejecutivo",
      goal: "Redacta un documento HTML profesional tipo dossier de inversión con problema, solución, modelo de negocio, hoja de ruta y métricas",
    },
    {
      title: "Propuesta técnica",
      goal: "Redacta una propuesta técnica HTML con alcance, arquitectura, hitos, riesgos y calendario de entrega",
    },
    {
      title: "Manual de producto",
      goal: "Crea una guía completa en Markdown y HTML limpio para onboarding de clientes SaaS con preguntas frecuentes",
    },
  ],
  game: [
    {
      title: "Arcade esquivar bloques",
      goal: "Crea un juego 2D jugable en index.html con Canvas, teclado/táctil, puntuación, vidas, dificultad progresiva y botón de reiniciar",
    },
    {
      title: "Puzzle de memoria",
      goal: "Desarrolla un juego de memoria visual en index.html con animaciones suaves, niveles, cronómetro y mejor puntuación",
    },
    {
      title: "Runner orbital 2D",
      goal: "Crea un runner minimalista en index.html con Canvas, física suave, récords locales en localStorage y reinicio instantáneo",
    },
  ],
  script: [
    {
      title: "Analizador de CSV",
      goal: "Desarrolla una utilidad CLI en Python para analizar y resumir archivos CSV con pruebas unitarias",
    },
    {
      title: "Organizador de archivos",
      goal: "Crea un script en Node.js con modo simulación (--dry-run) para clasificar archivos por extensión y fecha",
    },
    {
      title: "Auditor de enlaces",
      goal: "Escribe un script en Node.js que escanee archivos HTML/Markdown en busca de enlaces rotos y genere un informe JSON",
    },
  ],
};

export function NewProjectModal({
  open,
  initialGoal = "",
  onClose,
  onSubmit,
}: NewProjectModalProps) {
  const [projectType, setProjectType] = useState<ProjectType>("software");
  const [goal, setGoal] = useState(initialGoal);
  const [files, setFiles] = useState<File[]>([]);
  const [ignoredCount, setIgnoredCount] = useState(0);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [budgetInput, setBudgetInput] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [refining, setRefining] = useState(false);
  const [previousGoal, setPreviousGoal] = useState<string | null>(null);
  const [missingInfo, setMissingInfo] = useState<string[]>([]);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setGoal(initialGoal);
      setPreviousGoal(null);
      setMissingInfo([]);
      setRefining(false);
      setError("");
    }
  }, [open, initialGoal]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const appendFiles = (list: FileList | null) => {
    if (!list) return;
    const merged = [...files, ...Array.from(list)];
    const { accepted, ignoredCount: ignored } = filterAndDedupeFiles(merged);
    setFiles(accepted);
    setIgnoredCount(ignored);
    setError("");
  };

  const totalSize = files.reduce((sum, f) => sum + f.size, 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (IS_DEMO_ONLY) {
      setError(DEMO_BACKEND_REQUIRED_MESSAGE);
      return;
    }

    const descriptors = files.map((f) => ({
      path: getRelativePath(f),
      size: f.size,
    }));
    const check = validateUploadBatch(goal, descriptors);
    if (!check.ok) {
      setError(check.error);
      return;
    }

    let parsedBudget: number | undefined;
    const trimmedBudget = budgetInput.trim();
    if (trimmedBudget !== "") {
      const numeric = Number(trimmedBudget);
      if (!Number.isFinite(numeric) || numeric <= 0) {
        setError("El límite de tokens debe ser un número entero mayor que 0.");
        return;
      }
      parsedBudget = Math.round(numeric);
    }

    setSubmitting(true);
    try {
      const payloads = await readFilesToPayloads(files);
      await onSubmit(goal.trim(), payloads, projectType, parsedBudget);
      setGoal("");
      setFiles([]);
      setIgnoredCount(0);
      setBudgetInput("");
      setPreviousGoal(null);
      setMissingInfo([]);
      setAdvancedOpen(false);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo iniciar el proyecto."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefineGoal = async () => {
    if (IS_DEMO_ONLY) {
      setError(DEMO_BACKEND_REQUIRED_MESSAGE);
      return;
    }
    const trimmed = goal.trim();
    if (trimmed.length < 8) {
      setError("Escribe una idea breve (mínimo 8 caracteres) para poder mejorarla.");
      return;
    }
    setError("");
    setRefining(true);
    try {
      const res = await apiFetch("/api/projects/refine-goal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal: trimmed, projectType }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        refinedGoal?: string;
        missingInfo?: string[];
        error?: string;
      };
      if (!res.ok || !data.refinedGoal) {
        throw new Error(data.error || "No se pudo mejorar el encargo.");
      }
      setPreviousGoal(goal);
      setGoal(data.refinedGoal);
      setMissingInfo(Array.isArray(data.missingInfo) ? data.missingInfo : []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "No se pudo mejorar el encargo."
      );
    } finally {
      setRefining(false);
    }
  };

  const handleRevertGoal = () => {
    if (previousGoal === null) return;
    setGoal(previousGoal);
    setPreviousGoal(null);
    setMissingInfo([]);
    if (error) setError("");
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/45 p-3 sm:p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-project-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] shadow-xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#E2E8F0] bg-[#FFFFFF] px-5 py-3.5 sm:px-6">
          <h2
            id="new-project-title"
            className="font-display text-lg font-bold text-[#0F172A]"
          >
            Nuevo proyecto
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Cerrar ventana"
            className="rounded-lg p-1.5 text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5 sm:px-6 sm:py-4">
          {IS_DEMO_ONLY && (
            <p
              role="note"
              className="rounded-lg border border-[#CBD5E1] bg-[#F1F5F9] px-3 py-2 text-xs text-[#334155]"
            >
              {DEMO_BACKEND_REQUIRED_MESSAGE} Puedes explorar el edificio y «Probar recorrido» sin backend.
            </p>
          )}
          <div>
            <p className="mb-2 text-xs font-medium text-[#475569]">
              ¿Qué tipo de entrega necesitas?
            </p>
            <div
              role="group"
              aria-label="Tipo de proyecto"
              className="grid grid-cols-1 gap-2 sm:grid-cols-2"
            >
              {PROJECT_TYPE_OPTIONS.map((opt) => {
                const selected = projectType === opt.id;
                const meta = PROJECT_TYPE_META[opt.id];
                const Icon = meta.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setProjectType(opt.id)}
                    aria-pressed={selected}
                    className={`flex items-start gap-3 rounded-xl border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
                      selected
                        ? "border-[#1D4ED8] bg-[#EFF6FF] text-[#1E3A8A]"
                        : "border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] hover:border-[#CBD5E1] hover:bg-[#F8FAFC]"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                        selected
                          ? "bg-[#1D4ED8] text-white"
                          : "bg-[#F1F5F9] text-[#475569]"
                      }`}
                    >
                      <Icon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block text-xs font-semibold ${
                          selected ? "text-[#1E3A8A]" : "text-[#0F172A]"
                        }`}
                      >
                        {opt.label}
                      </span>
                      <span
                        className={`mt-0.5 block text-[11px] leading-snug ${
                          selected ? "text-[#1E40AF]" : "text-[#475569]"
                        }`}
                      >
                        {meta.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
              <label
                htmlFor="project-goal"
                className="text-sm font-medium text-[#0F172A]"
              >
                ¿Qué quieres construir o mejorar?
              </label>
              <div className="flex items-center gap-2.5">
                {previousGoal !== null && (
                  <button
                    type="button"
                    onClick={handleRevertGoal}
                    disabled={submitting || refining}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    Volver atrás
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRefineGoal}
                  disabled={IS_DEMO_ONLY || submitting || refining || goal.trim().length < 8}
                  title={IS_DEMO_ONLY ? DEMO_BACKEND_REQUIRED_MESSAGE : undefined}
                  className="inline-flex items-center gap-1 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[11px] font-medium text-[#1D4ED8] hover:border-[#93C5FD] hover:bg-[#EFF6FF] transition-colors disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                >
                  {refining ? (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                  )}
                  {refining ? "Mejorando..." : "Mejorar encargo"}
                </button>
                <span className="font-mono text-xs text-[#64748B] tabular-nums">
                  {goal.length}/{MAX_GOAL_CHARS}
                </span>
              </div>
            </div>
            <textarea
              id="project-goal"
              rows={previousGoal !== null ? 6 : 3}
              value={goal}
              onChange={(e) => {
                setGoal(e.target.value);
                if (error) setError("");
              }}
              placeholder={
                projectType === "game"
                  ? "Ej.: crea un juego 2D retro de naves espaciales en index.html con Canvas, vidas y récord."
                  : projectType === "document"
                    ? "Ej.: redacta un informe ejecutivo en HTML con portada, índice y conclusiones claras."
                    : projectType === "script"
                      ? "Ej.: crea un script en Python para limpiar y resumir archivos CSV."
                      : "Ej.: crea una API REST con Express y TypeScript, incluyendo validación y documentación."
              }
              maxLength={MAX_GOAL_CHARS}
              className="w-full resize-y rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus:bg-[#FFFFFF] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
            />
            {previousGoal !== null && (
              <p className="mt-1.5 text-[11px] leading-relaxed text-[#475569]">
                Propuesta estructurada lista para editar.
                {missingInfo.length > 0
                  ? ` Por confirmar: ${missingInfo.join(" · ")}.`
                  : ""}
              </p>
            )}
            {!goal.trim() && (
              <div className="mt-2.5 space-y-1.5">
                <p className="text-[11px] font-medium text-[#475569]">
                  Plantillas rápidas
                </p>
                <div className="flex flex-wrap gap-2">
                  {STARTER_GOALS[projectType].map((preset) => (
                    <button
                      key={preset.title}
                      type="button"
                      onClick={() => setGoal(preset.goal)}
                      className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-1.5 text-left text-xs font-medium text-[#334155] transition-colors hover:border-[#93C5FD] hover:bg-[#EFF6FF] hover:text-[#1E3A8A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                    >
                      {preset.title}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <p className="text-sm font-medium text-[#0F172A]">
              Archivos base{" "}
              <span className="font-normal text-[#64748B]">(opcional)</span>
            </p>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3 text-xs font-medium text-[#334155] hover:border-[#1D4ED8] hover:text-[#1D4ED8] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                Adjuntar archivos
              </button>
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-3 text-xs font-medium text-[#334155] hover:border-[#1D4ED8] hover:text-[#1D4ED8] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
              >
                <FolderOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
                Adjuntar carpeta
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                appendFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              className="hidden"
              {...({ webkitdirectory: "" } as React.InputHTMLAttributes<HTMLInputElement>)}
              onChange={(e) => {
                appendFiles(e.target.files);
                e.target.value = "";
              }}
            />

            {files.length > 0 && (
              <div className="flex items-center justify-between text-xs text-[#475569] tabular-nums">
                <span>
                  {files.length} {files.length === 1 ? "archivo" : "archivos"} ·{" "}
                  {formatBytes(totalSize)}
                  {ignoredCount > 0 ? ` · ${ignoredCount} omitidos` : ""}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFiles([]);
                    setIgnoredCount(0);
                  }}
                  className="font-medium text-[#B91C1C] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B91C1C]"
                >
                  Quitar todos
                </button>
              </div>
            )}
            <p className="text-[11px] text-[#64748B]">
              Se excluyen carpetas como node_modules, .git y .venv, además de archivos .env o claves privadas.
            </p>
          </div>

          {/* Collapsible advanced options (closed by default) */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC]/70">
            <button
              type="button"
              onClick={() => setAdvancedOpen((prev) => !prev)}
              aria-expanded={advancedOpen}
              aria-controls="new-project-advanced"
              className="flex w-full items-center justify-between px-4 py-2.5 text-xs font-medium text-[#334155] transition-colors hover:text-[#0F172A] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#1D4ED8] rounded-xl"
            >
              <span>Opciones avanzadas</span>
              <ChevronDown
                className={`w-4 h-4 text-[#64748B] transition-transform duration-150 ${
                  advancedOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>
            {advancedOpen && (
              <div
                id="new-project-advanced"
                className="border-t border-[#E2E8F0] px-4 py-3.5 space-y-1.5"
              >
                <label
                  htmlFor="max-tokens-budget"
                  className="block text-xs font-medium text-[#0F172A]"
                >
                  Límite de tokens (presupuesto)
                </label>
                <input
                  id="max-tokens-budget"
                  type="number"
                  min={1}
                  step={1000}
                  inputMode="numeric"
                  value={budgetInput}
                  onChange={(e) => {
                    setBudgetInput(e.target.value);
                    if (error) setError("");
                  }}
                  placeholder="Sin límite (ej. 120000)"
                  className="w-full rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3 py-2 font-mono text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1D4ED8]"
                />
                <p className="text-[11px] text-[#64748B]">
                  Opcional. Avisa al 80 % y pausa la ejecución al alcanzar el 100 % sin perder archivos.
                </p>
              </div>
            )}
          </div>

          {error && (
            <p
              className="rounded-lg bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]"
              role="alert"
            >
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-3.5">
            <p className="font-mono text-[11px] text-[#64748B]">
              Flujo P1 Planificación → P6 Entrega
            </p>
            <div className="flex items-center gap-2.5 ml-auto">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-4 py-2 text-sm font-medium text-[#334155] hover:bg-[#F8FAFC] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={IS_DEMO_ONLY || submitting}
                title={IS_DEMO_ONLY ? DEMO_BACKEND_REQUIRED_MESSAGE : undefined}
                className="inline-flex items-center gap-2 rounded-lg bg-[#1D4ED8] px-5 py-2 text-sm font-medium text-white hover:bg-[#1E40AF] transition-colors disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                {files.length > 0 ? "Iniciar con archivos" : "Iniciar proyecto"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
