import type { ElevatorTrip } from "../../types";
import {
  computeElevatorGeometry,
  isElevatorDoorOpen,
  type LiveSkyState,
} from "../../lib/buildingPhysics";
import { WorkerHair, getWorkerStyle } from "./workerStyles";

/**
 * High-detail, realistically shaded executive courier riding inside the centered glass elevator.
 */
export function StandingCourierSvg({
  styleIndex,
  delivering,
}: {
  styleIndex: number;
  delivering: boolean;
}) {
  const s = getWorkerStyle(styleIndex);
  const uid = `courier-${styleIndex}`;
  return (
    <svg
      viewBox="0 0 60 88"
      className={`h-[66%] max-h-[58px] w-auto ${delivering ? "vt-courier-deliver" : ""}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${uid}-skin`} x1="16" y1="6" x2="36" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={s.skinLight} />
          <stop offset="55%" stopColor={s.skin} />
          <stop offset="100%" stopColor={s.skinShadow} />
        </linearGradient>
        <linearGradient id={`${uid}-coat`} x1="12" y1="28" x2="38" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={s.jacketLight} />
          <stop offset="52%" stopColor={s.jacket} />
          <stop offset="100%" stopColor={s.jacketShade} />
        </linearGradient>
        <linearGradient id={`${uid}-folder`} x1="34" y1="36" x2="54" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#B45309" />
        </linearGradient>
      </defs>

      {/* Soft floor contact shadow */}
      <ellipse cx="26" cy="83.5" rx="14" ry="2.6" fill="#0F172A" fillOpacity="0.28" />

      {/* Polished leather dress shoes */}
      <path d="M14 80.5 C14 78.2, 22 78.5, 24.5 81.2 L24 83.2 H13.5 Z" fill={s.shoe} />
      <path d="M26 80.5 C26 78.2, 34 78.5, 36.5 81.2 L36 83.2 H25.5 Z" fill={s.shoe} />
      <path d="M16 80.2 Q19 79.4 22 80.8" stroke="#64748B" strokeWidth="0.7" fill="none" opacity="0.55" />
      <path d="M28 80.2 Q31 79.4 34 80.8" stroke="#64748B" strokeWidth="0.7" fill="none" opacity="0.55" />

      {/* Tailored creased trousers */}
      <path d="M16.5 55 H25 L24 80 H16.5 Z" fill={s.pants} />
      <path d="M25.5 55 H34 L34.5 80 H27 Z" fill={s.pants} />
      <line x1="20.4" y1="57" x2="20" y2="79" stroke="#334155" strokeWidth="0.9" opacity="0.55" />
      <line x1="30.2" y1="57" x2="31" y2="79" stroke="#334155" strokeWidth="0.9" opacity="0.55" />

      {/* Tailored blazer torso with sloping natural shoulders & lapels */}
      <path d="M12.5 34 C12.8 29.2, 18.5 27.2, 25.5 27.2 C32.5 27.2, 38.2 29.2, 38.6 34 L37.8 57.5 H13.2 Z" fill={`url(#${uid}-coat)`} />
      {/* Back sleeve left */}
      <path d="M12.6 33.5 L9.8 52 L14.5 53 L16.2 38 Z" fill={s.jacketShade} />
      <rect x="9.8" y="51.2" width="4.6" height="2.4" rx="0.8" fill={s.shirt} />
      <ellipse cx="12.2" cy="55.2" rx="2.3" ry="2.8" fill={`url(#${uid}-skin)`} />

      {/* Crisp shirt, collar points & silk tie / scarf */}
      <polygon points="20.4,27.6 30.6,27.6 25.5,42" fill={s.shirt} />
      <path d="M20.2 27.5 L25.5 33 L23 35 L18.5 29 Z" fill="#E2E8F0" />
      <path d="M30.8 27.5 L25.5 33 L28 35 L32.5 29 Z" fill="#E2E8F0" />
      {s.tie && (
        <>
          <polygon points="24,29.5 27,29.5 26.6,32.5 24.4,32.5" fill={s.accent} />
          <polygon points="24.5,32.5 26.5,32.5 27.6,43.5 25.5,46 23.4,43.5" fill={s.accent} />
        </>
      )}
      {/* Sculpted blazer lapels */}
      <path d="M20.2 27.6 L24.8 46.5 L19.4 45.5 L16 32 Z" fill={s.jacketShade} fillOpacity="0.65" />
      <path d="M30.8 27.6 L26.2 46.5 L31.6 45.5 L35 32 Z" fill={s.jacketShade} fillOpacity="0.65" />
      {/* Subtle pocket badge / square */}
      <rect x="29.5" y="38.2" width="5.2" height="1.8" rx="0.4" fill={s.shirt} fillOpacity="0.88" />
      {/* Blazer button & waist seam */}
      <circle cx="25.5" cy="48.5" r="1.2" fill="#0F172A" stroke="#64748B" strokeWidth="0.4" />
      <rect x="23" y="55" width="5" height="1.6" rx="0.4" fill="#0F172A" />

      {/* Neck with chin shadow */}
      <rect x="22" y="21.5" width="7" height="7.5" rx="2.6" fill={s.skinShadow} />
      <path d="M22 23.2 Q25.5 26.5 29 23.2" fill="#7C4D3A" fillOpacity="0.32" />

      {/* Sculpted head & expressive face */}
      <g transform="translate(25.5, 14.5)">
        <ellipse cx="-7.6" cy="1.8" rx="1.7" ry="2.6" fill={s.skinShadow} />
        <ellipse cx="7.6" cy="1.8" rx="1.7" ry="2.6" fill={s.skin} />
        <path
          d="M-7.4 -1 C-7.4 -9, 7.4 -9, 7.4 -1 L7.1 3.8 C6.8 8.2, 3.6 10.6, 0 10.6 C-3.6 10.6, -6.8 8.2, -7.1 3.8 Z"
          fill={`url(#${uid}-skin)`}
        />
        {s.beard && (
          <path
            d="M-6.6 3.8 C-6.2 8.2, -3.2 10.5, 0 10.5 C3.2 10.5, 6.2 8.2, 6.6 3.8 C5.6 6.4, 3 7.5, 0 7.5 C-3 7.5, -5.6 6.4, -6.6 3.8 Z"
            fill={s.hair}
            fillOpacity="0.36"
          />
        )}
        <ellipse cx="-4.2" cy="3.6" rx="1.8" ry="1.0" fill={s.cheek} fillOpacity="0.24" />
        <ellipse cx="4.2" cy="3.6" rx="1.8" ry="1.0" fill={s.cheek} fillOpacity="0.24" />
        <WorkerHair style={s.hairStyle} color={s.hair} highlight={s.hairHighlight} yOffset={-0.6} facing="front" />
        {/* Eyebrows */}
        <path d="M-5.2 -0.6 Q-3.2 -1.6 -1.5 -0.7" stroke={s.hair} strokeWidth="0.9" fill="none" strokeLinecap="round" />
        <path d="M1.5 -0.7 Q3.2 -1.6 5.2 -0.6" stroke={s.hair} strokeWidth="0.9" fill="none" strokeLinecap="round" />
        {/* Sclera + iris + glint eyes */}
        <ellipse cx="-3.1" cy="1.1" rx="1.45" ry="0.95" fill="#FFFFFF" />
        <ellipse cx="3.1" cy="1.1" rx="1.45" ry="0.95" fill="#FFFFFF" />
        <circle cx="-2.9" cy="1.1" r="0.82" fill="#1F2937" />
        <circle cx="3.3" cy="1.1" r="0.82" fill="#1F2937" />
        <circle cx="-2.65" cy="0.8" r="0.28" fill="#FFFFFF" />
        <circle cx="3.55" cy="0.8" r="0.28" fill="#FFFFFF" />
        {s.glasses && (
          <g fill="#E0F2FE" fillOpacity="0.16" stroke="#334155" strokeWidth="0.72">
            <rect x="-5.4" y="-0.6" width="4.4" height="3.2" rx="1" />
            <rect x="1.0" y="-0.6" width="4.4" height="3.2" rx="1" />
            <line x1="-1.0" y1="0.8" x2="1.0" y2="0.8" />
          </g>
        )}
        {/* Nose & subtle smile */}
        <path d="M0 0.8 L-0.5 4.2 Q0.2 4.8 1.0 4.2" stroke={s.skinShadow} strokeWidth="0.75" fill="none" strokeLinecap="round" />
        <path d="M-2.2 6.6 Q0 8.1 2.2 6.6" stroke={s.lip} strokeWidth="0.95" fill="none" strokeLinecap="round" />
      </g>

      {/* Right articulated arm gripping realistic amber leather project dossier */}
      <path d="M35.5 34.5 L42.5 45 L39 48.2 L32 41 Z" fill={s.jacket} />
      <g transform="translate(34, 34)">
        <rect x="2" y="4" width="20" height="14.5" rx="2" fill={`url(#${uid}-folder)`} stroke="#92400E" strokeWidth="0.9" />
        <path d="M3.5 4 V2.2 C3.5 1.3 4.1 0.8 5 0.8 H11 L12.5 4 Z" fill="#FBBF24" stroke="#92400E" strokeWidth="0.7" />
        <rect x="4.5" y="7.5" width="12.5" height="1.5" rx="0.5" fill="#FFFBEB" fillOpacity="0.9" />
        <rect x="4.5" y="10.8" width="9" height="1.3" rx="0.5" fill="#FEF3C7" fillOpacity="0.8" />
        <circle cx="17.8" cy="12" r="1.4" fill="#78350F" />
        <circle cx="17.8" cy="12" r="0.6" fill="#FDE68A" />
      </g>
      <ellipse cx="40.2" cy="46.2" rx="2.6" ry="2.2" fill={`url(#${uid}-skin)`} />
    </svg>
  );
}

/**
 * Centered high-detail glass elevator shaft with:
 * - Rooftop traction sheave pulley wheel (animates when cabin travels)
 * - Dual steel hoist cables anchored EXACTLY to the cabin center roof beam
 * - Counterweight gliding in opposite equilibrium along the side rail
 * - Sliding twin glass doors & realistic standing courier inside with folder
 */
export function CenteredElevatorShaft({
  elevatorFloor,
  elevatorTrip,
  hasActiveWork,
  skyState,
  isNight,
}: {
  elevatorFloor: number;
  elevatorTrip: ElevatorTrip | null;
  hasActiveWork: boolean;
  skyState?: LiveSkyState;
  isNight?: boolean;
}) {
  const geo = computeElevatorGeometry(elevatorFloor);
  const doorsOpen = isElevatorDoorOpen(elevatorTrip?.phase);
  const isMoving =
    elevatorTrip?.phase === "riding_up" || elevatorTrip?.phase === "returning_down";
  const courierInside = elevatorTrip !== null;
  const courierStyleIndex = elevatorTrip ? elevatorTrip.fromFloor * 2 : 0;
  const night = isNight ?? skyState?.isNight ?? false;

  return (
    <div
      aria-label={`Ascensor central en planta ${geo.clampedFloor}`}
      data-elevator-floor={geo.clampedFloor}
      data-elevator-phase={elevatorTrip?.phase ?? "idle"}
      className={`relative flex flex-col border-x-2 transition-colors ${
        night
          ? "border-[#334155] bg-gradient-to-b from-[#1E293B] via-[#152033] to-[#0F172A]"
          : "border-[#475569] bg-gradient-to-b from-[#CBD5E1]/90 via-[#E2E8F0]/80 to-[#CBD5E1]/90"
      }`}
    >
      {/* Shaft inner steel structural frame */}
      <div className="relative flex-1 overflow-hidden">
        {/* Horizontal landing threshold bars matching the 6 floors */}
        {[1, 2, 3, 4, 5].map((idx) => (
          <div
            key={idx}
            aria-hidden="true"
            className={`absolute inset-x-0 h-[2px] ${night ? "bg-[#334155]/90" : "bg-[#94A3B8]/80"}`}
            style={{ top: `${(idx * 100) / 6}%` }}
          />
        ))}

        {/* Twin brushed steel vertical guide rails */}
        <div
          aria-hidden="true"
          className={`absolute inset-y-0 left-2 w-[1.5px] bg-gradient-to-r ${
            night ? "from-[#475569]/75 to-[#64748B]/55" : "from-[#64748B]/75 to-[#94A3B8]/75"
          }`}
        />
        <div
          aria-hidden="true"
          className={`absolute inset-y-0 right-2 w-[1.5px] bg-gradient-to-r ${
            night ? "from-[#64748B]/55 to-[#475569]/75" : "from-[#94A3B8]/75 to-[#64748B]/75"
          }`}
        />

        {/* Integrated slim counterweight guide track & segmented steel block */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 right-[3px] w-[1px] ${night ? "bg-[#475569]/55" : "bg-[#64748B]/40"}`}
        />
        <div
          aria-hidden="true"
          className="tm-elevator-cabin absolute right-[1px] top-0 flex h-[calc(100%/6)] w-[5px] items-center justify-center"
          style={{
            transform: `translateY(${geo.counterweightSlotIndex * 100}%)`,
          }}
        >
          <div className="flex h-[48%] w-full flex-col justify-evenly rounded-[1px] border border-[#64748B]/65 bg-gradient-to-b from-[#94A3B8] via-[#64748B] to-[#475569]">
            <span className="h-[1px] w-full bg-[#CBD5E1]/45" />
            <span className="h-[1px] w-full bg-[#CBD5E1]/45" />
            <span className="h-[1px] w-full bg-[#CBD5E1]/45" />
          </div>
        </div>

        {/* Dynamic dual hoist cables DEAD-CENTERED directly onto the cabin roof shackle */}
        <div
          aria-hidden="true"
          className="tm-elevator-cable pointer-events-none absolute left-1/2 top-0 flex -translate-x-1/2 gap-[4px]"
          style={{
            height: `${geo.cableHeightPct}%`,
          }}
        >
          <span
            className={`h-full w-[1.6px] bg-gradient-to-b ${
              night ? "from-[#94A3B8]/80 via-[#64748B]/80 to-[#475569]" : "from-[#0F172A] via-[#334155] to-[#1E293B]"
            }`}
          />
          <span
            className={`h-full w-[1.6px] bg-gradient-to-b ${
              night ? "from-[#94A3B8]/80 via-[#64748B]/80 to-[#475569]" : "from-[#0F172A] via-[#334155] to-[#1E293B]"
            }`}
          />
        </div>

        {/* Moving glass & brushed-steel elevator cabin */}
        <div aria-hidden="true" className="relative h-full w-full">
          <div
            className="tm-elevator-cabin absolute inset-x-2 top-0 flex h-[calc(100%/6)] flex-col items-center justify-center"
            style={{
              transform: `translateY(${geo.slotIndex * 100}%)`,
            }}
          >
            {/* Center steel shackle anchor directly beneath dual cables */}
            <div className="relative z-20 flex h-[5px] w-[14px] shrink-0 items-center justify-center rounded-t-xs border border-[#0F172A] bg-[#334155]">
              <span className="h-[2.5px] w-[6px] rounded-full bg-[#CBD5E1]" />
            </div>

            {/* Proportional glass cabin enclosure */}
            <div
              className={`relative flex h-[78%] min-h-[60px] max-h-[96px] w-full flex-col items-center justify-end overflow-hidden rounded-md border-2 shadow-md transition-colors ${
                courierInside
                  ? "border-[#B45309] bg-gradient-to-b from-[#FEF3C7]/90 via-[#FFFBEB]/85 to-[#FDE68A]/70"
                  : hasActiveWork
                    ? "border-[#1D4ED8] bg-gradient-to-b from-[#DBEAFE]/92 via-[#EFF6FF]/90 to-[#BFDBFE]/75"
                    : night
                      ? "border-[#475569] bg-gradient-to-b from-[#1E293B] via-[#162032] to-[#0F172A]"
                      : "border-[#334155] bg-gradient-to-b from-[#F8FAFC]/95 via-[#FFFFFF]/90 to-[#E2E8F0]/85"
              }`}
            >
              {/* Warm interior ceiling LED strip */}
              <div
                className={`absolute inset-x-2 top-0.5 h-[2px] rounded-full ${
                  courierInside
                    ? "bg-[#F59E0B]"
                    : hasActiveWork
                      ? "bg-[#3B82F6]"
                      : night
                        ? "bg-[#FDE68A]/75 shadow-[0_0_6px_rgba(253,230,138,0.45)]"
                        : "bg-[#94A3B8]"
                }`}
              />
              {night && !courierInside && !hasActiveWork && (
                <div className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-gradient-to-b from-[#FDE68A]/18 to-transparent" />
              )}

              {/* Digital floor LED indicator */}
              <span
                className={`absolute top-2 font-mono text-[9px] font-bold tracking-tight tabular-nums leading-none px-1.5 py-0.5 rounded-xs ${
                  courierInside
                    ? "bg-[#92400E] text-[#FEF3C7]"
                    : night
                      ? "bg-[#020617]/90 text-[#E2E8F0] ring-1 ring-[#334155]"
                      : "bg-[#0F172A] text-[#F8FAFC]"
                }`}
              >
                P{geo.clampedFloor}
              </span>

              {/* Brushed steel horizontal handrail */}
              <div className={`pointer-events-none absolute inset-x-1 bottom-[24px] h-[1.5px] ${night ? "bg-[#64748B]/70" : "bg-[#64748B]/50"}`} />

              {/* Realistic standing worker inside the glass cabin carrying folder */}
              {courierInside && (
                <div className="relative z-10 mb-[2px]">
                  <StandingCourierSvg
                    styleIndex={courierStyleIndex}
                    delivering={elevatorTrip?.phase === "delivering"}
                  />
                </div>
              )}

              {/* Sliding twin glass doors */}
              <div
                className={`pointer-events-none absolute inset-y-0 left-0 w-1/2 border-r bg-gradient-to-r transition-transform duration-300 ${
                  night
                    ? "border-[#475569]/55 from-[#94A3B8]/12 to-[#38BDF8]/8"
                    : "border-[#64748B]/40 from-[#FFFFFF]/25 to-[#BAE6FD]/18"
                } ${
                  doorsOpen ? "-translate-x-[82%]" : "translate-x-0"
                }`}
              />
              <div
                className={`pointer-events-none absolute inset-y-0 right-0 w-1/2 border-l bg-gradient-to-l transition-transform duration-300 ${
                  night
                    ? "border-[#475569]/55 from-[#94A3B8]/12 to-[#38BDF8]/8"
                    : "border-[#64748B]/40 from-[#FFFFFF]/25 to-[#BAE6FD]/18"
                } ${
                  doorsOpen ? "translate-x-[82%]" : "translate-x-0"
                }`}
              />

              {/* Heavy steel cabin floor sill */}
              <div className="absolute inset-x-0 bottom-0 h-[3px] bg-[#1E293B]" />
            </div>
          </div>
        </div>
      </div>

      {/* Tiny visual pulse when pulley is hauling */}
      {isMoving && (
        <span className="sr-only">
          Ascensor desplazándose hacia la planta {geo.clampedFloor}
        </span>
      )}
    </div>
  );
}

/**
 * Rooftop traction pulley bay integrated 100% FLUSH inside the unified roofline cornice
 * so the elevator shaft never protrudes above the building wings.
 */
export function ElevatorPulleyHouse({ spinning }: { spinning: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="flex h-full items-center justify-center border-x-2 border-t-2 border-[#1E293B] bg-[#0F172A] px-2"
    >
      <div className="flex h-6 w-full items-center justify-center rounded-sm border border-[#475569]/80 bg-[#1E293B]">
        <svg viewBox="0 0 44 20" className="h-[18px] w-[40px]">
          {/* Horizontal traction rail beam */}
          <line x1="2" y1="3" x2="42" y2="3" stroke="#64748B" strokeWidth="1.2" />
          {/* Dual vertical hoist cable feed exiting dead-center into shaft */}
          <line x1="20.4" y1="10" x2="20.4" y2="20" stroke="#94A3B8" strokeWidth="1.4" />
          <line x1="23.6" y1="10" x2="23.6" y2="20" stroke="#94A3B8" strokeWidth="1.4" />
          {/* Subtle counterweight guide feed aligning with right channel */}
          <line x1="38.5" y1="3" x2="38.5" y2="20" stroke="#64748B" strokeWidth="0.9" strokeOpacity="0.65" />
          {/* Traction sheave wheel */}
          <g className={spinning ? "vt-pulley-spin" : ""} style={{ transformOrigin: "22px 10px" }}>
            <circle cx="22" cy="10" r="6.4" fill="#0F172A" stroke="#CBD5E1" strokeWidth="1.4" />
            <circle cx="22" cy="10" r="3.4" fill="none" stroke="#64748B" strokeWidth="0.9" />
            <line x1="22" y1="4" x2="22" y2="16" stroke="#94A3B8" strokeWidth="0.9" />
            <line x1="16" y1="10" x2="28" y2="10" stroke="#94A3B8" strokeWidth="0.9" />
            <circle cx="22" cy="10" r="1.8" fill="#60A5FA" />
          </g>
        </svg>
      </div>
    </div>
  );
}
