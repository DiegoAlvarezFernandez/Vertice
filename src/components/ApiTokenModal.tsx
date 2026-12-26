import { useEffect, useState } from "react";
import { KeyRound, X } from "lucide-react";

interface ApiTokenModalProps {
  open: boolean;
  onCancel: () => void;
  onSubmit: (token: string, persistInSession: boolean) => void;
}

export function ApiTokenModal({ open, onCancel, onSubmit }: ApiTokenModalProps) {
  const [token, setToken] = useState("");
  const [persistInSession, setPersistInSession] = useState(false);

  useEffect(() => {
    if (!open) return;
    setToken("");
    setPersistInSession(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  const trimmed = token.trim();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/40 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vertice-token-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="w-full max-w-md rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] shadow-2xl vt-drawer-in">
        <div className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EFF6FF] text-[#1D4ED8]">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="vertice-token-modal-title"
                className="text-sm font-semibold text-[#0F172A]"
              >
                Token de acceso requerido
              </h2>
              <p className="text-xs text-[#64748B]">
                El servidor protege las acciones con{" "}
                <span className="font-mono text-[#0F172A]">X-Vertice-Token</span>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cerrar ventana de token"
            className="rounded-lg p-1 text-[#64748B] hover:bg-[#F1F5F9] hover:text-[#0F172A]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!trimmed) return;
            onSubmit(trimmed, persistInSession);
          }}
          className="space-y-4 px-5 py-4"
        >
          <div>
            <label
              htmlFor="vertice-api-token-input"
              className="block text-xs font-medium text-[#0F172A]"
            >
              Introduce tu token de Vértice
            </label>
            <input
              id="vertice-api-token-input"
              type="password"
              autoComplete="off"
              autoFocus
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Token configurado en VERTICE_API_TOKEN"
              className="mt-1.5 w-full rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 font-mono text-sm text-[#0F172A] placeholder:font-sans placeholder:text-[#94A3B8] focus:border-[#1D4ED8] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-xs text-[#475569]">
            <input
              type="checkbox"
              checked={persistInSession}
              onChange={(e) => setPersistInSession(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#CBD5E1] text-[#1D4ED8] focus:ring-[#1D4ED8]"
            />
            Recordar solo en esta pestaña (sessionStorage)
          </label>

          <p className="text-[11px] leading-relaxed text-[#64748B]">
            Por defecto el token se conserva únicamente en memoria mientras mantienes la
            página abierta y nunca se guarda en localStorage.
          </p>

          <div className="flex items-center justify-end gap-2 border-t border-[#E2E8F0] pt-3">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-3.5 py-2 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC] hover:text-[#0F172A]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!trimmed}
              className="rounded-lg bg-[#1D4ED8] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1E40AF] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Guardar y reintentar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
