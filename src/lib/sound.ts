const SOUND_PREF_KEY = "vertice_sound_enabled";

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    if (!sharedCtx) {
      sharedCtx = new Ctx();
    }
    if (sharedCtx.state === "suspended") {
      void sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

export function isSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_PREF_KEY);
    return raw === null ? true : raw === "1";
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore restricted storage
  }
}

function playNote(
  ctx: AudioContext,
  frequency: number,
  startOffset: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType = "sine"
): void {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(frequency, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.018);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.03);
}

/**
 * Refined 3-note architectural chime played when Floor 6 finishes the project.
 */
export function playCompletionChime(): void {
  if (!isSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playNote(ctx, 523.25, 0.0, 0.42, 0.075, "triangle"); // C5
  playNote(ctx, 659.25, 0.14, 0.46, 0.075, "triangle"); // E5
  playNote(ctx, 783.99, 0.28, 0.72, 0.085, "sine"); // G5
  playNote(ctx, 1046.5, 0.3, 0.55, 0.03, "sine"); // C6 harmonic shimmer
}

/**
 * Soft classic elevator arrival ping when a courier reaches the upper floor.
 */
export function playElevatorDing(): void {
  if (!isSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  playNote(ctx, 1174.66, 0, 0.32, 0.038, "sine"); // D6
}

/**
 * Subtle tactile cue when pressing Red, Yellow, or Green floor buttons.
 */
export function playSignalTone(signal: "red" | "yellow" | "green"): void {
  if (!isSoundEnabled()) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  if (signal === "green") {
    playNote(ctx, 587.33, 0, 0.16, 0.045, "sine");
    playNote(ctx, 880.0, 0.09, 0.24, 0.04, "sine");
  } else if (signal === "yellow") {
    playNote(ctx, 493.88, 0, 0.2, 0.045, "triangle");
  } else {
    playNote(ctx, 261.63, 0, 0.16, 0.055, "sawtooth");
    playNote(ctx, 207.65, 0.11, 0.22, 0.045, "triangle");
  }
}
