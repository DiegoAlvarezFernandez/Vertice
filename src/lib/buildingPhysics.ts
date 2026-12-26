import type { ElevatorTripPhase, FloorWorkState } from "../types";

export type SkyThemeId = "dawn" | "day" | "sunset" | "night";

export interface SkyThemePreset {
  id: SkyThemeId;
  label: string;
  skyTop: string;
  skyMid: string;
  skyBottom: string;
  sunColor: string;
  sunGlow: string;
  cloudOpacity: number;
  cloudTint: string;
  hillFar: string;
  hillNear: string;
  cityFar: string;
  cityNear: string;
  cityWindow: string;
  treeDark: string;
  treeLight: string;
  groundTop: string;
  groundBottom: string;
  starsOpacity: number;
  lampOpacity: number;
}

export interface LiveSkyState {
  themeId: SkyThemeId;
  preset: SkyThemePreset;
  /** Fractional hour in [0, 24) */
  hourDecimal: number;
  /** Horizontal celestial position in SVG coordinates [110..1090] */
  celestialX: number;
  /** Vertical celestial position in SVG coordinates [72..236] */
  celestialY: number;
  /** True when the moon is shown instead of the sun */
  isNight: boolean;
  /** True during dawn or sunset golden hour */
  isTwilight: boolean;
  /** 0 at deep night, 1 at bright midday */
  daylightFactor: number;
}

export const SKY_THEME_ORDER: SkyThemeId[] = ["dawn", "day", "sunset", "night"];

export const SKY_THEMES: Record<SkyThemeId, SkyThemePreset> = {
  dawn: {
    id: "dawn",
    label: "Amanecer",
    skyTop: "#334A6B",
    skyMid: "#A88D82",
    skyBottom: "#E6D7C8",
    sunColor: "#F6DFC0",
    sunGlow: "rgba(232, 186, 138, 0.42)",
    cloudOpacity: 0.42,
    cloudTint: "#F5ECE3",
    hillFar: "#738196",
    hillNear: "#4E5C70",
    cityFar: "#3E4A5C",
    cityNear: "#2A3444",
    cityWindow: "rgba(246, 223, 192, 0.52)",
    treeDark: "#243B35",
    treeLight: "#365249",
    groundTop: "#334155",
    groundBottom: "#182230",
    starsOpacity: 0.12,
    lampOpacity: 0.48,
  },
  day: {
    id: "day",
    label: "Día",
    skyTop: "#4B6B8A",
    skyMid: "#8FA8BD",
    skyBottom: "#D6E0E8",
    sunColor: "#F4F0E1",
    sunGlow: "rgba(244, 240, 225, 0.36)",
    cloudOpacity: 0.34,
    cloudTint: "#EDF2F7",
    hillFar: "#7E94A8",
    hillNear: "#5D7286",
    cityFar: "#4E6072",
    cityNear: "#364556",
    cityWindow: "rgba(226, 236, 245, 0.38)",
    treeDark: "#2A4038",
    treeLight: "#3F5A4F",
    groundTop: "#475569",
    groundBottom: "#1E293B",
    starsOpacity: 0,
    lampOpacity: 0,
  },
  sunset: {
    id: "sunset",
    label: "Atardecer",
    skyTop: "#1F2A44",
    skyMid: "#6E5262",
    skyBottom: "#C99872",
    sunColor: "#F2C69B",
    sunGlow: "rgba(217, 146, 95, 0.42)",
    cloudOpacity: 0.36,
    cloudTint: "#EED5BE",
    hillFar: "#4B4559",
    hillNear: "#333142",
    cityFar: "#2A2D3D",
    cityNear: "#1A202E",
    cityWindow: "rgba(245, 208, 130, 0.68)",
    treeDark: "#1C2E2B",
    treeLight: "#28403B",
    groundTop: "#27303F",
    groundBottom: "#0F172A",
    starsOpacity: 0.26,
    lampOpacity: 0.72,
  },
  night: {
    id: "night",
    label: "Noche",
    skyTop: "#070C18",
    skyMid: "#0E172A",
    skyBottom: "#1D283A",
    sunColor: "#DCE4EE",
    sunGlow: "rgba(148, 163, 184, 0.22)",
    cloudOpacity: 0.14,
    cloudTint: "#64748B",
    hillFar: "#1A2436",
    hillNear: "#111927",
    cityFar: "#172031",
    cityNear: "#0C1220",
    cityWindow: "rgba(242, 208, 128, 0.64)",
    treeDark: "#101E1E",
    treeLight: "#182D2B",
    groundTop: "#172030",
    groundBottom: "#070B14",
    starsOpacity: 0.72,
    lampOpacity: 0.95,
  },
};

interface RgbaColor {
  r: number;
  g: number;
  b: number;
  a: number;
}

interface SkyKeyframe {
  hour: number;
  preset: SkyThemePreset;
  daylightFactor: number;
}

const SKY_KEYFRAMES: SkyKeyframe[] = [
  { hour: 0, preset: SKY_THEMES.night, daylightFactor: 0 },
  { hour: 4.5, preset: SKY_THEMES.night, daylightFactor: 0 },
  { hour: 5.5, preset: SKY_THEMES.night, daylightFactor: 0.04 },
  { hour: 6.75, preset: SKY_THEMES.dawn, daylightFactor: 0.55 },
  { hour: 8.5, preset: SKY_THEMES.day, daylightFactor: 1 },
  { hour: 17, preset: SKY_THEMES.day, daylightFactor: 1 },
  { hour: 18.75, preset: SKY_THEMES.sunset, daylightFactor: 0.45 },
  { hour: 20.5, preset: SKY_THEMES.night, daylightFactor: 0.05 },
  { hour: 21.5, preset: SKY_THEMES.night, daylightFactor: 0 },
  { hour: 24, preset: SKY_THEMES.night, daylightFactor: 0 },
];

function lerpNumber(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

function parseHexColor(hex: string): RgbaColor {
  const clean = hex.trim().replace("#", "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return { r, g, b, a: 1 };
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return { r, g, b, a: 1 };
}

function parseRgbaColor(value: string): RgbaColor {
  if (value.trim().startsWith("#")) return parseHexColor(value);
  const match = value.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!match) return { r: 0, g: 0, b: 0, a: 1 };
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] !== undefined ? Number(match[4]) : 1,
  };
}

function toHexChannel(value: number): string {
  return Math.max(0, Math.min(255, Math.round(value)))
    .toString(16)
    .padStart(2, "0");
}

function lerpHexColor(fromHex: string, toHex: string, t: number): string {
  const a = parseHexColor(fromHex);
  const b = parseHexColor(toHex);
  return `#${toHexChannel(lerpNumber(a.r, b.r, t))}${toHexChannel(
    lerpNumber(a.g, b.g, t)
  )}${toHexChannel(lerpNumber(a.b, b.b, t))}`.toUpperCase();
}

function lerpRgbaColor(fromValue: string, toValue: string, t: number): string {
  const a = parseRgbaColor(fromValue);
  const b = parseRgbaColor(toValue);
  const r = Math.max(0, Math.min(255, Math.round(lerpNumber(a.r, b.r, t))));
  const g = Math.max(0, Math.min(255, Math.round(lerpNumber(a.g, b.g, t))));
  const bl = Math.max(0, Math.min(255, Math.round(lerpNumber(a.b, b.b, t))));
  const al = Math.max(0, Math.min(1, Number(lerpNumber(a.a, b.a, t).toFixed(3))));
  return `rgba(${r}, ${g}, ${bl}, ${al})`;
}

function roundOpacity(value: number): number {
  return Math.max(0, Math.min(1, Number(value.toFixed(3))));
}

function interpolateSkyPreset(
  a: SkyThemePreset,
  b: SkyThemePreset,
  t: number,
  themeId: SkyThemeId
): SkyThemePreset {
  return {
    id: themeId,
    label: SKY_THEMES[themeId].label,
    skyTop: lerpHexColor(a.skyTop, b.skyTop, t),
    skyMid: lerpHexColor(a.skyMid, b.skyMid, t),
    skyBottom: lerpHexColor(a.skyBottom, b.skyBottom, t),
    sunColor: lerpHexColor(a.sunColor, b.sunColor, t),
    sunGlow: lerpRgbaColor(a.sunGlow, b.sunGlow, t),
    cloudOpacity: roundOpacity(lerpNumber(a.cloudOpacity, b.cloudOpacity, t)),
    cloudTint: lerpHexColor(a.cloudTint, b.cloudTint, t),
    hillFar: lerpHexColor(a.hillFar, b.hillFar, t),
    hillNear: lerpHexColor(a.hillNear, b.hillNear, t),
    cityFar: lerpHexColor(a.cityFar, b.cityFar, t),
    cityNear: lerpHexColor(a.cityNear, b.cityNear, t),
    cityWindow: lerpRgbaColor(a.cityWindow, b.cityWindow, t),
    treeDark: lerpHexColor(a.treeDark, b.treeDark, t),
    treeLight: lerpHexColor(a.treeLight, b.treeLight, t),
    groundTop: lerpHexColor(a.groundTop, b.groundTop, t),
    groundBottom: lerpHexColor(a.groundBottom, b.groundBottom, t),
    starsOpacity: roundOpacity(lerpNumber(a.starsOpacity, b.starsOpacity, t)),
    lampOpacity: roundOpacity(lerpNumber(a.lampOpacity, b.lampOpacity, t)),
  };
}

/**
 * Resolves the automatic sky ambience and celestial sun/moon arc from a clock hour,
 * smoothly interpolating all sky, landscape, cloud, star, and lamp colors between:
 * - Dawn:   05:30 - 08:00
 * - Day:    08:00 - 17:30
 * - Sunset: 17:30 - 20:30
 * - Night:  20:30 - 05:30
 */
export function resolveSkyStateFromHour(rawHourDecimal: number): LiveSkyState {
  const hourDecimal = ((rawHourDecimal % 24) + 24) % 24;

  let themeId: SkyThemeId;
  if (hourDecimal >= 5.5 && hourDecimal < 8) {
    themeId = "dawn";
  } else if (hourDecimal >= 8 && hourDecimal < 17.5) {
    themeId = "day";
  } else if (hourDecimal >= 17.5 && hourDecimal < 20.5) {
    themeId = "sunset";
  } else {
    themeId = "night";
  }

  const isNight = themeId === "night";
  const isTwilight = themeId === "dawn" || themeId === "sunset";

  // Locate bracketing keyframes for continuous interpolation
  let start = SKY_KEYFRAMES[0];
  let end = SKY_KEYFRAMES[SKY_KEYFRAMES.length - 1];
  for (let i = 0; i < SKY_KEYFRAMES.length - 1; i++) {
    const curr = SKY_KEYFRAMES[i];
    const next = SKY_KEYFRAMES[i + 1];
    if (hourDecimal >= curr.hour && hourDecimal <= next.hour) {
      start = curr;
      end = next;
      break;
    }
  }
  const span = Math.max(0.0001, end.hour - start.hour);
  const easedT = smoothstep((hourDecimal - start.hour) / span);
  const preset = interpolateSkyPreset(start.preset, end.preset, easedT, themeId);
  const daylightFactor = roundOpacity(
    lerpNumber(start.daylightFactor, end.daylightFactor, easedT)
  );

  // Progress along visible sky arc [0..1]
  // Daytime sun spans 05:30 -> 20:30 (15 hours)
  // Nighttime moon spans 20:30 -> 05:30 (9 hours)
  let arcProgress: number;
  if (!isNight) {
    arcProgress = (hourDecimal - 5.5) / 15;
  } else {
    const nightOffset = hourDecimal >= 20.5 ? hourDecimal - 20.5 : hourDecimal + 3.5;
    arcProgress = nightOffset / 9;
  }
  const clampedArc = Math.max(0, Math.min(1, arcProgress));
  const celestialX = Math.round(110 + clampedArc * 980);
  // Parabolic arc peaking cleanly near upper sky corners/center (y=72 zenith, y=236 horizon)
  const arcHeight = Math.sin(clampedArc * Math.PI);
  const celestialY = Math.round(236 - arcHeight * 164);

  return {
    themeId,
    preset,
    hourDecimal,
    celestialX,
    celestialY,
    isNight,
    isTwilight,
    daylightFactor,
  };
}

export function resolveSkyStateFromDate(date: Date = new Date()): LiveSkyState {
  const hourDecimal = date.getHours() + date.getMinutes() / 60;
  return resolveSkyStateFromHour(hourDecimal);
}

export interface ElevatorGeometry {
  clampedFloor: number;
  slotIndex: number;
  counterweightSlotIndex: number;
  /** Exact height percentage of the hoist cables from penthouse pulley down to cabin roof center */
  cableHeightPct: number;
  /** Exact top percentage of the cabin anchor inside the shaft */
  cabinTopPct: number;
  /** Exact top percentage of the counterweight inside the shaft */
  counterweightTopPct: number;
}

export function clampFloor(floor: number): number {
  if (!Number.isFinite(floor)) return 1;
  return Math.max(1, Math.min(6, Math.round(floor)));
}

/**
 * Pure elevator geometry for a 6-floor shaft (P6 at top index 0 -> P1 at bottom index 5).
 * Ensures hoist cables stay perfectly anchored to the center roof beam of the cabin
 * and the counterweight moves in exact inverse equilibrium.
 */
export function computeElevatorGeometry(floor: number): ElevatorGeometry {
  const clampedFloor = clampFloor(floor);
  const slotIndex = 6 - clampedFloor;
  const counterweightSlotIndex = 5 - slotIndex;
  const slotHeightPct = 100 / 6;
  const cabinTopPct = slotIndex * slotHeightPct;
  const counterweightTopPct = counterweightSlotIndex * slotHeightPct;
  const cableHeightPct = Math.max(1.2, cabinTopPct + 1.2);

  return {
    clampedFloor,
    slotIndex,
    counterweightSlotIndex,
    cableHeightPct,
    cabinTopPct,
    counterweightTopPct,
  };
}

export function isElevatorDoorOpen(phase: ElevatorTripPhase | undefined): boolean {
  return phase === "boarding" || phase === "delivering";
}

export function shouldOpenGuideOnFirstLaunch(
  storedFlag: string | null | undefined,
  autostart: boolean
): boolean {
  if (autostart) return false;
  return storedFlag !== "1";
}

const FLOOR_WORKING_COPY: Record<number, string> = {
  1: "Trazando plano…",
  2: "Diseñando vistas…",
  3: "Escribiendo código…",
  4: "Conectando APIs…",
  5: "Integrando módulos…",
  6: "Auditando calidad…",
};

export function getFloorActivityLabel(
  floorId: number,
  workState: FloorWorkState,
  courierOut: boolean,
  receivingHandoff: boolean
): string {
  if (courierOut) return "En ascensor";
  if (receivingHandoff || workState === "waiting") return "Recibiendo carpeta…";
  if (workState === "error") return "Incidencia";
  if (workState === "review") return "En revisión";
  if (workState === "approved") return "Completado";
  if (workState === "working") return FLOOR_WORKING_COPY[floorId] ?? "Trabajando…";
  return "Disponible";
}
