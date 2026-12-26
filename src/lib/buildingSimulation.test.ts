import test from "node:test";
import assert from "node:assert/strict";
import {
  DIRECTOR_STEPS,
  activateFloorAfterTrip,
  applySimulationSignal,
  createInitialSimulationState,
  getNextFloor,
  getStageForFloor,
  startSimulation,
} from "./buildingSimulation";

test("startSimulation begins working strictly on Floor 1", () => {
  const sim = startSimulation();
  assert.equal(sim.active, true);
  assert.equal(sim.completed, false);
  assert.equal(sim.currentFloor, 1);
  assert.equal(sim.floors[1].state, "working");
  assert.equal(sim.floors[2].state, "idle");
  assert.equal(sim.floors[6].state, "idle");
});

test("red and yellow signals halt progression and store notes", () => {
  const sim = startSimulation();

  const red = applySimulationSignal(sim, 1, "red", "Falta definir rutas");
  assert.equal(red.triggerTrip, null);
  assert.equal(red.completedNow, false);
  assert.equal(red.nextState.floors[1].state, "error");
  assert.equal(red.nextState.floors[1].signal, "red");
  assert.equal(red.nextState.floors[1].note, "Falta definir rutas");

  const yellow = applySimulationSignal(red.nextState, 1, "yellow", "Revisar alcance");
  assert.equal(yellow.triggerTrip, null);
  assert.equal(yellow.completedNow, false);
  assert.equal(yellow.nextState.floors[1].state, "review");
  assert.equal(yellow.nextState.floors[1].signal, "yellow");
});

test("green signals advance sequentially from Floor 1 to Floor 6 and trigger elevator trips", () => {
  let sim = startSimulation();

  for (let floor = 1; floor <= 5; floor++) {
    const res = applySimulationSignal(sim, floor, "green");
    assert.deepEqual(res.triggerTrip, { fromFloor: floor, toFloor: floor + 1 });
    assert.equal(res.completedNow, false);
    assert.equal(res.nextState.floors[floor].state, "approved");
    assert.equal(res.nextState.floors[floor + 1].state, "waiting");

    sim = activateFloorAfterTrip(res.nextState, floor + 1);
    assert.equal(sim.floors[floor + 1].state, "working");
    assert.equal(sim.currentFloor, floor + 1);
  }

  const finalRes = applySimulationSignal(sim, 6, "green");
  assert.equal(finalRes.triggerTrip, null);
  assert.equal(finalRes.completedNow, true);
  assert.equal(finalRes.nextState.completed, true);
  assert.equal(finalRes.nextState.floors[6].state, "approved");
});

test("getNextFloor and getStageForFloor map building structure accurately", () => {
  assert.equal(getNextFloor(1), 2);
  assert.equal(getNextFloor(5), 6);
  assert.equal(getNextFloor(6), null);
  assert.equal(getStageForFloor(1), "architecture");
  assert.equal(getStageForFloor(3), "development");
  assert.equal(getStageForFloor(6), "quality");
  assert.equal(getStageForFloor(2), null);
});

test("DIRECTOR_STEPS covers welcome, all 6 floors in order, and traffic light controls", () => {
  const highlighted = DIRECTOR_STEPS.map((s) => s.highlightFloor).filter(
    (f): f is number => f !== null
  );
  assert.deepEqual(highlighted, [1, 2, 3, 4, 5, 6]);
  assert.equal(createInitialSimulationState().active, false);
});
