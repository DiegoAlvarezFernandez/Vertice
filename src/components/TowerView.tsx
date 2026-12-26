import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Check,
  Compass,
  FastForward,
  Gauge,
  List,
  Pause,
  Play,
  RotateCcw,
  WifiOff,
} from "lucide-react";
import type {
  AgentInfo,
  ElevatorTrip,
  FloorSignal,
  FloorWorkState,
  JobSummary,
  TokenUsage,
  WorkflowStageId,
} from "../types";
import { FLOOR_DEFINITIONS, resolveElevatorFloor } from "../lib/projectRules";
import {
  type BuildingSimulationState,
  getCompletedFloorCount,
  resolveFloorStatus,
} from "../lib/buildingSimulation";
import type { LiveSkyState } from "../lib/buildingPhysics";
import {
  estimateReferenceCostUsd,
  formatTokenCount,
  formatUsdEstimate,
} from "../lib/tokenMetrics";
import { AnimatedCounter } from "./AnimatedCounter";
import { getSpecialistInitials } from "./StatusText";
import { VerticeLogoMark } from "./VerticeLogo";
import {
  CenteredElevatorShaft,
  DetailedOfficeRoom,
  ElevatorPulleyHouse,
  ScenicLandscapeBackdrop,
  getWorkerStyle,
} from "./OfficeIllustrations";

interface TowerViewProps {
  agents: AgentInfo[];
  activeJob: JobSummary | null;
  simulation: BuildingSimulationState;
  elevatorTrip: ElevatorTrip | null;
  highlightFloor: number | null;
  skyState: LiveSkyState;
  tokenUsage: TokenUsage;
  tokenSource: "real" | "demo";
  autoTourRunning: boolean;
  displayMode: "building" | "list";
  providerReady?: boolean;
  connectionState?: "connected" | "reconnecting" | "offline";
  onDisplayModeChange: (mode: "building" | "list") => void;
  onReplayGuide: () => void;
  onStartSimulation: () => void;
  onResetSimulation: () => void;
  onToggleAutoTour: () => void;
  onFloorSignal: (floor: number, signal: FloorSignal, note?: string) => void;
  onInspectFloor: (floor: number, stageId?: WorkflowStageId) => void;
}

const FLOOR_STATUS_META: Record<
  FloorWorkState,
  { label: string; colorClass: string; nightColorClass: string }
> = {
  idle: { label: "En espera", colorClass: "text-[#64748B]", nightColorClass: "text-[#94A3B8]" },
  working: { label: "Trabajando", colorClass: "text-[#1D4ED8]", nightColorClass: "text-[#93C5FD]" },
  waiting: { label: "Recibiendo", colorClass: "text-[#1D4ED8]", nightColorClass: "text-[#93C5FD]" },
  error: { label: "Error", colorClass: "text-[#B91C1C]", nightColorClass: "text-[#FCA5A5]" },
  review: { label: "Revisión", colorClass: "text-[#B45309]", nightColorClass: "text-[#FCD34D]" },
  approved: { label: "Aprobada", colorClass: "text-[#15803D]", nightColorClass: "text-[#86EFAC]" },
};

function TokenUsageControl({
  usage,
  source,
  nightChrome = false,
}: {
  usage: TokenUsage;
  source: "real" | "demo";
  nightChrome?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onEsc);
    };
  }, [open]);

  const refCost = estimateReferenceCostUsd(usage);

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={`Tokens usados: ${formatTokenCount(usage.totalTokens)}${source === "demo" ? " (demo)" : ""}`}
        title="Ver desglose de tokens usados"
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
          nightChrome
            ? open
              ? "border-[#60A5FA] bg-[#1E3A8A]/50 text-[#F8FAFC]"
              : "border-[#334155] bg-[#111927] text-[#E2E8F0] hover:bg-[#1E293B]"
            : open
              ? "border-[#1D4ED8] bg-[#EFF6FF] text-[#1E3A8A]"
              : "border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] hover:bg-[#F8FAFC]"
        }`}
      >
        <Gauge
          className={`w-3.5 h-3.5 shrink-0 ${nightChrome ? "text-[#60A5FA]" : "text-[#1D4ED8]"}`}
          aria-hidden="true"
        />
        <AnimatedCounter
          value={usage.totalTokens}
          className={`font-mono font-semibold ${nightChrome ? "text-[#F8FAFC]" : "text-[#0F172A]"}`}
        />
        <span className={`hidden sm:inline ${nightChrome ? "text-[#94A3B8]" : "text-[#64748B]"}`}>
          tok{source === "demo" ? " · demo" : ""}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Desglose de tokens"
          className="absolute right-0 top-full z-30 mt-2 w-72 rounded-xl border border-[#CBD5E1] bg-[#FFFFFF] p-4 shadow-xl vt-popover-in"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#E2E8F0] pb-2.5">
            <h3 className="text-xs font-bold text-[#0F172A]">
              Consumo de tokens
            </h3>
            <span
              className={`text-[10px] font-semibold uppercase tracking-wider ${
                source === "demo" ? "text-[#B45309]" : "text-[#15803D]"
              }`}
            >
              {source === "demo" ? "Demo" : usage.estimated ? "Estimado" : "Real"}
            </span>
          </div>

          <dl className="mt-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <dt className="text-[#64748B]">Entrada</dt>
              <dd className="font-mono font-medium text-[#0F172A] tabular-nums">
                {formatTokenCount(usage.inputTokens)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[#64748B]">Salida</dt>
              <dd className="font-mono font-medium text-[#0F172A] tabular-nums">
                {formatTokenCount(usage.outputTokens)}
              </dd>
            </div>
            <div className="flex items-center justify-between border-t border-[#F1F5F9] pt-2">
              <dt className="font-semibold text-[#0F172A]">Total</dt>
              <dd className="font-mono font-bold text-[#1D4ED8] tabular-nums">
                {formatTokenCount(usage.totalTokens)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[#64748B]">Solicitudes</dt>
              <dd className="font-mono text-[#334155] tabular-nums">
                {usage.requests}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-[#64748B]">Referencia aprox.</dt>
              <dd className="font-mono text-[#334155] tabular-nums">
                {formatUsdEstimate(refCost)}
              </dd>
            </div>
          </dl>

          <p className="mt-3 rounded-lg bg-[#F8FAFC] px-2.5 py-2 text-[10px] leading-relaxed text-[#64748B]">
            {source === "demo"
              ? "Contador simulado del recorrido interactivo. No altera tus métricas reales."
              : "Conteo acumulado de los proyectos ejecutados en el servidor de Vértice."}
          </p>
        </div>
      )}
    </div>
  );
}

function TrafficLightControls({
  floorId,
  activeSignal,
  compact = false,
  onSignal,
}: {
  floorId: number;
  activeSignal: FloorSignal | null;
  compact?: boolean;
  onSignal: (floor: number, signal: FloorSignal, note?: string) => void;
}) {
  const [noteOpenFor, setNoteOpenFor] = useState<"red" | "yellow" | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteError, setNoteError] = useState("");

  const handleClick = (signal: FloorSignal) => {
    if (signal === "green") {
      setNoteOpenFor(null);
      setNoteDraft("");
      setNoteError("");
      onSignal(floorId, "green");
      return;
    }
    setNoteError("");
    setNoteOpenFor(signal);
  };

  const handleCancelNote = () => {
    setNoteOpenFor(null);
    setNoteDraft("");
    setNoteError("");
  };

  const handleSaveNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteOpenFor) return;
    const clean = noteDraft.trim();
    if (noteOpenFor === "yellow" && !clean) {
      setNoteError("Indica qué necesita revisión.");
      return;
    }
    onSignal(floorId, noteOpenFor, clean || undefined);
    setNoteOpenFor(null);
    setNoteDraft("");
    setNoteError("");
  };

  return (
    <div className="shrink-0">
      <div
        role="group"
        aria-label={`Controles de planta ${floorId}`}
        className="inline-flex items-center gap-1 rounded-md bg-[#F1F5F9] p-0.5 border border-[#E2E8F0]"
      >
        <button
          type="button"
          onClick={() => handleClick("red")}
          aria-pressed={activeSignal === "red"}
          aria-label={`Planta ${floorId}: marcar error`}
          title="Error en el desarrollo de esta planta"
          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#DC2626] ${
            activeSignal === "red"
              ? "bg-[#DC2626] text-white"
              : "text-[#991B1B] hover:bg-[#FEE2E2]"
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${
              activeSignal === "red" ? "bg-white" : "bg-[#DC2626]"
            }`}
          />
          {!compact && <span className="hidden sm:inline">Error</span>}
        </button>

        <button
          type="button"
          onClick={() => handleClick("yellow")}
          aria-pressed={activeSignal === "yellow"}
          aria-label={`Planta ${floorId}: pedir revisión`}
          title="Necesita revisión antes de subir"
          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#D97706] ${
            activeSignal === "yellow"
              ? "bg-[#D97706] text-white"
              : "text-[#92400E] hover:bg-[#FEF3C7]"
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${
              activeSignal === "yellow" ? "bg-white" : "bg-[#D97706]"
            }`}
          />
          {!compact && <span className="hidden sm:inline">Revisar</span>}
        </button>

        <button
          type="button"
          onClick={() => handleClick("green")}
          aria-pressed={activeSignal === "green"}
          aria-label={`Planta ${floorId}: ${floorId === 6 ? "aprobar entrega" : "pasar a la siguiente planta"}`}
          title={
            floorId === 6
              ? "Aprobar y finalizar entrega"
              : `Aprobar y subir a planta ${floorId + 1}`
          }
          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#16A34A] ${
            activeSignal === "green"
              ? "bg-[#16A34A] text-white"
              : "text-[#166534] hover:bg-[#DCFCE7]"
          }`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${
              activeSignal === "green" ? "bg-white" : "bg-[#16A34A]"
            }`}
          />
          {!compact && (
            <span className="hidden sm:inline">
              {floorId === 6 ? "Finalizar" : "Avanzar"}
            </span>
          )}
        </button>
      </div>

      {noteOpenFor && (
        <form
          onSubmit={handleSaveNote}
          className="mt-1 space-y-1 rounded-md border border-[#CBD5E1] bg-[#FFFFFF] px-2 py-1.5 shadow-xs"
        >
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              autoFocus
              value={noteDraft}
              onChange={(e) => {
                setNoteDraft(e.target.value);
                if (noteError) setNoteError("");
              }}
              placeholder={
                noteOpenFor === "red"
                  ? "Describe el error (opcional)..."
                  : "¿Qué necesita revisión? (obligatorio)"
              }
              aria-label={`Nota para planta ${floorId}`}
              className="min-w-0 flex-1 bg-transparent text-[11px] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleCancelNote}
              className="rounded px-1.5 py-0.5 text-[10px] font-medium text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] whitespace-nowrap"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className={`rounded px-2 py-0.5 text-[10px] font-medium text-white whitespace-nowrap ${
                noteOpenFor === "red"
                  ? "bg-[#DC2626] hover:bg-[#B91C1C]"
                  : "bg-[#D97706] hover:bg-[#B45309]"
              }`}
            >
              Confirmar
            </button>
          </div>
          {noteError && (
            <p role="alert" className="text-[10px] font-medium text-[#B91C1C]">
              {noteError}
            </p>
          )}
        </form>
      )}
    </div>
  );
}

export function TowerView({
  agents,
  activeJob,
  simulation,
  elevatorTrip,
  highlightFloor,
  skyState,
  tokenUsage,
  tokenSource,
  autoTourRunning,
  displayMode,
  providerReady = true,
  connectionState = "connected",
  onDisplayModeChange,
  onReplayGuide,
  onStartSimulation,
  onResetSimulation,
  onToggleAutoTour,
  onFloorSignal,
  onInspectFloor,
}: TowerViewProps) {
  const [mobileAgentSlots, setMobileAgentSlots] = useState<Record<number, 0 | 1>>({});
  const activeAgents = agents.filter(
    (a) => a.state === "Working" || a.state === "Handoff"
  );

  const controlsActive =
    simulation.active ||
    (activeJob !== null && activeJob.status !== "cancelled");

  const completedFloors = getCompletedFloorCount(simulation, activeJob, agents);
  const allComplete =
    simulation.completed || activeJob?.status === "completed";

  const elevatorFloor = elevatorTrip
    ? elevatorTrip.phase === "riding_up" || elevatorTrip.phase === "delivering"
      ? elevatorTrip.toFloor
      : elevatorTrip.fromFloor
    : highlightFloor !== null
      ? highlightFloor
      : simulation.active
        ? simulation.currentFloor
        : resolveElevatorFloor(
            activeAgents.map((a) => a.floor),
            activeJob?.pendingStage ?? null
          );

  const pulleySpinning =
    elevatorTrip?.phase === "riding_up" || elevatorTrip?.phase === "returning_down";

  const isNight = skyState.isNight;
  const nightChrome = displayMode === "building" && isNight;

  return (
    <section
      aria-label="Edificio interactivo Vértice"
      className={`mx-auto flex w-full max-w-[1220px] flex-col rounded-xl border shadow-xs overflow-hidden transition-colors duration-1000 ${
        nightChrome
          ? "border-[#1E293B] bg-[#070C18]"
          : "border-[#E2E8F0] bg-[#FFFFFF]"
      }`}
    >
      {/* Clean focused building toolbar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2.5 border-b px-4 py-1.5 sm:px-5 transition-colors duration-1000 ${
          nightChrome
            ? "border-[#1E293B] bg-[#0B1220]"
            : "border-[#E2E8F0] bg-[#FFFFFF]"
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <h1
            className={`font-display text-base font-bold whitespace-nowrap transition-colors duration-1000 ${
              nightChrome ? "text-[#F8FAFC]" : "text-[#0F172A]"
            }`}
          >
            Edificio Vértice
          </h1>
          <span
            className={`hidden md:inline text-xs tabular-nums whitespace-nowrap transition-colors duration-1000 ${
              nightChrome ? "text-[#94A3B8]" : "text-[#64748B]"
            }`}
          >
            {completedFloors}/6 plantas completadas
            {simulation.active ? " · Recorrido interactivo" : ""}
            {!simulation.active && activeJob ? ` · ${activeJob.files.length} archivos` : ""}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Live token counter with clean popover */}
          <TokenUsageControl usage={tokenUsage} source={tokenSource} nightChrome={nightChrome} />

          {/* Building vs List toggle */}
          <div
            role="group"
            aria-label="Modo de visualización del edificio"
            className={`inline-flex items-center rounded-lg p-0.5 transition-colors duration-1000 ${
              nightChrome ? "bg-[#111927]" : "bg-[#F1F5F9]"
            }`}
          >
            <button
              type="button"
              onClick={() => onDisplayModeChange("building")}
              aria-pressed={displayMode === "building"}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                displayMode === "building"
                  ? nightChrome
                    ? "bg-[#1E293B] text-[#F8FAFC] shadow-xs"
                    : "bg-[#FFFFFF] text-[#0F172A] shadow-xs"
                  : nightChrome
                    ? "text-[#94A3B8] hover:text-[#F8FAFC]"
                    : "text-[#64748B] hover:text-[#0F172A]"
              }`}
            >
              <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
              Edificio
            </button>
            <button
              type="button"
              onClick={() => onDisplayModeChange("list")}
              aria-pressed={displayMode === "list"}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                displayMode === "list"
                  ? "bg-[#FFFFFF] text-[#0F172A] shadow-xs"
                  : nightChrome
                    ? "text-[#94A3B8] hover:text-[#F8FAFC]"
                    : "text-[#64748B] hover:text-[#0F172A]"
              }`}
            >
              <List className="w-3.5 h-3.5" aria-hidden="true" />
              Lista
            </button>
          </div>

          {/* Interactive walkthrough demo & auto-tour toggle */}
          {simulation.active ? (
            <>
              {!simulation.completed && (
                <button
                  type="button"
                  onClick={onToggleAutoTour}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    autoTourRunning
                      ? "border-[#1D4ED8] bg-[#1D4ED8] text-white"
                      : nightChrome
                        ? "border-[#3B82F6]/50 bg-[#1E3A8A]/40 text-[#BFDBFE] hover:bg-[#1E3A8A]/60"
                        : "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE]"
                  }`}
                >
                  {autoTourRunning ? (
                    <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <FastForward className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span className="hidden sm:inline">
                    {autoTourRunning ? "Pausar" : "Auto"}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={onResetSimulation}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  nightChrome
                    ? "border-[#334155] bg-[#111927] text-[#E2E8F0] hover:bg-[#1E293B]"
                    : "border-[#CBD5E1] bg-[#FFFFFF] text-[#334155] hover:bg-[#F8FAFC]"
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reiniciar
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onStartSimulation}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                nightChrome
                  ? "border-[#3B82F6]/50 bg-[#1E3A8A]/40 text-[#BFDBFE] hover:bg-[#1E3A8A]/60"
                  : "border-[#BFDBFE] bg-[#EFF6FF] text-[#1D4ED8] hover:bg-[#DBEAFE]"
              }`}
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              Probar recorrido
            </button>
          )}

          {/* Replay Technical Director guide */}
          <button
            type="button"
            onClick={onReplayGuide}
            aria-label="Abrir guía del director técnico"
            title="Abrir guía del director técnico (?)"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] ${
              nightChrome
                ? "border-[#334155] bg-[#111927] text-[#CBD5E1] hover:bg-[#1E293B] hover:text-[#F8FAFC]"
                : "border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC]"
            }`}
          >
            <Compass className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Guía</span>
          </button>
        </div>
      </div>

      {/* Minimalist honest notice strip — visible ONLY when Gemini key is absent or connection drops */}
      {(!providerReady || connectionState !== "connected") && (
        <div
          role={connectionState === "offline" ? "alert" : "status"}
          className={`flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-b px-4 py-1.5 text-[11px] font-medium ${
            connectionState === "offline"
              ? "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
              : "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
          }`}
        >
          {connectionState === "offline" && (
            <span className="inline-flex items-center gap-1.5">
              <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Sin conexión
            </span>
          )}
          {connectionState === "reconnecting" && (
            <span className="inline-flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Reconectando…
            </span>
          )}
          {!providerReady && (
            <span className="inline-flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Sin clave Gemini · solo demo
            </span>
          )}
        </div>
      )}

      {displayMode === "building" ? (
        /* Continuous real-time sky/hills/cityscape framing the realistic cutaway tower */
        <div className="relative px-2.5 pt-1.5 pb-2.5 sm:px-6 sm:pt-2 sm:pb-3 md:px-10">
          <ScenicLandscapeBackdrop skyState={skyState} />

          <div className="relative z-10 mx-auto max-w-[1040px]">
            {/* Unified flush architectural roofline cornice (all 3 columns share exact h-8 height) */}
            <div className="grid grid-cols-[64px_1fr] md:grid-cols-[1fr_80px_1fr] items-stretch">
              {/* Left roof wing */}
              <div className="hidden md:flex h-8 items-center justify-start rounded-tl-lg border-t-2 border-l-2 border-[#1E293B] bg-[#0F172A] px-3.5 text-white">
                <VerticeLogoMark size={16} tone="light" />
                <span className="ml-2 font-display text-[11px] font-bold tracking-[0.22em] text-[#F8FAFC]">
                  VÉRTICE
                </span>
                {(activeAgents.length > 0 || simulation.active) && !allComplete && (
                  <span
                    className="ml-2.5 h-2 w-2 rounded-full bg-[#60A5FA] animate-live-signal shrink-0"
                    aria-label="Trabajo en curso"
                  />
                )}
              </div>

              {/* Centered elevator traction pulley bay — 100% flush with cornice */}
              <div className="h-8">
                <ElevatorPulleyHouse spinning={pulleySpinning} />
              </div>

              {/* Right roof wing */}
              <div className="flex h-8 items-center justify-between md:justify-end gap-3 rounded-tr-lg border-t-2 border-r-2 border-[#1E293B] bg-[#0F172A] px-3.5 text-white">
                <div className="flex md:hidden items-center gap-2 min-w-0">
                  <VerticeLogoMark size={16} tone="light" />
                  <span className="font-display text-[11px] font-bold tracking-[0.2em]">
                    VÉRTICE
                  </span>
                </div>
                {elevatorTrip && (
                  <span className="hidden sm:inline text-[11px] text-[#CBD5E1] tabular-nums truncate">
                    {elevatorTrip.phase === "returning_down"
                      ? `Regresando a P${elevatorTrip.fromFloor}`
                      : `Llevando carpeta a P${elevatorTrip.toFloor}`}
                  </span>
                )}
                {allComplete ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4ADE80] whitespace-nowrap">
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Listo
                  </span>
                ) : (
                  <span className="font-mono text-[10px] tracking-wider text-[#94A3B8] tabular-nums whitespace-nowrap">
                    {completedFloors}/6 · P1→P6
                  </span>
                )}
              </div>
            </div>

            {/* Main architectural tower structure with centered elevator core on desktop */}
            <div
              className={`overflow-hidden rounded-b-lg border-2 shadow-2xl transition-colors ${
                allComplete
                  ? "border-[#15803D] vt-building-complete"
                  : isNight
                    ? "border-[#334155]"
                    : "border-[#1E293B]"
              } ${isNight ? "bg-[#0F172A]" : "bg-[#FFFFFF]"}`}
            >
              {/* Desktop 3-column architectural layout: [Left Rooms] [Centered Elevator Core] [Right Rooms] */}
              <div className="hidden md:grid md:grid-cols-[1fr_80px_1fr]">
                {/* Left tower wing (Agent A on each floor P6 -> P1) */}
                <div className={`divide-y ${isNight ? "divide-[#334155]" : "divide-[#CBD5E1]"}`}>
                  {FLOOR_DEFINITIONS.map((floor) => {
                    const floorAgents = agents.filter((a) => a.floor === floor.id);
                    const leftAgent = floorAgents[0];
                    const resolved = resolveFloorStatus(floor.id, simulation, activeJob, agents);
                    const isHighlighted = highlightFloor === floor.id;
                    const isCourierOrigin =
                      elevatorTrip !== null && elevatorTrip.fromFloor === floor.id;
                    const isCourierTarget =
                      elevatorTrip !== null &&
                      elevatorTrip.phase === "delivering" &&
                      elevatorTrip.toFloor === floor.id;

                    return (
                      <div
                        key={`L-${floor.id}`}
                        data-floor-id={floor.id}
                        data-floor-state={resolved.workState}
                        className={`px-2.5 py-0.5 [@media(min-height:860px)]:py-1 transition-colors ${
                          isHighlighted
                            ? isNight ? "bg-[#1E3A8A]/40" : "bg-[#EFF6FF]"
                            : resolved.workState === "error"
                              ? isNight ? "bg-[#7F1D1D]/25" : "bg-[#FEF2F2]/60"
                              : resolved.workState === "approved"
                                ? isNight ? "bg-[#14532D]/22" : "bg-[#F0FDF4]/50"
                                : isNight ? "bg-[#0F172A]" : "bg-[#FFFFFF]"
                        }`}
                      >
                        <div className="mb-px flex min-h-[18px] items-center justify-between gap-3 min-w-0">
                          <div className="flex items-baseline gap-2 min-w-0">
                            <span
                              className={`font-mono text-[11px] font-bold tabular-nums shrink-0 ${
                                isNight ? "text-[#93C5FD]" : "text-[#475569]"
                              }`}
                            >
                              P{floor.id}
                            </span>
                            <button
                              type="button"
                              onClick={() => onInspectFloor(floor.id, floor.stageId)}
                              className={`text-left text-xs font-semibold hover:text-[#1D4ED8] transition-colors truncate ${
                                isNight ? "text-[#F8FAFC]" : "text-[#0F172A]"
                              }`}
                            >
                              {floor.name}
                            </button>
                          </div>
                          <span className={`hidden lg:inline pr-1.5 text-[10px] shrink truncate ${isNight ? "text-[#94A3B8]" : "text-[#64748B]"}`}>
                            {floor.subtitle}
                          </span>
                        </div>

                        {leftAgent && (
                          <DetailedOfficeRoom
                            agent={leftAgent}
                            floorId={floor.id}
                            styleIndex={floor.id * 2}
                            slot={0}
                            floorWorkState={resolved.workState}
                            courierOut={isCourierOrigin}
                            receivingHandoff={isCourierTarget}
                            skyState={skyState}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Centered high-detail cable-driven glass elevator shaft */}
                <CenteredElevatorShaft
                  elevatorFloor={elevatorFloor}
                  elevatorTrip={elevatorTrip}
                  hasActiveWork={activeAgents.length > 0 || simulation.active}
                  skyState={skyState}
                  isNight={isNight}
                />

                {/* Right tower wing (Agent B + status/traffic-light controls on each floor P6 -> P1) */}
                <div className={`divide-y ${isNight ? "divide-[#334155]" : "divide-[#CBD5E1]"}`}>
                  {FLOOR_DEFINITIONS.map((floor) => {
                    const floorAgents = agents.filter((a) => a.floor === floor.id);
                    const rightAgent = floorAgents[1] ?? floorAgents[0];
                    const resolved = resolveFloorStatus(floor.id, simulation, activeJob, agents);
                    const isHighlighted = highlightFloor === floor.id;
                    const statusMeta = FLOOR_STATUS_META[resolved.workState];
                    const isCourierTarget =
                      elevatorTrip !== null &&
                      elevatorTrip.phase === "delivering" &&
                      elevatorTrip.toFloor === floor.id;

                    return (
                      <div
                        key={`R-${floor.id}`}
                        className={`px-2.5 py-0.5 [@media(min-height:860px)]:py-1 transition-colors ${
                          isHighlighted
                            ? isNight ? "bg-[#1E3A8A]/40" : "bg-[#EFF6FF]"
                            : resolved.workState === "error"
                              ? isNight ? "bg-[#7F1D1D]/25" : "bg-[#FEF2F2]/60"
                              : resolved.workState === "approved"
                                ? isNight ? "bg-[#14532D]/22" : "bg-[#F0FDF4]/50"
                                : isNight ? "bg-[#0F172A]" : "bg-[#FFFFFF]"
                        }`}
                      >
                        <div className="mb-px flex min-h-[18px] items-center justify-end gap-2 min-w-0">
                          {controlsActive ? (
                            <div className="flex w-full items-center justify-between gap-2 min-w-0">
                              <span
                                className={`text-[10px] font-medium whitespace-nowrap truncate ${
                                  isNight ? statusMeta.nightColorClass : statusMeta.colorClass
                                }`}
                              >
                                {resolved.note && (resolved.workState === "error" || resolved.workState === "review")
                                  ? resolved.note
                                  : statusMeta.label}
                              </span>
                              <TrafficLightControls
                                floorId={floor.id}
                                activeSignal={resolved.signal}
                                onSignal={onFloorSignal}
                              />
                            </div>
                          ) : (
                            <span
                              className={`text-[10px] font-medium whitespace-nowrap ${
                                isNight ? statusMeta.nightColorClass : statusMeta.colorClass
                              }`}
                            >
                              {statusMeta.label}
                            </span>
                          )}
                        </div>

                        {rightAgent && (
                          <DetailedOfficeRoom
                            agent={rightAgent}
                            floorId={floor.id}
                            styleIndex={floor.id * 2 + 1}
                            slot={1}
                            floorWorkState={resolved.workState}
                            courierOut={false}
                            receivingHandoff={isCourierTarget}
                            skyState={skyState}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Mobile responsive layout: [Left Elevator Shaft] [Stacked Offices P6 -> P1] */}
              <div className="grid grid-cols-[64px_1fr] md:hidden">
                <CenteredElevatorShaft
                  elevatorFloor={elevatorFloor}
                  elevatorTrip={elevatorTrip}
                  hasActiveWork={activeAgents.length > 0 || simulation.active}
                  skyState={skyState}
                  isNight={isNight}
                />

                <div className={`divide-y-2 ${isNight ? "divide-[#334155]" : "divide-[#CBD5E1]"}`}>
                  {FLOOR_DEFINITIONS.map((floor) => {
                    const floorAgents = agents.filter((a) => a.floor === floor.id);
                    const hasPair = floorAgents.length > 1;
                    const activeSlot: 0 | 1 = hasPair ? (mobileAgentSlots[floor.id] ?? 0) : 0;
                    const activeAgent = floorAgents[activeSlot] ?? floorAgents[0];
                    const resolved = resolveFloorStatus(floor.id, simulation, activeJob, agents);
                    const isHighlighted = highlightFloor === floor.id;
                    const isCourierOrigin =
                      activeSlot === 0 &&
                      elevatorTrip !== null &&
                      elevatorTrip.fromFloor === floor.id;
                    const isCourierTarget =
                      elevatorTrip !== null &&
                      elevatorTrip.phase === "delivering" &&
                      elevatorTrip.toFloor === floor.id;

                    return (
                      <div
                        key={`M-${floor.id}`}
                        className={`px-2.5 py-2 transition-colors ${
                          isHighlighted
                            ? isNight ? "bg-[#1E3A8A]/40" : "bg-[#EFF6FF]"
                            : resolved.workState === "error"
                              ? isNight ? "bg-[#7F1D1D]/25" : "bg-[#FEF2F2]/60"
                              : resolved.workState === "approved"
                                ? isNight ? "bg-[#14532D]/22" : "bg-[#F0FDF4]/50"
                                : isNight ? "bg-[#0F172A]" : "bg-[#FFFFFF]"
                        }`}
                      >
                        <div className="mb-1.5 flex items-center justify-between gap-1.5">
                          <div className="flex items-baseline gap-1.5 min-w-0">
                            <span
                              className={`font-mono text-[11px] font-bold tabular-nums shrink-0 ${
                                isNight ? "text-[#93C5FD]" : "text-[#475569]"
                              }`}
                            >
                              P{floor.id}
                            </span>
                            <button
                              type="button"
                              onClick={() => onInspectFloor(floor.id, floor.stageId)}
                              className={`text-left text-xs font-semibold truncate ${
                                isNight ? "text-[#F8FAFC]" : "text-[#0F172A]"
                              }`}
                            >
                              {floor.name}
                            </button>
                          </div>
                          {controlsActive && (
                            <TrafficLightControls
                              floorId={floor.id}
                              activeSignal={resolved.signal}
                              compact
                              onSignal={onFloorSignal}
                            />
                          )}
                        </div>

                        {hasPair && (
                          <div
                            role="group"
                            aria-label={`Especialistas de planta ${floor.id}`}
                            className={`mb-1.5 grid grid-cols-2 gap-1 rounded-md p-0.5 ${
                              isNight ? "bg-[#1E293B]" : "bg-[#F1F5F9]"
                            }`}
                          >
                            {floorAgents.slice(0, 2).map((agent, idx) => {
                              const slot = idx as 0 | 1;
                              const selected = activeSlot === slot;
                              const st = getWorkerStyle(floor.id * 2 + slot);
                              const initials = getSpecialistInitials(agent.role, agent.name);
                              return (
                                <button
                                  key={agent.id}
                                  type="button"
                                  onClick={() =>
                                    setMobileAgentSlots((prev) => ({
                                      ...prev,
                                      [floor.id]: slot,
                                    }))
                                  }
                                  aria-pressed={selected}
                                  aria-label={`Planta ${floor.id}: ver ${agent.role} (${agent.name})`}
                                  className={`flex min-w-0 items-center gap-1.5 rounded px-1.5 py-1 text-left transition-colors ${
                                    selected
                                      ? isNight
                                        ? "bg-[#334155] text-[#F8FAFC] shadow-xs"
                                        : "bg-[#FFFFFF] text-[#0F172A] shadow-xs"
                                      : isNight
                                        ? "text-[#94A3B8] hover:text-[#E2E8F0]"
                                        : "text-[#64748B] hover:text-[#0F172A]"
                                  }`}
                                >
                                  <span
                                    aria-hidden="true"
                                    className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold text-white"
                                    style={{ backgroundColor: st.jacket }}
                                  >
                                    {initials}
                                  </span>
                                  <span className="truncate text-[10px] font-medium">
                                    {agent.role}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {activeAgent && (
                          <DetailedOfficeRoom
                            agent={activeAgent}
                            floorId={floor.id}
                            styleIndex={floor.id * 2 + activeSlot}
                            slot={activeSlot}
                            floorWorkState={resolved.workState}
                            courierOut={isCourierOrigin}
                            receivingHandoff={isCourierTarget}
                            skyState={skyState}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Editorial List view with unique role initials and clear Ver planta action */
        <div className="divide-y divide-[#E2E8F0]">
          {FLOOR_DEFINITIONS.map((floor) => {
            const floorAgents = agents.filter((a) => a.floor === floor.id);
            const resolved = resolveFloorStatus(floor.id, simulation, activeJob, agents);
            const isHighlighted = highlightFloor === floor.id;
            const statusMeta = FLOOR_STATUS_META[resolved.workState];

            return (
              <div
                key={floor.id}
                className={`grid grid-cols-1 gap-3 px-4 py-3.5 sm:px-5 lg:grid-cols-[248px_1fr_auto] lg:items-center transition-colors ${
                  isHighlighted
                    ? "bg-[#EFF6FF]/70"
                    : resolved.workState === "error"
                      ? "bg-[#FEF2F2]/40"
                      : resolved.workState === "approved"
                        ? "bg-[#F0FDF4]/40"
                        : "bg-[#FFFFFF] hover:bg-[#F8FAFC]/60"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2.5 min-w-0">
                    <span className="font-mono text-xs font-semibold text-[#64748B] tabular-nums shrink-0">
                      P{floor.id}
                    </span>
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onInspectFloor(floor.id, floor.stageId)}
                        className="text-left text-sm font-semibold text-[#0F172A] hover:text-[#1D4ED8] transition-colors truncate"
                      >
                        {floor.name}
                      </button>
                      <p className="text-xs text-[#64748B] truncate">
                        {floor.subtitle}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {floorAgents.map((agent, idx) => {
                    const busy = agent.state === "Working" || resolved.workState === "working";
                    const st = getWorkerStyle(floor.id * 2 + idx);
                    const initials = getSpecialistInitials(agent.role, agent.name);
                    return (
                      <div
                        key={agent.id}
                        className={`flex items-center gap-3 rounded-lg border px-3 py-2 ${
                          resolved.workState === "error"
                            ? "border-[#FECACA] bg-[#FEF2F2]"
                            : busy
                              ? "border-[#BFDBFE] bg-[#EFF6FF]"
                              : resolved.workState === "approved"
                                ? "border-[#BBF7D0] bg-[#F0FDF4]"
                                : "border-[#E2E8F0]/80 bg-[#F8FAFC]"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/80 font-display text-[11px] font-bold tracking-tight text-white shadow-xs"
                          style={{ backgroundColor: st.jacket }}
                        >
                          {initials}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-semibold text-[#0F172A]">
                              {agent.role}
                            </span>
                            <span className={`text-[11px] font-medium whitespace-nowrap ${statusMeta.colorClass}`}>
                              {resolved.workState === "idle" ? "Disponible" : statusMeta.label}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-[#64748B] tabular-nums">
                            {agent.file ??
                              `${agent.name} · ${agent.tasksCompleted} ${agent.tasksCompleted === 1 ? "tarea" : "tareas"}`}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 lg:min-w-[116px]">
                  {controlsActive && (
                    <TrafficLightControls
                      floorId={floor.id}
                      activeSignal={resolved.signal}
                      onSignal={onFloorSignal}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => onInspectFloor(floor.id, floor.stageId)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#475569] hover:bg-[#F1F5F9] hover:text-[#1D4ED8] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-[#1D4ED8]"
                  >
                    <span>Ver planta</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
