import { useEffect } from "react";
import { X } from "lucide-react";
import type { GenerationProgressEvent, JobSummary, WorkflowStageId } from "../types";
import { StageInspector } from "./StageInspector";

interface FloorDetailDrawerProps {
  open: boolean;
  job: JobSummary | null;
  selectedStage: WorkflowStageId;
  liveProgress?: GenerationProgressEvent[];
  onSelectStage: (stage: WorkflowStageId) => void;
  onClose: () => void;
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

export function FloorDetailDrawer({
  open,
  job,
  selectedStage,
  liveProgress,
  onSelectStage,
  onClose,
  onReviewSubmit,
  onCancelJob,
  onRetryFile,
  onResumeBudget,
  onOpenFiles,
}: FloorDetailDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !job) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-[#0F172A]/35 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Detalle de la planta y proyecto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-lg flex-col bg-[#F8FAFC] shadow-2xl vt-drawer-in">
        <div className="flex items-center justify-between gap-3 border-b border-[#E2E8F0] bg-[#FFFFFF] px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-[#64748B] font-mono tabular-nums">
              {job.id} · {job.files.length} archivos
            </p>
            <h2 className="truncate text-sm font-bold text-[#0F172A]">
              {job.goal}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar panel de detalle"
            className="rounded-lg p-1.5 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          <StageInspector
            job={job}
            selectedStage={selectedStage}
            liveProgress={liveProgress}
            onSelectStage={onSelectStage}
            onReviewSubmit={onReviewSubmit}
            onCancelJob={onCancelJob}
            onRetryFile={onRetryFile}
            onResumeBudget={onResumeBudget}
            onOpenFiles={() => {
              onClose();
              onOpenFiles();
            }}
          />
        </div>
      </div>
    </div>
  );
}
