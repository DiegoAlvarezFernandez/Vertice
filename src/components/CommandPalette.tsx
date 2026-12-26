import { useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  Compass,
  FileCode2,
  FileText,
  FolderCode,
  FolderKanban,
  History,
  Layers,
  List,
  Play,
  Plus,
  Search,
  Users,
} from "lucide-react";
import type {
  FloorDefinition,
  JobStatus,
  JobSummary,
  ViewId,
  WorkflowStageId,
} from "../types";

export interface PaletteCommand {
  id: string;
  group: "Acciones" | "Plantas (P1–P6)" | "Archivos del proyecto" | "Historial";
  label: string;
  hint: string;
  shortcut?: string;
  icon:
    | "plus"
    | "play"
    | "guide"
    | "building"
    | "list"
    | "agents"
    | "files"
    | "history"
    | "dossier"
    | "floor"
    | "file"
    | "job";
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  hasActiveJob: boolean;
  jobs: JobSummary[];
  activeJob: JobSummary | null;
  floors: FloorDefinition[];
  onClose: () => void;
  onNewProject: () => void;
  onStartDemo: () => void;
  onOpenGuide: () => void;
  onNavigate: (view: ViewId) => void;
  onDisplayMode: (mode: "building" | "list") => void;
  onExportDossier: () => void;
  onInspectFloor: (floor: number, stageId?: WorkflowStageId) => void;
  onOpenJob: (jobId: string) => void;
  onOpenFile: (filePath: string) => void;
}

const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  queued: "En cola",
  running: "En curso",
  waiting_review: "En revisión",
  completed: "Completado",
  completed_with_errors: "Con incidencias",
  cancelled: "Detenido",
};

function CommandIcon({ name }: { name: PaletteCommand["icon"] }) {
  const cls = "w-4 h-4 shrink-0 text-[#475569]";
  switch (name) {
    case "plus": return <Plus className={cls} aria-hidden="true" />;
    case "play": return <Play className={cls} aria-hidden="true" />;
    case "guide": return <Compass className={cls} aria-hidden="true" />;
    case "building": return <Building2 className={cls} aria-hidden="true" />;
    case "list": return <List className={cls} aria-hidden="true" />;
    case "agents": return <Users className={cls} aria-hidden="true" />;
    case "files": return <FolderCode className={cls} aria-hidden="true" />;
    case "history": return <History className={cls} aria-hidden="true" />;
    case "dossier": return <FileText className={cls} aria-hidden="true" />;
    case "floor": return <Layers className="w-4 h-4 shrink-0 text-[#1D4ED8]" aria-hidden="true" />;
    case "file": return <FileCode2 className="w-4 h-4 shrink-0 text-[#475569]" aria-hidden="true" />;
    case "job": return <FolderKanban className="w-4 h-4 shrink-0 text-[#0F172A]" aria-hidden="true" />;
  }
}

export function CommandPalette({
  open,
  hasActiveJob,
  jobs,
  activeJob,
  floors,
  onClose,
  onNewProject,
  onStartDemo,
  onOpenGuide,
  onNavigate,
  onDisplayMode,
  onExportDossier,
  onInspectFloor,
  onOpenJob,
  onOpenFile,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);

  const allItems = useMemo<PaletteCommand[]>(() => {
    const actions: PaletteCommand[] = [
      {
        id: "new-project",
        group: "Acciones",
        label: "Crear nuevo proyecto",
        hint: "Inicia el flujo P1 → P6 desde cero o con archivos",
        icon: "plus",
        onSelect: onNewProject,
      },
      {
        id: "demo",
        group: "Acciones",
        label: "Probar recorrido interactivo",
        hint: "Simula las 6 plantas y el ascensor sin clave API",
        icon: "play",
        onSelect: onStartDemo,
      },
      {
        id: "guide",
        group: "Acciones",
        label: "Abrir guía del director técnico",
        hint: "Repasa paso a paso qué hace cada planta",
        shortcut: "?",
        icon: "guide",
        onSelect: onOpenGuide,
      },
      {
        id: "view-building",
        group: "Acciones",
        label: "Ver modo Edificio",
        hint: "Torre interactiva con paisaje y trabajadores",
        shortcut: "B",
        icon: "building",
        onSelect: () => {
          onNavigate("studio");
          onDisplayMode("building");
        },
      },
      {
        id: "view-list",
        group: "Acciones",
        label: "Ver modo Lista",
        hint: "Resumen compacto por plantas P6 → P1",
        shortcut: "L",
        icon: "list",
        onSelect: () => {
          onNavigate("studio");
          onDisplayMode("list");
        },
      },
      {
        id: "nav-agents",
        group: "Acciones",
        label: "Ir a Agentes",
        hint: "Consulta los 12 especialistas asignados",
        icon: "agents",
        onSelect: () => onNavigate("agents"),
      },
      {
        id: "nav-files",
        group: "Acciones",
        label: "Ir a Archivos",
        hint: "Código, vista previa HTML, diff y descarga ZIP",
        icon: "files",
        onSelect: () => onNavigate("files"),
      },
      {
        id: "nav-history",
        group: "Acciones",
        label: "Ir a Historial",
        hint: "Proyectos ejecutados, tokens e índice de preparación",
        icon: "history",
        onSelect: () => onNavigate("history"),
      },
    ];
    if (hasActiveJob) {
      actions.splice(1, 0, {
        id: "export-dossier",
        group: "Acciones",
        label: "Informe de ejecución (.md)",
        hint: "Reporte técnico del proceso en Vértice (no es el documento pedido)",
        icon: "dossier",
        onSelect: onExportDossier,
      });
    }

    const floorItems: PaletteCommand[] = [...floors]
      .sort((a, b) => a.id - b.id)
      .map((floor) => ({
        id: `floor-${floor.id}`,
        group: "Plantas (P1–P6)",
        label: `P${floor.id} · ${floor.name}`,
        hint: activeJob
          ? `${floor.subtitle} · abrir inspector`
          : `${floor.subtitle} · ir a la planta`,
        shortcut: `P${floor.id}`,
        icon: "floor",
        onSelect: () => onInspectFloor(floor.id, floor.stageId),
      }));

    const fileItems: PaletteCommand[] = activeJob
      ? activeJob.files.map((file) => ({
          id: `file-${activeJob.id}-${file.path}`,
          group: "Archivos del proyecto",
          label: file.path,
          hint: file.purpose || `Abrir en Archivos (${activeJob.id})`,
          icon: "file",
          onSelect: () => onOpenFile(file.path),
        }))
      : [];

    const jobItems: PaletteCommand[] = jobs.map((job) => ({
      id: `job-${job.id}`,
      group: "Historial",
      label: job.goal || job.id,
      hint: `${JOB_STATUS_LABELS[job.status]} · ${job.files.length} archivos · ${job.id}`,
      icon: "job",
      onSelect: () => onOpenJob(job.id),
    }));

    return [...actions, ...floorItems, ...fileItems, ...jobItems];
  }, [
    activeJob,
    floors,
    hasActiveJob,
    jobs,
    onDisplayMode,
    onExportDossier,
    onInspectFloor,
    onNavigate,
    onNewProject,
    onOpenFile,
    onOpenGuide,
    onOpenJob,
    onStartDemo,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Keep default palette scannable while exposing quick jumps to floors, files & recent jobs
      const out: PaletteCommand[] = [];
      let fileCount = 0;
      let jobCount = 0;
      for (const item of allItems) {
        if (item.group === "Archivos del proyecto") {
          if (fileCount >= 6) continue;
          fileCount++;
        } else if (item.group === "Historial") {
          if (jobCount >= 5) continue;
          jobCount++;
        }
        out.push(item);
      }
      return out;
    }
    return allItems.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.hint.toLowerCase().includes(q) ||
        cmd.group.toLowerCase().includes(q) ||
        (cmd.shortcut?.toLowerCase().includes(q) ?? false)
    );
  }, [allItems, query]);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === "Enter") {
        e.preventDefault();
        const chosen = filtered[activeIndex];
        if (chosen) {
          chosen.onSelect();
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, filtered, onClose, open]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Paleta de comandos de Vértice"
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#0F172A]/40 px-4 pt-[10vh] backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-[#CBD5E1] bg-[#FFFFFF] shadow-2xl vt-popover-in">
        <div className="flex items-center gap-3 border-b border-[#E2E8F0] px-4 py-3">
          <Search className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar acciones, plantas P1–P6, proyectos o archivos..."
            aria-label="Buscar comando, planta, proyecto o archivo"
            className="w-full bg-transparent text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none"
          />
          <kbd className="hidden sm:inline rounded border border-[#E2E8F0] bg-[#F8FAFC] px-1.5 py-0.5 font-mono text-[10px] text-[#64748B]">
            Esc
          </kbd>
        </div>

        <ul className="max-h-96 overflow-y-auto py-1.5" role="listbox">
          {filtered.map((cmd, idx) => {
            const active = idx === activeIndex;
            const prevGroup = idx > 0 ? filtered[idx - 1].group : null;
            const showHeader = cmd.group !== prevGroup;
            return (
              <li
                key={cmd.id}
                ref={(el) => {
                  optionRefs.current[idx] = el;
                }}
                role="option"
                aria-selected={active}
              >
                {showHeader && (
                  <p className="px-4 pt-2.5 pb-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#94A3B8]">
                    {cmd.group}
                  </p>
                )}
                <button
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    cmd.onSelect();
                    onClose();
                  }}
                  className={`flex w-full items-center gap-3 px-4 py-2 text-left transition-colors ${
                    active ? "bg-[#EFF6FF]" : "hover:bg-[#F8FAFC]"
                  }`}
                >
                  <CommandIcon name={cmd.icon} />
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm font-medium text-[#0F172A] truncate ${
                        cmd.icon === "file" ? "font-mono text-xs" : ""
                      }`}
                    >
                      {cmd.label}
                    </p>
                    <p className="text-xs text-[#64748B] truncate">{cmd.hint}</p>
                  </div>
                  {cmd.shortcut && (
                    <kbd className="rounded border border-[#E2E8F0] bg-[#FFFFFF] px-1.5 py-0.5 font-mono text-[10px] text-[#64748B] shrink-0">
                      {cmd.shortcut}
                    </kbd>
                  )}
                </button>
              </li>
            );
          })}
          {filtered.length === 0 && (
            <li className="px-4 py-8 text-center text-xs text-[#64748B]">
              No se encontraron resultados para «{query}».
            </li>
          )}
        </ul>

        <div className="flex items-center justify-between border-t border-[#F1F5F9] bg-[#F8FAFC] px-4 py-2 text-[11px] text-[#64748B]">
          <span>Navega con ↑↓ y pulsa Enter</span>
          <span className="font-mono">Ctrl / ⌘ + K</span>
        </div>
      </div>
    </div>
  );
}
