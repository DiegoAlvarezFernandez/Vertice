import { useId } from "react";

interface VerticeLogoMarkProps {
  size?: number;
  animated?: boolean;
  tone?: "dark" | "light";
  className?: string;
}

/**
 * Redesigned VÉRTICE monogram:
 * A clean, bold ascending apex chevron forming both an upward skyscraper corner
 * and a stylized geometric "V" meeting at the summit point (el vértice).
 */
export function VerticeLogoMark({
  size = 28,
  animated = false,
  tone = "dark",
  className = "",
}: VerticeLogoMarkProps) {
  const uid = useId().replace(/:/g, "");
  const leftGrad = `vt-wing-l-${uid}`;
  const rightGrad = `vt-wing-r-${uid}`;
  const innerGrad = `vt-inner-${uid}`;

  const leftStart = tone === "light" ? "#F8FAFC" : "#0F172A";
  const leftEnd = tone === "light" ? "#CBD5E1" : "#334155";
  const rightStart = tone === "light" ? "#60A5FA" : "#2563EB";
  const rightEnd = tone === "light" ? "#1D4ED8" : "#1E3A8A";
  const innerFill = tone === "light" ? "#93C5FD" : "#1D4ED8";

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={leftGrad} x1="12" y1="54" x2="32" y2="8" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={leftEnd} />
          <stop offset="100%" stopColor={leftStart} />
        </linearGradient>
        <linearGradient id={rightGrad} x1="52" y1="54" x2="32" y2="8" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={rightEnd} />
          <stop offset="100%" stopColor={rightStart} />
        </linearGradient>
        <linearGradient id={innerGrad} x1="32" y1="24" x2="32" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={innerFill} stopOpacity="0.95" />
          <stop offset="100%" stopColor={innerFill} stopOpacity="0.2" />
        </linearGradient>
      </defs>

      {/* Left ascending structural wing */}
      <path
        d="M10 52L32 8L32 23.5L19.5 52H10Z"
        fill={`url(#${leftGrad})`}
        className={animated ? "vt-logo-wing-l" : ""}
      />

      {/* Right ascending electric-blue structural wing */}
      <path
        d="M54 52L32 8L32 23.5L44.5 52H54Z"
        fill={`url(#${rightGrad})`}
        className={animated ? "vt-logo-wing-r" : ""}
      />

      {/* Inner inverted "V" notch rising toward the vertex */}
      <path
        d="M23.5 52L32 33.5L40.5 52H34.5L32 46L29.5 52H23.5Z"
        fill={`url(#${innerGrad})`}
        className={animated ? "vt-logo-inner-v" : ""}
      />

      {/* Razor-sharp luminous crown notch at summit */}
      <polygon
        points="32,3 35.8,10.5 32,14 28.2,10.5"
        fill={tone === "light" ? "#93C5FD" : "#3B82F6"}
        className={animated ? "vt-logo-apex" : ""}
      />
    </svg>
  );
}
