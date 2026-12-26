import type { AgentInfo, FloorWorkState } from "../types";
import { getFloorActivityLabel, type LiveSkyState } from "../lib/buildingPhysics";
import { Check, Loader2 } from "lucide-react";
import { WorkerHair, getWorkerStyle } from "./tower/workerStyles";

export { getWorkerStyle } from "./tower/workerStyles";
export { ScenicLandscapeBackdrop } from "./tower/ScenicLandscapeBackdrop";
export {
  CenteredElevatorShaft,
  ElevatorPulleyHouse,
  StandingCourierSvg,
} from "./tower/ElevatorShaft";

/**
 * Illustrated portrait of Mateo Serrano matching the realistic architectural
 * style of the animated professionals inside the Vértice tower.
 */
export function MateoAvatarSvg({ size = 48 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className="block h-full w-full"
      role="img"
      aria-label="Mateo Serrano, Director Técnico de Vértice"
    >
      <defs>
        <linearGradient id="mateo-bg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1E3A8A" />
          <stop offset="100%" stopColor="#0F172A" />
        </linearGradient>
        <linearGradient id="mateo-skin" x1="22" y1="16" x2="42" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ECC09C" />
          <stop offset="100%" stopColor="#CE956D" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" fill="url(#mateo-bg)" />
      {/* Subtle architectural window lines behind portrait */}
      <line x1="12" y1="0" x2="12" y2="64" stroke="#60A5FA" strokeOpacity="0.18" strokeWidth="1" />
      <line x1="52" y1="0" x2="52" y2="64" stroke="#60A5FA" strokeOpacity="0.18" strokeWidth="1" />
      <line x1="0" y1="22" x2="64" y2="22" stroke="#60A5FA" strokeOpacity="0.14" strokeWidth="1" />

      {/* Tailored navy blazer & shoulders */}
      <path d="M10 64 C11 50, 20 43, 32 43 C44 43, 53 50, 54 64 Z" fill="#1E293B" />
      <path d="M23 44 L32 61 L41 44 L37 42 L32 49 L27 42 Z" fill="#F8FAFC" />
      <polygon points="30.2,48 33.8,48 33.2,62 30.8,62" fill="#2563EB" />
      <path d="M21 44 L30 62 L24 64 L16 49 Z" fill="#0F172A" fillOpacity="0.55" />
      <path d="M43 44 L34 62 L40 64 L48 49 Z" fill="#0F172A" fillOpacity="0.55" />

      {/* Neck */}
      <rect x="27" y="34" width="10" height="12" rx="3" fill="#C98F68" />
      <path d="M27 37 Q32 41 37 37" fill="#A9704D" fillOpacity="0.45" />

      {/* Ears */}
      <ellipse cx="20.2" cy="27.5" rx="2.2" ry="3.4" fill="#CE956D" />
      <ellipse cx="43.8" cy="27.5" rx="2.2" ry="3.4" fill="#CE956D" />

      {/* Head shape */}
      <path
        d="M21 24 C21 14, 43 14, 43 24 L42.5 30 C42 36.5, 37 40, 32 40 C27 40, 22 36.5, 21.5 30 Z"
        fill="url(#mateo-skin)"
      />
      {/* Light groomed beard */}
      <path
        d="M22.2 31 C23 36.5, 27.5 39.8, 32 39.8 C36.5 39.8, 41 36.5, 41.8 31 C40.5 34.5, 37 35.8, 32 35.8 C27 35.8, 23.5 34.5, 22.2 31 Z"
        fill="#292524"
        fillOpacity="0.4"
      />
      {/* Modern sculpted hair */}
      <path
        d="M20.5 24 C19.5 14, 26 10, 33 10.5 C40.5 11, 44.5 15.5, 43.5 24 C42.2 19, 39 17.2, 34 17 C28.5 16.8, 23.5 18.5, 20.5 24 Z"
        fill="#1F242D"
      />
      <path d="M25 14 Q33 12 39 16" stroke="#475569" strokeWidth="1.2" strokeLinecap="round" fill="none" strokeOpacity="0.5" />

      {/* Brows, eyes, subtle glasses */}
      <path d="M24.5 24.5 Q27 23.5 29.2 24.4" stroke="#1F242D" strokeWidth="1.3" strokeLinecap="round" fill="none" />
      <path d="M34.8 24.4 Q37 23.5 39.5 24.5" stroke="#1F242D" strokeWidth="1.3" strokeLinecap="round" fill="none" />
      <circle cx="27" cy="27" r="1.25" fill="#0F172A" />
      <circle cx="37" cy="27" r="1.25" fill="#0F172A" />
      <rect x="23.2" y="24.8" width="7.4" height="4.8" rx="1.6" fill="none" stroke="#334155" strokeWidth="1.15" />
      <rect x="33.4" y="24.8" width="7.4" height="4.8" rx="1.6" fill="none" stroke="#334155" strokeWidth="1.15" />
      <line x1="30.6" y1="26.8" x2="33.4" y2="26.8" stroke="#334155" strokeWidth="1.15" />

      {/* Nose & warm confident smile */}
      <path d="M32 26.8 L31.2 31.2 Q32 32 33 31.4" stroke="#B67B55" strokeWidth="1.1" fill="none" strokeLinecap="round" />
      <path d="M28.5 34 Q32 36.4 35.5 34" stroke="#8C4E3A" strokeWidth="1.3" fill="none" strokeLinecap="round" />
    </svg>
  );
}

function DepartmentPropDetailed({
  floorId,
  busy,
  slot = 0,
  isNight = false,
}: {
  floorId: number;
  busy: boolean;
  slot?: 0 | 1;
  isNight?: boolean;
}) {
  if (floorId === 1) {
    if (slot === 1) {
      // P1-B: Analista de requisitos — kanban / scope board with notes
      return (
        <g>
          <rect
            x="133"
            y="9"
            width="46"
            height="26"
            rx="2"
            fill={isNight ? "#172033" : "#F8FAFC"}
            stroke={isNight ? "#475569" : "#94A3B8"}
            strokeWidth="0.9"
          />
          {[136, 150.5, 165].map((cx, col) => (
            <g key={cx}>
              <rect
                x={cx}
                y="12.5"
                width="11.5"
                height="2.4"
                rx="0.6"
                fill={
                  col === 0
                    ? isNight ? "#94A3B8" : "#475569"
                    : col === 1
                      ? isNight ? "#60A5FA" : "#2563EB"
                      : isNight ? "#4ADE80" : "#15803D"
                }
                fillOpacity={isNight ? "0.85" : "0.75"}
              />
              <rect
                x={cx}
                y="16.8"
                width="11.5"
                height="5.2"
                rx="0.8"
                fill={
                  isNight
                    ? col === 0 ? "#1E293B" : col === 1 ? "#1E3A5F" : "#143326"
                    : col === 0 ? "#E2E8F0" : col === 1 ? "#DBEAFE" : "#DCFCE7"
                }
                stroke={col === 0 ? (isNight ? "#64748B" : "#94A3B8") : col === 1 ? "#60A5FA" : "#4ADE80"}
                strokeWidth="0.5"
              />
              {col < 2 && (
                <rect
                  x={cx}
                  y="24"
                  width="11.5"
                  height="5.2"
                  rx="0.8"
                  fill={
                    isNight
                      ? col === 0 ? "#3A2A14" : "#1E293B"
                      : col === 0 ? "#FEF3C7" : "#F1F5F9"
                  }
                  stroke={col === 0 ? (isNight ? "#F59E0B" : "#D97706") : (isNight ? "#64748B" : "#94A3B8")}
                  strokeWidth="0.5"
                />
              )}
              {col === 2 && (
                <rect
                  x={cx}
                  y="24"
                  width="7.5"
                  height="4.4"
                  rx="0.8"
                  fill={isNight ? "#143326" : "#DCFCE7"}
                  stroke="#4ADE80"
                  strokeWidth="0.5"
                />
              )}
            </g>
          ))}
        </g>
      );
    }
    // P1-A: Arquitecto principal — architectural blueprint glass board
    return (
      <g>
        <rect
          x="133"
          y="9"
          width="46"
          height="26"
          rx="2"
          fill={isNight ? "#162238" : "#EFF6FF"}
          stroke={isNight ? "#475569" : "#64748B"}
          strokeWidth="0.9"
        />
        <line x1="133" y1="17.5" x2="179" y2="17.5" stroke={isNight ? "#60A5FA" : "#93C5FD"} strokeWidth="0.4" strokeOpacity={isNight ? "0.28" : "0.55"} />
        <line x1="148" y1="9" x2="148" y2="35" stroke={isNight ? "#60A5FA" : "#93C5FD"} strokeWidth="0.4" strokeOpacity={isNight ? "0.28" : "0.55"} />
        <line x1="163" y1="9" x2="163" y2="35" stroke={isNight ? "#60A5FA" : "#93C5FD"} strokeWidth="0.4" strokeOpacity={isNight ? "0.28" : "0.55"} />
        <rect x="137" y="13" width="14" height="8" rx="0.8" fill={isNight ? "#1E3A5F" : "#DBEAFE"} stroke={isNight ? "#60A5FA" : "#1D4ED8"} strokeWidth="0.7" />
        <rect x="157" y="12.5" width="17" height="5.5" rx="0.8" fill={isNight ? "#1E293B" : "#FFFFFF"} stroke={isNight ? "#93C5FD" : "#2563EB"} strokeWidth="0.65" />
        <line x1="151" y1="17" x2="157" y2="15.2" stroke={isNight ? "#60A5FA" : "#1D4ED8"} strokeWidth="0.8" />
        <line x1="144" y1="21" x2="144" y2="27" stroke={isNight ? "#60A5FA" : "#1D4ED8"} strokeWidth="0.8" />
        <rect x="138" y="25.5" width="14" height="5.5" rx="0.8" fill={isNight ? "#1E293B" : "#FFFFFF"} stroke={isNight ? "#94A3B8" : "#475569"} strokeWidth="0.6" />
        <rect x="158" y="24" width="15" height="7" rx="0.8" fill={isNight ? "#1E3A5F" : "#DBEAFE"} stroke={isNight ? "#60A5FA" : "#3B82F6"} strokeWidth="0.6" />
        <line x1="152" y1="28.2" x2="158" y2="27.5" stroke={isNight ? "#93C5FD" : "#2563EB"} strokeWidth="0.8" />
      </g>
    );
  }
  if (floorId === 2) {
    if (slot === 1) {
      // P2-B: Maquetador de vistas — layout grid & typographic scale board
      return (
        <g>
          <rect
            x="133"
            y="9"
            width="46"
            height="26"
            rx="2"
            fill={isNight ? "#1E293B" : "#FFFFFF"}
            stroke={isNight ? "#475569" : "#94A3B8"}
            strokeWidth="0.9"
          />
          {/* 3-column layout grid guide */}
          <rect x="137" y="13" width="6" height="17" rx="0.5" fill={isNight ? "#162238" : "#EFF6FF"} stroke={isNight ? "#60A5FA" : "#93C5FD"} strokeWidth="0.5" />
          <rect x="145" y="13" width="6" height="17" rx="0.5" fill={isNight ? "#162238" : "#EFF6FF"} stroke={isNight ? "#60A5FA" : "#93C5FD"} strokeWidth="0.5" />
          <rect x="153" y="13" width="6" height="17" rx="0.5" fill={isNight ? "#162238" : "#EFF6FF"} stroke={isNight ? "#60A5FA" : "#93C5FD"} strokeWidth="0.5" />
          {/* Typographic scale specimen */}
          <text x="163" y="21" fontSize="9" fontWeight="700" fill={isNight ? "#E2E8F0" : "#0F172A"} fontFamily="sans-serif">Aa</text>
          <line x1="163" y1="24.5" x2="175" y2="24.5" stroke={isNight ? "#CBD5E1" : "#334155"} strokeWidth="1.2" />
          <line x1="163" y1="27.5" x2="172" y2="27.5" stroke="#94A3B8" strokeWidth="0.9" />
          <line x1="163" y1="30" x2="174" y2="30" stroke={isNight ? "#64748B" : "#94A3B8"} strokeWidth="0.7" />
        </g>
      );
    }
    // P2-A: Especialista UX/UI — wireframe & chromatic palette board
    return (
      <g>
        <rect
          x="133"
          y="9"
          width="46"
          height="26"
          rx="2"
          fill={isNight ? "#1E293B" : "#FFFFFF"}
          stroke={isNight ? "#475569" : "#CBD5E1"}
          strokeWidth="0.9"
        />
        <rect x="137" y="13" width="16" height="17.5" rx="1" fill={isNight ? "#172033" : "#F8FAFC"} stroke={isNight ? "#60A5FA" : "#93C5FD"} strokeWidth="0.8" />
        <rect x="139.5" y="15.5" width="11" height="4" rx="0.5" fill={isNight ? "#3B82F6" : "#1D4ED8"} fillOpacity={isNight ? "0.85" : "0.78"} />
        <rect x="139.5" y="21.5" width="5" height="6.2" rx="0.5" fill={isNight ? "#475569" : "#CBD5E1"} />
        <rect x="145.5" y="21.5" width="5" height="6.2" rx="0.5" fill={isNight ? "#60A5FA" : "#93C5FD"} />
        <circle cx="161.5" cy="17" r="3.1" fill={isNight ? "#3B82F6" : "#1E3A5F"} />
        <circle cx="170" cy="17" r="3.1" fill="#D97706" />
        <circle cx="161.5" cy="25.5" r="3.1" fill="#0D9488" />
        <circle cx="170" cy="25.5" r="3.1" fill={isNight ? "#94A3B8" : "#475569"} />
      </g>
    );
  }
  if (floorId === 4) {
    if (slot === 1) {
      // P4-B: Especialista en datos — database cylinder & relational table schema board
      return (
        <g>
          <rect
            x="133"
            y="9"
            width="46"
            height="26"
            rx="2"
            fill={isNight ? "#172033" : "#F8FAFC"}
            stroke={isNight ? "#475569" : "#64748B"}
            strokeWidth="0.9"
          />
          {/* Stacked database cylinder */}
          <path d="M137.5 16.5 V26.5 C137.5 28.4 148.5 28.4 148.5 26.5 V16.5" fill={isNight ? "#1E3A5F" : "#DBEAFE"} stroke={isNight ? "#60A5FA" : "#1E3A5F"} strokeWidth="0.8" />
          <path d="M137.5 21.5 C137.5 23.4 148.5 23.4 148.5 21.5" fill="none" stroke={isNight ? "#60A5FA" : "#1E3A5F"} strokeWidth="0.7" />
          <ellipse cx="143" cy="16.5" rx="5.5" ry="2.1" fill={busy ? "#60A5FA" : (isNight ? "#3B82F6" : "#93C5FD")} stroke={isNight ? "#93C5FD" : "#1E3A5F"} strokeWidth="0.8" />
          {/* Connector line to table schema */}
          <line x1="148.5" y1="21.5" x2="154" y2="21.5" stroke={isNight ? "#94A3B8" : "#475569"} strokeWidth="0.9" />
          {/* Mini relational table */}
          <rect x="154" y="13.5" width="21" height="16.5" rx="0.8" fill={isNight ? "#1E293B" : "#FFFFFF"} stroke={isNight ? "#64748B" : "#475569"} strokeWidth="0.75" />
          <rect x="154" y="13.5" width="21" height="4" fill={isNight ? "#0F172A" : "#1E293B"} />
          <line x1="154" y1="21.5" x2="175" y2="21.5" stroke={isNight ? "#475569" : "#CBD5E1"} strokeWidth="0.7" />
          <line x1="154" y1="25.5" x2="175" y2="25.5" stroke={isNight ? "#475569" : "#CBD5E1"} strokeWidth="0.7" />
          <line x1="162.5" y1="17.5" x2="162.5" y2="30" stroke={isNight ? "#475569" : "#CBD5E1"} strokeWidth="0.7" />
        </g>
      );
    }
    // P4-A: Arquitecto de APIs — glazed 19" server rack with live LEDs
    return (
      <g>
        <rect x="151" y="11" width="23" height="51" rx="2" fill="#0F172A" stroke="#475569" strokeWidth="0.9" />
        {[16, 24, 32, 40, 48].map((y, idx) => (
          <g key={y}>
            <rect x="154" y={y} width="17" height="5.4" rx="0.7" fill="#1E293B" />
            <rect x="156" y={y + 2} width="7.5" height="1.4" rx="0.4" fill="#334155" />
            <circle
              cx="166.5"
              cy={y + 2.7}
              r="0.95"
              fill={busy ? (idx % 2 === 0 ? "#4ADE80" : "#60A5FA") : "#475569"}
              className={busy ? "vt-led-blink" : ""}
            />
            <circle cx="169" cy={y + 2.7} r="0.85" fill={busy ? "#FBBF24" : "#334155"} />
          </g>
        ))}
      </g>
    );
  }
  if (floorId === 5) {
    if (slot === 1) {
      // P5-B: Gestor de dependencias — connected package/block diagram
      return (
        <g>
          <rect x="133" y="9" width="46" height="26" rx="2" fill="#0F172A" stroke="#475569" strokeWidth="0.9" />
          {/* Orthogonal dependency links */}
          <path d="M148 16.5 H153 V26.5 H160" fill="none" stroke="#94A3B8" strokeWidth="1" />
          <path d="M153 16.5 H160" fill="none" stroke={busy ? "#60A5FA" : "#64748B"} strokeWidth="1" />
          {/* Package blocks */}
          <rect x="137" y="13" width="11" height="7" rx="1" fill="#1E293B" stroke="#60A5FA" strokeWidth="0.8" />
          <rect x="160" y="13" width="14" height="7" rx="1" fill="#1E293B" stroke={busy ? "#34D399" : "#94A3B8"} strokeWidth="0.8" />
          <rect x="160" y="23" width="14" height="7" rx="1" fill="#1E293B" stroke={busy ? "#FBBF24" : "#64748B"} strokeWidth="0.8" />
          <rect x="137" y="23.5" width="11" height="6.5" rx="1" fill="#1E293B" stroke="#64748B" strokeWidth="0.7" />
          <circle cx="140" cy="16.5" r="1" fill={busy ? "#60A5FA" : "#94A3B8"} />
          <circle cx="163" cy="16.5" r="1" fill={busy ? "#4ADE80" : "#64748B"} />
          <circle cx="163" cy="26.5" r="1" fill={busy ? "#FBBF24" : "#64748B"} />
        </g>
      );
    }
    // P5-A: Integrador de módulos — node-graph wall monitor
    return (
      <g>
        <rect x="133" y="9" width="46" height="26" rx="2" fill="#0F172A" stroke="#475569" strokeWidth="0.9" />
        <line x1="143" y1="18" x2="156" y2="18" stroke="#60A5FA" strokeWidth="1.2" />
        <line x1="156" y1="18" x2="169" y2="14" stroke="#34D399" strokeWidth="1.2" />
        <line x1="156" y1="18" x2="169" y2="26" stroke="#FBBF24" strokeWidth="1.2" />
        <line x1="143" y1="26" x2="156" y2="18" stroke="#93C5FD" strokeWidth="1" />
        <circle cx="142" cy="18" r="2.6" fill={busy ? "#3B82F6" : "#64748B"} />
        <circle cx="142" cy="26" r="2.3" fill="#64748B" />
        <circle cx="156" cy="18" r="2.9" fill={busy ? "#60A5FA" : "#94A3B8"} />
        <circle cx="170" cy="14" r="2.4" fill={busy ? "#4ADE80" : "#64748B"} />
        <circle cx="170" cy="26" r="2.4" fill={busy ? "#FBBF24" : "#64748B"} />
      </g>
    );
  }
  if (floorId === 6) {
    if (slot === 1) {
      // P6-B: Revisor de seguridad — security padlock & audit scan panel
      return (
        <g>
          <rect x="133" y="9" width="46" height="26" rx="2" fill="#0F172A" stroke="#475569" strokeWidth="0.9" />
          {/* Padlock glyph */}
          <path
            d="M142.5 19.5 V16.8 C142.5 14.8 148.5 14.8 148.5 16.8 V19.5"
            fill="none"
            stroke={busy ? "#60A5FA" : "#94A3B8"}
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          <rect x="140" y="19.5" width="11" height="9" rx="1.4" fill={busy ? "#1E3A8A" : "#334155"} stroke={busy ? "#60A5FA" : "#94A3B8"} strokeWidth="0.9" />
          <circle cx="145.5" cy="23.5" r="1.2" fill="#F8FAFC" />
          <line x1="145.5" y1="24.5" x2="145.5" y2="26.5" stroke="#F8FAFC" strokeWidth="1" strokeLinecap="round" />
          {/* Audit status bars */}
          <rect x="156" y="15.5" width="17" height="2.2" rx="0.5" fill={busy ? "#4ADE80" : "#64748B"} fillOpacity="0.85" />
          <rect x="156" y="20.5" width="13" height="2.2" rx="0.5" fill={busy ? "#60A5FA" : "#475569"} fillOpacity="0.85" />
          <rect x="156" y="25.5" width="15" height="2.2" rx="0.5" fill={busy ? "#34D399" : "#475569"} fillOpacity="0.7" />
        </g>
      );
    }
    // P6-A: Auditor de calidad — checklist & verification shield board
    return (
      <g>
        <rect
          x="133"
          y="9"
          width="46"
          height="26"
          rx="2"
          fill={isNight ? "#162238" : "#F0FDF4"}
          stroke={isNight ? "#4ADE80" : "#86EFAC"}
          strokeOpacity={isNight ? "0.65" : "1"}
          strokeWidth="0.9"
        />
        <path
          d="M146.5 13 L154 15.8 V21.8 C154 25.8 150.2 28.4 146.5 29.6 C142.8 28.4 139 25.8 139 21.8 V15.8 Z"
          fill={busy ? (isNight ? "#14532D" : "#DCFCE7") : (isNight ? "#1E293B" : "#E2E8F0")}
          stroke={busy ? "#4ADE80" : (isNight ? "#94A3B8" : "#64748B")}
          strokeWidth="1.1"
        />
        <path
          d="M143.4 21.2 L145.8 23.6 L150 18.8"
          fill="none"
          stroke={busy ? (isNight ? "#86EFAC" : "#15803D") : (isNight ? "#CBD5E1" : "#475569")}
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect x="158.5" y="15.5" width="2.2" height="2.2" rx="0.4" fill={isNight ? "#4ADE80" : "#16A34A"} />
        <rect x="162.5" y="15.9" width="11.5" height="1.6" rx="0.4" fill={isNight ? "#4ADE80" : "#16A34A"} fillOpacity={isNight ? "0.7" : "0.65"} />
        <rect x="158.5" y="20.5" width="2.2" height="2.2" rx="0.4" fill={isNight ? "#4ADE80" : "#16A34A"} />
        <rect x="162.5" y="20.9" width="9" height="1.6" rx="0.4" fill={isNight ? "#86EFAC" : "#22C55E"} fillOpacity="0.6" />
        <rect x="158.5" y="25.5" width="2.2" height="2.2" rx="0.4" fill="#86EFAC" />
        <rect x="162.5" y="25.9" width="10.5" height="1.6" rx="0.4" fill="#4ADE80" fillOpacity="0.6" />
      </g>
    );
  }
  // Floor 3: Taller de desarrollo
  if (slot === 1) {
    // P3-B: Ingeniero B — code & modules whiteboard with notes
    return (
      <g>
        <rect
          x="133"
          y="9"
          width="46"
          height="26"
          rx="2"
          fill={isNight ? "#1E293B" : "#FFFFFF"}
          stroke={isNight ? "#475569" : "#94A3B8"}
          strokeWidth="0.9"
        />
        <text x="136.5" y="20" fontSize="8" fontWeight="600" fill={isNight ? "#93C5FD" : "#1E3A8A"} fontFamily="monospace">{"{}"}</text>
        <line x1="149" y1="14.5" x2="165" y2="14.5" stroke={busy ? (isNight ? "#60A5FA" : "#2563EB") : (isNight ? "#CBD5E1" : "#475569")} strokeWidth="1.2" />
        <line x1="152" y1="18.5" x2="171" y2="18.5" stroke={isNight ? "#94A3B8" : "#64748B"} strokeWidth="1.1" />
        <line x1="152" y1="22.5" x2="163" y2="22.5" stroke={busy ? (isNight ? "#2DD4BF" : "#0F766E") : (isNight ? "#64748B" : "#94A3B8")} strokeWidth="1.1" />
        <rect x="137" y="25.5" width="9.5" height="6.2" rx="0.6" fill={isNight ? "#3A2A14" : "#FEF3C7"} stroke={isNight ? "#F59E0B" : "#D97706"} strokeWidth="0.5" />
        <rect x="149" y="25.5" width="11" height="6.2" rx="0.6" fill={isNight ? "#1E3A5F" : "#DBEAFE"} stroke="#60A5FA" strokeWidth="0.5" />
      </g>
    );
  }
  // P3-A: Ingeniero A — modern technical bookshelf & binders
  return (
    <g>
      <rect x="135" y="18" width="40" height="2.4" rx="0.8" fill="#8C6E52" />
      <rect x="138" y="8" width="4.4" height="10" rx="0.5" fill="#1E3A5F" />
      <rect x="143.4" y="9.5" width="3.9" height="8.5" rx="0.5" fill="#2563EB" />
      <rect x="148.3" y="7.5" width="4.8" height="10.5" rx="0.5" fill="#475569" />
      <rect x="154.6" y="10" width="4.4" height="8" rx="0.5" fill="#0F766E" />
      <rect x="160.5" y="9" width="4.8" height="9" rx="0.5" fill="#B45309" />
      <rect x="135" y="32.5" width="40" height="2.4" rx="0.8" fill="#8C6E52" />
      <rect x="139" y="23.5" width="5.2" height="9" rx="0.5" fill="#334155" />
      <rect x="145.2" y="24.5" width="4.4" height="8" rx="0.5" fill="#64748B" />
      <rect x="151.5" y="25.5" width="10.5" height="7" rx="0.7" fill="#B45309" fillOpacity="0.82" />
    </g>
  );
}

/**
 * Richly detailed modern office cutaway featuring a realistic desk,
 * ergonomic mesh chair, dual monitors, desk lamp, coffee mug,
 * outdoor sky window, and an animated realistic professional.
 */
export function DetailedOfficeRoom({
  agent,
  floorId,
  styleIndex,
  slot,
  floorWorkState,
  courierOut,
  receivingHandoff,
  skyState,
}: {
  agent: AgentInfo;
  floorId: number;
  styleIndex: number;
  slot?: 0 | 1;
  floorWorkState: FloorWorkState;
  courierOut: boolean;
  receivingHandoff: boolean;
  skyState: LiveSkyState;
}) {
  const resolvedSlot: 0 | 1 = slot ?? ((Math.abs(styleIndex) % 2) as 0 | 1);
  const s = getWorkerStyle(styleIndex);
  const { preset: sky, themeId: skyTheme, isNight, isTwilight } = skyState;
  const isSunset = isTwilight;

  const busy = agent.state === "Working" || floorWorkState === "working";
  const handoff = agent.state === "Handoff" || receivingHandoff;
  const errored = floorWorkState === "error";
  const approved = floorWorkState === "approved";
  const reviewing = floorWorkState === "review";

  const delay = `${-(styleIndex % 5) * 0.4}s`;
  const roomStateLabel = getFloorActivityLabel(
    floorId,
    floorWorkState,
    courierOut,
    receivingHandoff
  );

  // Subtle floor elevation & left/right studio luminance shift
  const defaultDayWalls = resolvedSlot === 0
    ? ["#F4F5F7", "#F5F7F9", "#F6F8FA", "#F7F9FB", "#F8FAFC", "#F9FBFD"]
    : ["#F1F4F7", "#F2F5F8", "#F3F6F9", "#F4F7FA", "#F5F8FB", "#F6F9FC"];
  const defaultNightWalls = resolvedSlot === 0
    ? ["#1A2334", "#1B2536", "#1C2638", "#1D283B", "#1E293D", "#1F2B40"]
    : ["#172030", "#182233", "#192335", "#1A2538", "#1B263A", "#1C283D"];
  const elevationIdx = Math.max(0, Math.min(5, floorId - 1));

  const wallBg = errored
    ? isNight ? "#2A1215" : "#FEF2F2"
    : isNight
      ? defaultNightWalls[elevationIdx]
      : isSunset
        ? resolvedSlot === 0 ? "#FBF6F1" : "#F6F2EE"
        : busy
          ? resolvedSlot === 0 ? "#EFF6FF" : "#EDF4FC"
          : approved
            ? resolvedSlot === 0 ? "#F0FDF4" : "#ECF8F1"
            : defaultDayWalls[elevationIdx];

  const borderClass = errored
    ? "border-[#FCA5A5]"
    : busy
      ? "border-[#93C5FD]"
      : reviewing
        ? "border-[#FCD34D]"
        : approved
          ? "border-[#86EFAC]"
          : isNight
            ? "border-[#334155]"
            : "border-[#CBD5E1]";

  const badgeTextColor = errored
    ? isNight ? "text-[#FCA5A5]" : "text-[#B91C1C]"
    : busy || courierOut
      ? isNight ? "text-[#93C5FD]" : "text-[#1D4ED8]"
      : handoff || reviewing
        ? isNight ? "text-[#FCD34D]" : "text-[#B45309]"
        : approved
          ? isNight ? "text-[#86EFAC]" : "text-[#15803D]"
          : isNight ? "text-[#94A3B8]" : "text-[#64748B]";

  const captionBg = isNight ? "bg-[#0F172A]/95 border-[#334155]" : "bg-[#FFFFFF]/95 border-[#E2E8F0]/90";
  const captionTitle = isNight ? "text-[#F1F5F9]" : "text-[#0F172A]";

  return (
    <div
      title={`${agent.name} (${agent.role}): ${roomStateLabel}${agent.file ? ` · ${agent.file}` : ""}`}
      className={`group relative overflow-hidden rounded-lg border transition-colors ${borderClass}`}
      style={{ backgroundColor: wallBg }}
    >
      {/* Clean top room nameplate */}
      <div className={`flex items-center justify-between gap-2 border-b px-2 py-px ${captionBg}`}>
        <span className={`truncate text-[11px] font-semibold leading-tight ${captionTitle}`}>
          {agent.role}
        </span>
        <span className={`inline-flex items-center gap-1 text-[10px] font-medium leading-tight whitespace-nowrap shrink-0 ${badgeTextColor}`}>
          {busy && !courierOut && (
            <Loader2 className="w-2.5 h-2.5 animate-spin" aria-hidden="true" />
          )}
          {approved && <Check className="w-2.5 h-2.5" aria-hidden="true" />}
          {roomStateLabel}
        </span>
      </div>

      {/* High-resolution full-width architectural studio cutaway */}
      <svg
        viewBox="0 0 360 90"
        preserveAspectRatio="xMidYMid meet"
        className="block h-[50px] sm:h-[46px] md:h-[42px] [@media(min-height:820px)]:h-[50px] [@media(min-height:920px)]:h-[58px] w-full overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`win-${floorId}-${styleIndex}-${skyTheme}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={sky.skyTop} stopOpacity={isNight ? "0.96" : "0.62"} />
            <stop offset="100%" stopColor={sky.skyBottom} stopOpacity={isNight ? "0.88" : "0.78"} />
          </linearGradient>
          <linearGradient id={`desk-top-${floorId}-${styleIndex}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#C29669" />
            <stop offset="55%" stopColor="#A0754D" />
            <stop offset="100%" stopColor="#7C5634" />
          </linearGradient>
          <linearGradient id={`lamp-cone-${floorId}-${styleIndex}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={busy ? "#60A5FA" : "#FDE68A"} stopOpacity={isNight ? "0.38" : "0.24"} />
            <stop offset="100%" stopColor={busy ? "#60A5FA" : "#FDE68A"} stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`w-skin-${floorId}-${styleIndex}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={s.skinLight} />
            <stop offset="58%" stopColor={s.skin} />
            <stop offset="100%" stopColor={s.skinShadow} />
          </linearGradient>
          <linearGradient id={`w-coat-${floorId}-${styleIndex}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={s.jacketLight} />
            <stop offset="55%" stopColor={s.jacket} />
            <stop offset="100%" stopColor={s.jacketShade} />
          </linearGradient>
          <radialGradient id={`mon-glow-${floorId}-${styleIndex}`} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={busy ? "#60A5FA" : "#93C5FD"} stopOpacity={busy ? "0.28" : "0.09"} />
            <stop offset="100%" stopColor="#60A5FA" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Continuous full-width architectural wainscot wall paneling */}
        <rect x="-160" y="68" width="680" height="13" fill={isNight ? "#0F172A" : "#E2E8F0"} fillOpacity="0.72" />
        {/* Continuous full-width hardwood floor slab & baseboard molding */}
        <rect x="-160" y="81" width="680" height="10" fill={isNight ? "#020617" : "#CBD5E1"} />
        <line x1="-160" y1="81" x2="520" y2="81" stroke={isNight ? "#475569" : "#94A3B8"} strokeWidth="1" />

        {/* Subtle acoustic walnut wall slats on far left */}
        <g opacity={isNight ? "0.35" : "0.22"}>
          {[10, 15, 20, 25].map((sx) => (
            <rect key={sx} x={sx} y="8" width="2.2" height="60" rx="0.6" fill="#927456" />
          ))}
        </g>

        {/* Wide panoramic glass window looking out onto the real live sky */}
        <g>
          <rect x="34" y="8" width="90" height="46" rx="2" fill={`url(#win-${floorId}-${styleIndex}-${skyTheme})`} stroke="#94A3B8" strokeWidth="1" />
          {/* Distant skyline silhouettes visible through office window */}
          <rect x="39" y="34" width="11" height="20" fill={sky.cityFar} fillOpacity="0.48" />
          <rect x="53" y="27" width="13" height="27" fill={sky.cityNear} fillOpacity="0.48" />
          <rect x="70" y="36" width="12" height="18" fill={sky.cityFar} fillOpacity="0.42" />
          <rect x="86" y="30" width="14" height="24" fill={sky.cityNear} fillOpacity="0.45" />
          <rect x="104" y="35" width="13" height="19" fill={sky.cityFar} fillOpacity="0.4" />
          {/* Diagonal glass sheen & mullions */}
          <polygon points="36,8 56,8 36,38" fill="#FFFFFF" fillOpacity={isNight ? "0.08" : "0.28"} />
          <line x1="64" y1="8" x2="64" y2="54" stroke="#FFFFFF" strokeOpacity={isNight ? "0.26" : "0.82"} strokeWidth="1.1" />
          <line x1="94" y1="8" x2="94" y2="54" stroke="#FFFFFF" strokeOpacity={isNight ? "0.26" : "0.82"} strokeWidth="1.1" />
          <line x1="34" y1="31" x2="124" y2="31" stroke="#FFFFFF" strokeOpacity={isNight ? "0.26" : "0.82"} strokeWidth="1" />
        </g>

        {/* Grounded contact shadows beneath side chair, workstation & plant */}
        <ellipse cx="144" cy="81.6" rx="19" ry="2.2" fill="#0F172A" fillOpacity={isNight ? "0.45" : "0.14"} />
        <ellipse cx="212" cy="81.6" rx="48" ry="2.2" fill="#0F172A" fillOpacity={isNight ? "0.45" : "0.13"} />
        <ellipse cx="340" cy="81.6" rx="11" ry="1.9" fill="#0F172A" fillOpacity={isNight ? "0.4" : "0.14"} />

        {/* Floor- & specialist-specific architectural department prop */}
        <g transform="translate(131, 4) scale(1.06)">
          <DepartmentPropDetailed floorId={floorId} busy={busy} slot={resolvedSlot} isNight={isNight} />
        </g>

        {/* Center studio workstation & realistic seated professional */}
        <g transform="translate(72, 0)">
          {/* Ceiling recessed pendant light & soft ambient glow cone */}
          <line x1="122" y1="0" x2="122" y2="7" stroke="#64748B" strokeWidth="1.2" />
          <path
            d="M106 7 H138 L132 12 H112 Z"
            fill={
              errored
                ? "#DC2626"
                : busy
                  ? "#1D4ED8"
                  : handoff || reviewing
                    ? "#D97706"
                    : approved
                      ? "#16A34A"
                      : isNight
                        ? "#F59E0B"
                        : "#475569"
            }
          />
          {(busy || isNight || isSunset) && (
            <polygon points="109,12 135,12 178,66 66,66" fill={`url(#lamp-cone-${floorId}-${styleIndex})`} />
          )}

          {/* Executive ergonomic mesh chair (sculpted headrest, lumbar curve, 5-star chrome casters) */}
          <g>
            <line x1="56" y1="79.5" x2="82" y2="79.5" stroke="#334155" strokeWidth="2.2" strokeLinecap="round" />
            <circle cx="56" cy="80.8" r="1.9" fill="#0F172A" />
            <circle cx="69" cy="80.8" r="1.9" fill="#0F172A" />
            <circle cx="82" cy="80.8" r="1.9" fill="#0F172A" />
            <rect x="66.5" y="67" width="4.6" height="12.5" rx="1" fill="#64748B" />
            <rect x="67.8" y="67" width="1.2" height="12.5" fill="#CBD5E1" fillOpacity="0.6" />
            {/* Contoured cushion */}
            <rect x="57" y="63" width="23" height="5.2" rx="2.4" fill="#1E293B" />
            <rect x="58.5" y="63.5" width="20" height="1.6" rx="0.8" fill="#475569" fillOpacity="0.6" />
            {/* Sculpted mesh backrest + curved lumbar bar + headrest */}
            <path d="M52 38 C51 34, 58 33.5, 59 38 L61 63 H54.5 Z" fill="#1E293B" />
            <path d="M53.5 39.5 L57.5 39.5 L59 61 H55.5 Z" fill="#475569" fillOpacity="0.55" />
            <rect x="50.5" y="29.5" width="8.5" height="4.8" rx="2" fill="#334155" />
            {/* T-armrest */}
            <path d="M62 54 H72" stroke="#0F172A" strokeWidth="2.4" strokeLinecap="round" />
          </g>

          {/* Sculpted, realistically shaded seated executive worker */}
          {!courierOut && (
            <g
              className={
                busy
                  ? ""
                  : handoff
                    ? "tm-worker-handoff"
                    : "tm-worker-idle"
              }
              style={{ animationDelay: delay }}
            >
              {/* Shaded trousers & leather loafers */}
              <path d="M62 63.5 L80 63.5 L85.5 78.5 L78.5 78.5 L74.5 68.5 L62 68.5 Z" fill={s.pants} />
              <line x1="77" y1="68" x2="81" y2="78" stroke="#334155" strokeWidth="1" opacity="0.55" />
              <path d="M78 78 C79 76.2, 87 76.5, 89.5 79.4 L89 81.2 H77.5 Z" fill={s.shoe} />
              <path d="M80 78.2 Q84 77.6 87 79" stroke="#64748B" strokeWidth="0.6" fill="none" opacity="0.45" />

              {/* Tailored blazer torso with directional shading & lapel */}
              <path
                d={
                  handoff
                    ? "M59 38 C59.4 33, 74 32.5, 76.5 38 L78 62.5 H59.5 Z"
                    : "M59 42.5 C59.5 37.5, 74.5 37, 77 42.5 L78.5 64 H59.5 Z"
                }
                fill={`url(#w-coat-${floorId}-${styleIndex})`}
              />
              {/* Shirt collar & silk tie peek */}
              <polygon
                points={handoff ? "67.5,33.2 75.5,33.8 74.5,43.5" : "67.8,37.8 75.8,38.4 74.8,48"}
                fill={s.shirt}
              />
              {s.tie && (
                <polygon
                  points={handoff ? "71.8,36 74,36.5 74.2,45 72.2,45" : "72,40.5 74.2,41 74.4,49.5 72.4,49.5"}
                  fill={s.accent}
                />
              )}
              {/* Blazer front lapel crease */}
              <path
                d={handoff ? "M67 33.4 L73.2 46 L68.8 48 L64 38 Z" : "M67.2 38 L73.4 50.5 L69 52.5 L64.2 42.5 Z"}
                fill={s.jacketShade}
                fillOpacity="0.58"
              />
              {/* Neck with subtle clavicle shadow */}
              <rect x="66.2" y={handoff ? 28.5 : 33} width="5.8" height="6.8" rx="2.4" fill={s.skinShadow} />

              {/* Outer positioning wrapper keeps SVG translate isolated from CSS keyframe transform */}
              <g transform={`translate(69.5, ${handoff ? 21.5 : 26})`}>
                <g
                  className={busy ? "tm-worker-working-head" : ""}
                  style={{ animationDelay: delay }}
                >
                  {/* Ear */}
                  <ellipse cx="-5.8" cy="1.8" rx="1.6" ry="2.5" fill={s.skinShadow} />
                  {/* Cranium + jawline */}
                  <path
                    d="M-6.4 -1.6 C-6.4 -8.2, 6.8 -8.2, 7.6 -1.4 L8.4 2.8 L7.6 5.4 C7.1 8.4, 3.8 10.2, 0.2 10.2 C-3.6 10.2, -6.2 8.2, -6.4 4.2 Z"
                    fill={`url(#w-skin-${floorId}-${styleIndex})`}
                  />
                  {s.beard && (
                    <path
                      d="M-1.5 5.4 C0.6 7.8, 4.4 8.2, 7.3 5.2 C6.9 8.4, 4.2 10.2, 0.2 10.2 C-2.4 10.2, -4.4 9.0, -5.4 7.0 C-3.4 7.2, -2.0 6.5, -1.5 5.4 Z"
                      fill={s.hair}
                      fillOpacity="0.34"
                    />
                  )}
                  <ellipse cx="2.5" cy="3.8" rx="1.7" ry="1.0" fill={s.cheek} fillOpacity="0.22" />
                  <WorkerHair style={s.hairStyle} color={s.hair} highlight={s.hairHighlight} yOffset={-1.4} facing="profile" />
                  {/* Brow */}
                  <path d="M2.2 -0.2 Q4.4 -1.1 6.4 -0.3" stroke={s.hair} strokeWidth="0.95" fill="none" strokeLinecap="round" />
                  {/* Realistic profile eye with sclera, iris, and specular highlight */}
                  <ellipse cx="4.5" cy="1.3" rx="1.5" ry="0.95" fill="#FFFFFF" />
                  <circle cx="5.0" cy="1.3" r="0.78" fill="#1F2937" />
                  <circle cx="5.25" cy="1.02" r="0.26" fill="#FFFFFF" />
                  {s.glasses && (
                    <g fill="#E0F2FE" fillOpacity="0.16" stroke="#334155" strokeWidth="0.82">
                      <rect x="2.6" y="-0.3" width="4.4" height="3.2" rx="1" />
                      <line x1="-5.2" y1="0.8" x2="2.6" y2="0.8" />
                    </g>
                  )}
                  {/* Sculpted nose bridge & mouth */}
                  <path d="M7.2 1.2 L8.7 4.2 Q7.9 4.9 6.6 4.7" fill={s.skin} stroke={s.skinShadow} strokeWidth="0.6" strokeLinejoin="round" />
                  <path d="M4.2 6.8 Q5.8 7.6 7.0 6.6" stroke={s.lip} strokeWidth="0.9" fill="none" strokeLinecap="round" />
                </g>
              </g>

              {/* Articulated upper arm, forearm, shirt cuff & sculpted hand */}
              {busy ? (
                <>
                  <g className="tm-worker-arm-l" style={{ animationDelay: delay }}>
                    <path d="M68 46.5 L83 54.5 L81.2 58.6 L65 52 Z" fill={s.jacket} />
                    <rect x="81.2" y="54.2" width="2.5" height="3.6" rx="0.6" transform="rotate(20 82 56)" fill={s.shirt} />
                    <ellipse cx="85.8" cy="57.2" rx="3.2" ry="1.8" fill={`url(#w-skin-${floorId}-${styleIndex})`} />
                  </g>
                  <g className="tm-worker-arm-r" style={{ animationDelay: delay }}>
                    <path d="M70 49 L87.5 55.6 L86 59.4 L68 54.5 Z" fill={s.jacketLight} />
                    <rect x="86" y="55.2" width="2.4" height="3.4" rx="0.6" transform="rotate(15 87 57)" fill={s.shirt} />
                    <ellipse cx="90.6" cy="58.0" rx="3.1" ry="1.7" fill={`url(#w-skin-${floorId}-${styleIndex})`} />
                  </g>
                </>
              ) : handoff ? (
                <>
                  <path d="M70 42 L86 44.5 L84.8 49 L68.5 47 Z" fill={s.jacket} />
                  <ellipse cx="87.2" cy="46.4" rx="2.8" ry="2.0" fill={`url(#w-skin-${floorId}-${styleIndex})`} />
                  <g transform="translate(85, 35)">
                    <rect x="0" y="3" width="16" height="11.5" rx="1.6" fill="#D97706" stroke="#92400E" strokeWidth="0.9" />
                    <path d="M1.4 3 V1.2 C1.4 0.5 1.8 0.2 2.5 0.2 H7.5 L8.8 3 Z" fill="#F59E0B" />
                    <rect x="3" y="6.2" width="10" height="1.4" rx="0.5" fill="#FEF3C7" />
                    <rect x="3" y="8.8" width="6.8" height="1.2" rx="0.5" fill="#FDE68A" />
                  </g>
                </>
              ) : (
                <>
                  <path d="M68 47.2 L82 54.5 L80.2 58.6 L65.5 52.5 Z" fill={s.jacket} />
                  <rect x="80.2" y="54.2" width="2.4" height="3.6" rx="0.6" transform="rotate(20 81 56)" fill={s.shirt} />
                  <ellipse cx="84.6" cy="57.0" rx="3.0" ry="1.7" fill={`url(#w-skin-${floorId}-${styleIndex})`} />
                </>
              )}
            </g>
          )}

          {/* Realistic walnut executive desk with beveled woodgrain, T-legs & brushed-steel drawer pedestal */}
          <g>
            <rect x="94" y="62" width="4.4" height="19" fill="#334155" />
            <rect x="89" y="79" width="15" height="2.4" rx="0.8" fill="#1E293B" />
            {/* Drawer pedestal on right */}
            <rect x="150" y="62" width="24" height="19" rx="1.2" fill="#475569" stroke="#334155" strokeWidth="0.8" />
            <rect x="153" y="64.8" width="18" height="5" rx="0.6" fill="#64748B" />
            <line x1="158.5" y1="67.3" x2="165.5" y2="67.3" stroke="#E2E8F0" strokeWidth="1" strokeLinecap="round" />
            <rect x="153" y="72" width="18" height="6.2" rx="0.6" fill="#64748B" />
            <line x1="158.5" y1="75" x2="165.5" y2="75" stroke="#E2E8F0" strokeWidth="1" strokeLinecap="round" />
            {/* Thick beveled walnut desktop slab */}
            <rect x="82" y="57.8" width="98" height="5" rx="1.4" fill={`url(#desk-top-${floorId}-${styleIndex})`} />
            <rect x="82" y="61.5" width="98" height="1.5" fill="#5D3F26" fillOpacity="0.68" />
          </g>

          {/* Subtle monitor light cast onto workspace */}
          {busy && (
            <ellipse cx="114" cy="48" rx="34" ry="18" fill={`url(#mon-glow-${floorId}-${styleIndex})`} />
          )}

          {/* Desk lamp variation: architect swing-arm (slot 0) vs minimalist dome (slot 1) */}
          {resolvedSlot === 0 ? (
            <g>
              <ellipse cx="169" cy="57.5" rx="5.2" ry="1.4" fill="#1E293B" />
              <path d="M169 57 L165 44 L154 38" fill="none" stroke="#475569" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              <polygon points="148,39.5 159,36.8 156.5,42" fill={busy || isNight ? "#F59E0B" : "#64748B"} />
            </g>
          ) : (
            <g>
              <ellipse cx="168" cy="57.5" rx="4.8" ry="1.3" fill="#334155" />
              <rect x="166.7" y="45" width="2.6" height="12.5" rx="0.8" fill="#64748B" />
              <path d="M159 45 C159 38.5 177 38.5 177 45 Z" fill={busy || isNight ? "#D97706" : "#475569"} />
              <line x1="161" y1="45" x2="175" y2="45" stroke={busy || isNight ? "#FDE68A" : "#94A3B8"} strokeWidth="1" />
            </g>
          )}

          {/* Stationery variation: espresso mug + flat notebook (slot 0) vs carafe + pen cup + tablet (slot 1) */}
          {resolvedSlot === 0 ? (
            <g>
              <rect x="151" y="52.6" width="5.6" height="5.2" rx="1" fill="#F8FAFC" stroke="#94A3B8" strokeWidth="0.7" />
              <path d="M156.8 53.8 Q159.4 55.2 156.8 56.6" fill="none" stroke="#94A3B8" strokeWidth="0.9" />
              <rect x="136" y="56.4" width="12" height="1.5" rx="0.4" fill="#F1F5F9" stroke="#94A3B8" strokeWidth="0.5" />
            </g>
          ) : (
            <g>
              <rect x="152.5" y="51.2" width="4.4" height="6.6" rx="0.8" fill="#E0F2FE" stroke="#64748B" strokeWidth="0.65" />
              <line x1="154" y1="49" x2="153.2" y2="51.2" stroke="#1E3A5F" strokeWidth="0.8" />
              <line x1="155.8" y1="48.5" x2="155.4" y2="51.2" stroke="#B45309" strokeWidth="0.8" />
              <rect x="136" y="55.6" width="13.5" height="2.2" rx="0.6" fill="#334155" />
              <rect x="137.2" y="56.2" width="11" height="0.8" rx="0.2" fill="#93C5FD" fillOpacity="0.6" />
            </g>
          )}

          {/* Dual ultra-thin aluminum monitors */}
          <g>
            <rect x="120" y="53.5" width="14" height="4.4" fill="#94A3B8" />
            <rect x="116" y="56.4" width="22" height="1.6" rx="0.6" fill="#64748B" />
            {/* Primary wide monitor */}
            <rect x="106" y="32" width="30" height="21.5" rx="1.8" fill="#0F172A" stroke="#CBD5E1" strokeWidth="1" />
            {/* Secondary vertical angled display */}
            <rect x="138" y="34" width="14" height="19.5" rx="1.4" fill="#1E293B" stroke="#94A3B8" strokeWidth="0.9" />

            {busy ? (
              resolvedSlot === 0 ? (
                <>
                  <line x1="110" y1="38" x2="127" y2="38" stroke="#60A5FA" strokeWidth="1.6" className="tm-code-line-a" />
                  <line x1="110" y1="42.5" x2="132" y2="42.5" stroke="#93C5FD" strokeWidth="1.6" className="tm-code-line-b" />
                  <line x1="110" y1="47" x2="123" y2="47" stroke="#34D399" strokeWidth="1.6" className="tm-code-line-a" />
                  <rect x="140.5" y="38" width="9" height="4.5" rx="0.6" fill="#3B82F6" fillOpacity="0.65" />
                  <line x1="140.5" y1="46" x2="149.5" y2="46" stroke="#60A5FA" strokeWidth="1.2" />
                </>
              ) : (
                <>
                  {/* Split metrics bars + status checklist on slot 1 active display */}
                  <rect x="110.5" y="42" width="3.2" height="7" rx="0.4" fill="#60A5FA" className="tm-code-line-a" />
                  <rect x="115.2" y="37.5" width="3.2" height="11.5" rx="0.4" fill="#34D399" className="tm-code-line-b" />
                  <rect x="119.9" y="40" width="3.2" height="9" rx="0.4" fill="#93C5FD" className="tm-code-line-a" />
                  <line x1="125.5" y1="39" x2="133" y2="39" stroke="#FBBF24" strokeWidth="1.4" />
                  <line x1="125.5" y1="43.5" x2="132" y2="43.5" stroke="#93C5FD" strokeWidth="1.4" />
                  <line x1="125.5" y1="48" x2="130" y2="48" stroke="#60A5FA" strokeWidth="1.4" />
                  <circle cx="145" cy="40.5" r="2.6" fill="#38BDF8" fillOpacity="0.78" />
                  <line x1="140.8" y1="47.5" x2="149.2" y2="47.5" stroke="#4ADE80" strokeWidth="1.2" />
                </>
              )
            ) : approved ? (
              <>
                <path
                  d="M115 43 L119.5 47.2 L127.5 38.2"
                  fill="none"
                  stroke="#4ADE80"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle cx="145" cy="43.5" r="3.2" fill="#22C55E" fillOpacity="0.72" />
              </>
            ) : errored ? (
              <path
                d="M116 38.5 L125.5 48 M125.5 38.5 L116 48"
                stroke="#F87171"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            ) : (
              <>
                <line x1="110" y1="39.5" x2="125" y2="39.5" stroke="#475569" strokeWidth="1.4" />
                <line x1="110" y1="44" x2="120" y2="44" stroke="#334155" strokeWidth="1.4" />
                <line x1="140.5" y1="41" x2="148.5" y2="41" stroke="#475569" strokeWidth="1.2" />
              </>
            )}
          </g>

          {/* Mechanical keyboard & ergonomic wireless mouse */}
          <rect x="86" y="55.6" width="16.5" height="2.4" rx="0.7" fill="#334155" />
          <ellipse cx="107.5" cy="56.6" rx="2.7" ry="1.3" fill="#475569" />

          {/* Subtle dossier note left behind when worker rides elevator */}
          {courierOut && (
            <rect x="86" y="53.4" width="10" height="3" rx="0.5" fill="#FEF3C7" stroke="#F59E0B" strokeWidth="0.7" />
          )}
        </g>

        {/* Corner plant variation: fiddle-leaf fig (slot 0) vs architectural snake plant (slot 1) */}
        {resolvedSlot === 0 ? (
          <g>
            <path d="M333 68 H347 L345 81 H335 Z" fill="#E2E8F0" stroke="#94A3B8" strokeWidth="0.9" />
            <line x1="340" y1="68" x2="340" y2="54" stroke="#1E4D3B" strokeWidth="1.5" />
            <ellipse cx="335" cy="56" rx="5.5" ry="3.2" transform="rotate(-24 335 56)" fill="#1E4D3B" />
            <ellipse cx="345" cy="54" rx="5.8" ry="3.4" transform="rotate(20 345 54)" fill="#2D6A4F" />
            <ellipse cx="340" cy="49" rx="4.6" ry="3.8" fill="#40916C" />
          </g>
        ) : (
          <g>
            <path d="M333.5 67 H346.5 L344.5 81 H335.5 Z" fill="#334155" stroke="#475569" strokeWidth="0.8" />
            <path d="M336.5 67 L334 50 L338.8 67 Z" fill="#1E4D3B" />
            <path d="M340 67 L340 44 L343 67 Z" fill="#2D6A4F" />
            <path d="M343.5 67 L346.5 52 L341.8 67 Z" fill="#40916C" />
          </g>
        )}
      </svg>
    </div>
  );
}
