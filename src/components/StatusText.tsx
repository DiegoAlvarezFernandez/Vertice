import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  Minus,
  ShieldAlert,
} from "lucide-react";
import type { AgentState, FileStatus, JobStatus, StageStatus } from "../types";

export const STAGE_LABELS: Record<StageStatus, string> = {
  idle: "Sin iniciar",
  queued: "En espera",
  working: "En progreso",
  waiting_confirmation: "Revisión requerida",
  completed: "Completado",
  error: "Error",
};

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  queued: "En cola",
  running: "En progreso",
  waiting_review: "Esperando revisión",
  completed: "Completado",
  completed_with_errors: "Con errores",
  cancelled: "Cancelado",
};

export const FILE_STATUS_LABELS: Record<FileStatus, string> = {
  queued: "En espera",
  working: "Editando",
  completed: "Listo",
  preserved: "Conservado",
  error: "Error",
};

export const AGENT_STATE_LABELS: Record<AgentState, string> = {
  Idle: "Disponible",
  Working: "Trabajando",
  Handoff: "Entregando",
  Error: "Error",
};

const ROLE_STOP_WORDS = new Set(["de", "del", "en", "y", "la", "el", "los", "las"]);

export function getSpecialistInitials(role: string, name: string): string {
  if (/\bUX\b/i.test(role)) return "UX";
  const words = role
    .split(/[\s/]+/)
    .map((w) => w.trim())
    .filter((w) => w.length > 0 && !ROLE_STOP_WORDS.has(w.toLowerCase()));
  if (words.length >= 2) {
    // Preserve trailing single-letter variant (e.g. "Ingeniero de código A" -> "IA")
    const last = words[words.length - 1];
    if (last.length === 1 && /^[A-Za-z]$/.test(last)) {
      return `${words[0][0]}${last}`.toUpperCase();
    }
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  if (words.length === 1 && words[0].length >= 2) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export function StageStatusText({ status }: { status: StageStatus }) {
  switch (status) {
    case "completed":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#15803D] whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {STAGE_LABELS[status]}
        </span>
      );
    case "waiting_confirmation":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B45309] whitespace-nowrap">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {STAGE_LABELS[status]}
        </span>
      );
    case "working":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1D4ED8] whitespace-nowrap">
          <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" aria-hidden="true" />
          {STAGE_LABELS[status]}
        </span>
      );
    case "error":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#B91C1C] whitespace-nowrap">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {STAGE_LABELS[status]}
        </span>
      );
    case "queued":
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-[#64748B] whitespace-nowrap">
          <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {STAGE_LABELS[status]}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs text-[#64748B] whitespace-nowrap">
          <Minus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          {STAGE_LABELS[status]}
        </span>
      );
  }
}

export function JobStatusText({ status }: { status: JobStatus }) {
  const color =
    status === "completed"
      ? "text-[#15803D]"
      : status === "completed_with_errors"
        ? "text-[#B91C1C]"
        : status === "waiting_review"
          ? "text-[#B45309]"
          : status === "cancelled"
            ? "text-[#64748B]"
            : "text-[#1D4ED8]";
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${color}`}>
      {status === "running" && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />}
      {status === "completed" && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      {status === "waiting_review" && <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      {status === "completed_with_errors" && <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      {status === "queued" && <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      {status === "cancelled" && <Minus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      {JOB_STATUS_LABELS[status]}
    </span>
  );
}
