import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SKY_THEME_ORDER,
  SKY_THEMES,
  clampFloor,
  computeElevatorGeometry,
  getFloorActivityLabel,
  isElevatorDoorOpen,
  resolveSkyStateFromDate,
  resolveSkyStateFromHour,
  shouldOpenGuideOnFirstLaunch,
} from "./buildingPhysics";

function hexLuminance(hex: string): number {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

test("clampFloor bounds arbitrary inputs to floors 1..6", () => {
  assert.equal(clampFloor(-3), 1);
  assert.equal(clampFloor(0), 1);
  assert.equal(clampFloor(3.6), 4);
  assert.equal(clampFloor(9), 6);
  assert.equal(clampFloor(Number.NaN), 1);
});

test("computeElevatorGeometry anchors cables accurately and counterbalances counterweight", () => {
  const top = computeElevatorGeometry(6);
  assert.equal(top.slotIndex, 0);
  assert.equal(top.counterweightSlotIndex, 5);
  assert.equal(top.cabinTopPct, 0);
  assert.ok(top.cableHeightPct > 0 && top.cableHeightPct < 5);

  const bottom = computeElevatorGeometry(1);
  assert.equal(bottom.slotIndex, 5);
  assert.equal(bottom.counterweightSlotIndex, 0);
  assert.ok(bottom.cableHeightPct > 80 && bottom.cableHeightPct < 90);

  for (let floor = 1; floor <= 6; floor++) {
    const geo = computeElevatorGeometry(floor);
    assert.equal(geo.slotIndex + geo.counterweightSlotIndex, 5);
    assert.ok(geo.cableHeightPct >= geo.cabinTopPct);
  }
});

test("isElevatorDoorOpen only opens during boarding and delivering", () => {
  assert.equal(isElevatorDoorOpen("boarding"), true);
  assert.equal(isElevatorDoorOpen("delivering"), true);
  assert.equal(isElevatorDoorOpen("riding_up"), false);
  assert.equal(isElevatorDoorOpen("returning_down"), false);
  assert.equal(isElevatorDoorOpen("idle"), false);
  assert.equal(isElevatorDoorOpen(undefined), false);
});

test("shouldOpenGuideOnFirstLaunch always opens on first run unless autostart flag is active", () => {
  assert.equal(shouldOpenGuideOnFirstLaunch(null, false), true);
  assert.equal(shouldOpenGuideOnFirstLaunch(undefined, false), true);
  assert.equal(shouldOpenGuideOnFirstLaunch("0", false), true);
  assert.equal(shouldOpenGuideOnFirstLaunch("1", false), false);
  assert.equal(shouldOpenGuideOnFirstLaunch(null, true), false);
});

test("resolveSkyStateFromHour smoothly interpolates colors and opacities across dawn, day, sunset, and night", () => {
  assert.deepEqual(SKY_THEME_ORDER, ["dawn", "day", "sunset", "night"]);

  const dawnPeak = resolveSkyStateFromHour(6.75);
  const lateDawn = resolveSkyStateFromHour(7.5);
  const morning = resolveSkyStateFromHour(9);
  const noon = resolveSkyStateFromHour(13);
  const earlySunset = resolveSkyStateFromHour(18);
  const dusk = resolveSkyStateFromHour(20);
  const nightLate = resolveSkyStateFromHour(23);
  const deepNight = resolveSkyStateFromHour(2);

  assert.equal(dawnPeak.themeId, "dawn");
  assert.equal(dawnPeak.isTwilight, true);
  assert.equal(lateDawn.themeId, "dawn");
  assert.equal(morning.themeId, "day");
  assert.equal(noon.daylightFactor, 1);
  assert.equal(earlySunset.themeId, "sunset");
  assert.equal(dusk.themeId, "sunset");
  assert.equal(nightLate.themeId, "night");
  assert.equal(deepNight.themeId, "night");

  // Smooth progression from dawn (07:30) toward full day (09:00)
  assert.notEqual(lateDawn.preset.skyTop, dawnPeak.preset.skyTop);
  assert.notEqual(lateDawn.preset.skyTop, morning.preset.skyTop);
  assert.ok(lateDawn.daylightFactor > dawnPeak.daylightFactor);
  assert.ok(lateDawn.daylightFactor < morning.daylightFactor);
  assert.ok(lateDawn.preset.starsOpacity <= dawnPeak.preset.starsOpacity);
  assert.ok(morning.preset.starsOpacity < lateDawn.preset.starsOpacity);
  assert.ok(
    hexLuminance(lateDawn.preset.skyMid) > hexLuminance(dawnPeak.preset.skyMid) &&
      hexLuminance(lateDawn.preset.skyMid) < hexLuminance(morning.preset.skyMid)
  );

  // Smooth darkening from sunset (18:00) through late dusk (20:00) into night (23:00 / 02:00)
  assert.ok(earlySunset.daylightFactor > dusk.daylightFactor);
  assert.ok(dusk.daylightFactor > nightLate.daylightFactor);
  assert.ok(hexLuminance(earlySunset.preset.skyBottom) > hexLuminance(dusk.preset.skyBottom));
  assert.ok(hexLuminance(dusk.preset.skyBottom) > hexLuminance(nightLate.preset.skyBottom));
  assert.ok(earlySunset.preset.starsOpacity < dusk.preset.starsOpacity);
  assert.ok(dusk.preset.starsOpacity < nightLate.preset.starsOpacity);
  assert.ok(earlySunset.preset.lampOpacity < dusk.preset.lampOpacity);
  assert.ok(dusk.preset.lampOpacity < nightLate.preset.lampOpacity);

  // Calm deep night holds consistent dark palette across 23:00 and 02:00
  assert.equal(nightLate.preset.skyTop, SKY_THEMES.night.skyTop);
  assert.equal(deepNight.preset.skyTop, SKY_THEMES.night.skyTop);
  assert.equal(nightLate.daylightFactor, 0);
  assert.equal(deepNight.daylightFactor, 0);
});

test("resolveSkyStateFromHour maintains a continuous sun arc and moon arc without abrupt jumps", () => {
  // Daytime sun arc: 05:30 -> 20:29
  let prev = resolveSkyStateFromHour(5.5);
  for (let h = 5.75; h < 20.5; h += 0.25) {
    const curr = resolveSkyStateFromHour(h);
    assert.ok(curr.celestialX >= prev.celestialX, `Sun X must advance at ${h}`);
    assert.ok(curr.celestialX - prev.celestialX <= 25, `Sun X jump too large at ${h}`);
    assert.ok(Math.abs(curr.celestialY - prev.celestialY) <= 15, `Sun Y jump too large at ${h}`);
    assert.ok(curr.celestialY >= 72 && curr.celestialY <= 236);
    assert.ok(Math.abs(curr.daylightFactor - prev.daylightFactor) <= 0.22);
    prev = curr;
  }

  // Nighttime moon arc: 20:30 -> 05:15 (wrapping through midnight)
  prev = resolveSkyStateFromHour(20.5);
  for (let offset = 0.25; offset < 9; offset += 0.25) {
    const curr = resolveSkyStateFromHour((20.5 + offset) % 24);
    assert.ok(curr.celestialX >= prev.celestialX, `Moon X must advance at offset ${offset}`);
    assert.ok(curr.celestialX - prev.celestialX <= 35, `Moon X jump too large at offset ${offset}`);
    assert.ok(Math.abs(curr.celestialY - prev.celestialY) <= 20, `Moon Y jump too large at offset ${offset}`);
    assert.ok(curr.celestialY >= 72 && curr.celestialY <= 236);
    prev = curr;
  }
});

test("resolveSkyStateFromDate wraps cleanly and reads local clock hours", () => {
  const morning = new Date(2026, 5, 1, 9, 30);
  const state = resolveSkyStateFromDate(morning);
  assert.equal(state.themeId, "day");
  assert.equal(state.hourDecimal, 9.5);
  assert.equal(state.daylightFactor, 1);
});

test("getFloorActivityLabel prioritizes courier transit and floor state", () => {
  assert.equal(getFloorActivityLabel(1, "working", true, false), "En ascensor");
  assert.equal(getFloorActivityLabel(2, "idle", false, true), "Recibiendo carpeta…");
  assert.equal(getFloorActivityLabel(3, "working", false, false), "Escribiendo código…");
  assert.equal(getFloorActivityLabel(6, "approved", false, false), "Completado");
  assert.equal(getFloorActivityLabel(4, "error", false, false), "Incidencia");
});
