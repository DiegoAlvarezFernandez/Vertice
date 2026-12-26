import { useMemo } from "react";
import { Plus, Search } from "lucide-react";
import type { ViewId } from "../types";
import { VerticeLogoMark } from "./VerticeLogo";

interface TopBarProps {
  activeView: ViewId;
  onNavigate: (view: ViewId) => void;
  onNewProject: () => void;
  onOpenSearch: () => void;
}

const NAV_ITEMS: { id: ViewId; label: string }[] = [
  { id: "studio", label: "Edificio" },
  { id: "agents", label: "Agentes" },
  { id: "files", label: "Archivos" },
  { id: "history", label: "Historial" },
];

export function TopBar({
  activeView,
  onNavigate,
  onNewProject,
  onOpenSearch,
}: TopBarProps) {
  const shortcutLabel = useMemo(() => {
    if (typeof navigator === "undefined") return "Ctrl K";
    const platform =
      (navigator as Navigator & { userAgentData?: { platform?: string } })
        .userAgentData?.platform || navigator.platform || "";
    return /mac|iphone|ipad/i.test(platform) ? "⌘K" : "Ctrl K";
  }, []);

  return (
    <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-[#FFFFFF]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-4 sm:gap-4 sm:px-6 lg:gap-8 lg:px-8">
        {/* Zone 1: Vértice brand lockup (single-line wordmark) */}
        <button
          type="button"
          onClick={() => onNavigate("studio")}
          className="inline-flex items-center gap-2.5 rounded-md font-display text-xl font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#1D4ED8]"
        >
          <VerticeLogoMark size={24} tone="dark" />
          <span>Vértice</span>
        </button>

        {/* Zone 2: Primary navigation (full-height buttons with flush bottom indicator) */}
        <nav
          aria-label="Navegación principal"
          className="hidden h-full md:flex items-center gap-7"
        >
          {NAV_ITEMS.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={active ? "page" : undefined}
                className={`relative flex h-full items-center text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#1D4ED8] ${
                  active
                    ? "text-[#0F172A]"
                    : "text-[#64748B] hover:text-[#0F172A]"
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[#1D4ED8]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Discreet search trigger + primary action */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenSearch}
            aria-label={`Buscar o ejecutar acción (${shortcutLabel})`}
            className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-2 text-xs font-medium text-[#475569] transition-colors hover:border-[#CBD5E1] hover:bg-[#FFFFFF] hover:text-[#0F172A] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] whitespace-nowrap shrink-0"
          >
            <Search className="w-3.5 h-3.5 text-[#64748B]" aria-hidden="true" />
            <span>Buscar</span>
            <kbd className="rounded border border-[#E2E8F0] bg-[#FFFFFF] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#64748B]">
              {shortcutLabel}
            </kbd>
          </button>

          <button
            type="button"
            onClick={onNewProject}
            className="inline-flex items-center gap-1.5 sm:gap-2 rounded-lg bg-[#1D4ED8] px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium text-white transition-colors hover:bg-[#1E40AF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            Nuevo proyecto
          </button>
        </div>
      </div>

      {/* Mobile navigation strip */}
      <nav
        aria-label="Navegación móvil"
        className="flex md:hidden items-center justify-between border-t border-[#E2E8F0] px-2 overflow-x-auto"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={active ? "page" : undefined}
              className={`flex-1 min-h-[40px] px-3 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors border-b-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#1D4ED8] ${
                active
                  ? "border-[#1D4ED8] text-[#0F172A]"
                  : "border-transparent text-[#64748B] hover:text-[#0F172A]"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
