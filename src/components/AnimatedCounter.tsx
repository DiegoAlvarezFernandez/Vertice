import { useEffect, useRef, useState } from "react";
import { formatTokenCount } from "../lib/tokenMetrics";

interface AnimatedCounterProps {
  value: number;
  durationMs?: number;
  className?: string;
}

/**
 * Smooth rolling integer counter using requestAnimationFrame.
 * Honors prefers-reduced-motion by snapping immediately.
 */
export function AnimatedCounter({
  value,
  durationMs = 520,
  className = "",
}: AnimatedCounterProps) {
  const safeTarget = Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
  const [display, setDisplay] = useState(safeTarget);
  const currentRef = useRef(safeTarget);

  useEffect(() => {
    const startVal = currentRef.current;
    if (startVal === safeTarget) return;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced || durationMs <= 0) {
      currentRef.current = safeTarget;
      setDisplay(safeTarget);
      return;
    }

    const startTime = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Cubic ease-out for crisp deceleration
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(startVal + (safeTarget - startVal) * eased);
      currentRef.current = next;
      setDisplay(next);
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      } else {
        currentRef.current = safeTarget;
        setDisplay(safeTarget);
      }
    };

    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [safeTarget, durationMs]);

  return (
    <span className={`tabular-nums ${className}`}>
      {formatTokenCount(display)}
    </span>
  );
}
