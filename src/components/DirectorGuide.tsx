import { useEffect } from "react";
import { ArrowLeft, ArrowRight, Plus, X } from "lucide-react";
import { DIRECTOR_STEPS } from "../lib/buildingSimulation";
import { MateoAvatarSvg } from "./OfficeIllustrations";

interface DirectorGuideProps {
  open: boolean;
  stepIndex: number;
  onStepChange: (nextIndex: number) => void;
  onClose: () => void;
  onStartProject: () => void;
  onTryDemo: () => void;
}

export function DirectorGuide({
  open,
  stepIndex,
  onStepChange,
  onClose,
  onStartProject,
  onTryDemo,
}: DirectorGuideProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight" && stepIndex < DIRECTOR_STEPS.length - 1) {
        onStepChange(stepIndex + 1);
      }
      if (e.key === "ArrowLeft" && stepIndex > 0) {
        onStepChange(stepIndex - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, stepIndex, onStepChange, onClose]);

  if (!open) return null;

  const step = DIRECTOR_STEPS[stepIndex] ?? DIRECTOR_STEPS[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === DIRECTOR_STEPS.length - 1;

  return (
    <aside
      role="dialog"
      aria-label="Guía del director técnico"
      aria-live="polite"
      className="fixed bottom-4 right-4 left-4 z-40 sm:left-auto sm:bottom-6 sm:right-6 sm:w-[404px] max-h-[calc(100vh-5rem)] overflow-y-auto rounded-2xl border border-[#CBD5E1] bg-[#FFFFFF]/98 backdrop-blur-md shadow-2xl vt-drawer-in"
    >
      {/* Interactive step bar across all 8 walkthrough steps */}
      <div className="sticky top-0 z-10 flex gap-1 bg-[#F1F5F9] px-1 py-1">
        {DIRECTOR_STEPS.map((item, idx) => {
          const active = idx === stepIndex;
          const passed = idx < stepIndex;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onStepChange(idx)}
              aria-label={`Ir al paso ${idx + 1}: ${item.title}`}
              aria-current={active ? "step" : undefined}
              className={`h-1.5 flex-1 rounded-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1D4ED8] ${
                active
                  ? "bg-[#1D4ED8]"
                  : passed
                    ? "bg-[#60A5FA]"
                    : "bg-[#CBD5E1] hover:bg-[#94A3B8]"
              }`}
            />
          );
        })}
      </div>

      <div className="p-4 sm:p-5">
        {/* Director header with cohesive illustrated portrait */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full border-2 border-[#BFDBFE] bg-[#0F172A] shadow-xs">
              <MateoAvatarSvg size={48} />
            </div>
            <div className="min-w-0">
              <p className="font-mono text-[11px] font-semibold tracking-tight text-[#1E40AF] tabular-nums">
                Paso {stepIndex + 1} de {DIRECTOR_STEPS.length}
                {step.highlightFloor ? ` · Planta ${step.highlightFloor}` : ""}
              </p>
              <h2 className="font-display text-sm font-bold text-[#0F172A] truncate">
                {step.title}
              </h2>
              <p className="text-[11px] font-medium text-[#475569] truncate">
                {step.roleLabel}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar guía del director"
            className="rounded-lg p-1.5 text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Message body */}
        <p className="mt-3.5 text-sm leading-relaxed text-[#334155]">
          {step.message}
        </p>

        {/* Visual legend on final traffic-light step */}
        {step.id === "controls" && (
          <div className="mt-3.5 grid grid-cols-3 gap-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] p-2.5 text-center text-[11px]">
            <div>
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#DC2626]" aria-hidden="true" />
              <p className="mt-1 font-semibold text-[#991B1B]">Rojo</p>
              <p className="text-[#475569]">Error</p>
            </div>
            <div>
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#D97706]" aria-hidden="true" />
              <p className="mt-1 font-semibold text-[#92400E]">Amarillo</p>
              <p className="text-[#475569]">Revisar</p>
            </div>
            <div>
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#16A34A]" aria-hidden="true" />
              <p className="mt-1 font-semibold text-[#166534]">Verde</p>
              <p className="text-[#475569]">Avanzar</p>
            </div>
          </div>
        )}

        {step.tip && (
          <p className="mt-3 rounded-lg border border-[#BFDBFE]/70 bg-[#EFF6FF] px-3 py-2 text-xs leading-relaxed text-[#1E3A8A]">
            {step.tip}
          </p>
        )}

        {/* Controls */}
        <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3.5">
          {isFirst ? (
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-2 py-1 text-xs font-medium text-[#475569] hover:text-[#0F172A] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
            >
              Saltar guía
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onStepChange(stepIndex - 1)}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#334155] hover:bg-[#F1F5F9] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Anterior
            </button>
          )}

          <span className="hidden sm:inline font-mono text-[10px] font-medium text-[#64748B] select-none">
            ← → · Esc
          </span>

          <div className="flex items-center gap-2">
            {isLast ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onTryDemo();
                  }}
                  className="rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] px-3 py-1.5 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                >
                  Probar recorrido
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartProject();
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Empezar
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onStepChange(stepIndex + 1)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8]"
              >
                Siguiente
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>
    </aside>
  );
}
