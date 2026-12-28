import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { VerticeLogoMark } from "./VerticeLogo";

interface IntroSplashProps {
  onFinish: () => void;
}

const SPLASH_DURATION_MS = 3400;
const SPLASH_BG = `${import.meta.env.BASE_URL}src/assets/images/vertice_splash_backdrop.webp`;

export function IntroSplash({ onFinish }: IntroSplashProps) {
  const [exiting, setExiting] = useState(false);

  const triggerExit = () => {
    setExiting((prev) => {
      if (prev) return true;
      window.setTimeout(onFinish, 360);
      return true;
    });
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      triggerExit();
    }, SPLASH_DURATION_MS);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === "Escape" || e.key === " ") {
        e.preventDefault();
        triggerExit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div
      role="dialog"
      aria-label="Presentación de Vértice"
      onClick={triggerExit}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#0B1120] text-white transition-opacity duration-350 ${
        exiting ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      {/* Monumental architectural tower backdrop */}
      <img
        src={SPLASH_BG}
        alt=""
        referrerPolicy="no-referrer"
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover object-center opacity-50 vt-splash-pan"
      />
      {/* Refined dark scrim for WCAG contrast */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-b from-[#0B1120]/80 via-[#0B1120]/65 to-[#0B1120]/95"
      />

      {/* Center logo lockup */}
      <div className="relative z-10 flex flex-col items-center px-6 text-center">
        <div className="relative mb-3 flex h-24 w-24 items-center justify-center">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-6 rounded-full bg-[radial-gradient(circle,rgba(59,130,246,0.28)_0%,rgba(29,78,216,0.12)_42%,transparent_72%)]"
          />
          <div className="relative flex h-20 w-20 items-center justify-center rounded-full border border-white/15 bg-white/[0.04] backdrop-blur-sm">
            <VerticeLogoMark size={58} animated tone="light" />
          </div>
        </div>

        <h1 className="font-display text-5xl font-bold tracking-[0.24em] text-white sm:text-6xl pl-[0.24em] vt-splash-title">
          VÉRTICE
        </h1>

        <p className="mt-3.5 max-w-md text-sm tracking-wide text-[#CBD5E1] sm:text-base vt-splash-subtitle">
          Seis plantas que convergen en la cima para crear software, documentos y juegos.
        </p>

        <p className="mt-2 font-mono text-[11px] tracking-[0.18em] text-[#93C5FD]/90 uppercase vt-splash-subtitle">
          6 plantas · 12 especialistas · control humano
        </p>

        {/* Subtle progress rail toward automatic entry */}
        <div className="mt-8 w-56 overflow-hidden rounded-full bg-white/15 h-[2px]">
          <div className="h-full w-full origin-left bg-[#60A5FA] vt-splash-progress" />
        </div>

        <button
          type="button"
          onClick={triggerExit}
          className="mt-7 inline-flex items-center gap-2 rounded-lg border border-white/25 bg-white/10 px-5 py-2.5 text-xs font-medium tracking-wide text-white backdrop-blur-sm transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#60A5FA]"
        >
          Entrar ahora
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
