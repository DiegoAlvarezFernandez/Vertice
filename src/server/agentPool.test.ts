import assert from "node:assert/strict";
import { test } from "node:test";
import { AGENT_ROLES } from "../lib/projectRules";
import { StrictFloorAgentPool } from "./agentPool";

test("StrictFloorAgentPool never steals specialists from another floor", async () => {
  const pool = new StrictFloorAgentPool(AGENT_ROLES);

  // Occupy both Floor 3 specialists
  const a1 = await pool.acquire(3);
  const a2 = await pool.acquire(3);
  assert.equal(pool.get(a1)?.floor, 3);
  assert.equal(pool.get(a2)?.floor, 3);
  assert.equal(pool.getQueueLength(3), 0);
  // Other floors still have free specialists
  assert.equal(pool.getQueueLength(2), 2);
  assert.equal(pool.getQueueLength(4), 2);

  // A third Floor 3 request MUST wait rather than stealing from Floor 2 or 4
  let resolved = false;
  const thirdPromise = pool.acquire(3).then((id) => {
    resolved = true;
    return id;
  });

  await new Promise((r) => setTimeout(r, 25));
  assert.equal(resolved, false);
  assert.equal(pool.getWaiterCount(3), 1);

  // Releasing a Floor 4 agent must NOT wake the Floor 3 waiter
  const f4 = await pool.acquire(4);
  pool.release(f4);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(resolved, false);

  // Releasing a Floor 3 specialist wakes the Floor 3 waiter immediately with that specialist
  pool.release(a1);
  const a3 = await thirdPromise;
  assert.equal(resolved, true);
  assert.equal(a3, a1);
  assert.equal(pool.get(a3)?.floor, 3);

  pool.release(a2);
  pool.release(a3);
  assert.equal(pool.getQueueLength(3), 2);
});

test("StrictFloorAgentPool ignores duplicate release calls without duplicating capacity", async () => {
  const pool = new StrictFloorAgentPool(AGENT_ROLES);
  const initialFloor3 = pool.getQueueLength(3);
  assert.equal(initialFloor3, 2);

  // Releasing an agent that was never acquired is a safe no-op
  const allFloor3 = pool.getAll().filter((a) => a.floor === 3).map((a) => a.id);
  pool.release(allFloor3[0]);
  assert.equal(pool.getQueueLength(3), initialFloor3);

  // Acquire both specialists, double-release one: queue must stay at 1 (never 2)
  const a1 = await pool.acquire(3);
  const a2 = await pool.acquire(3);
  assert.equal(pool.getQueueLength(3), 0);

  pool.release(a1);
  pool.release(a1);
  pool.release(a1);
  assert.equal(pool.getQueueLength(3), 1);

  // Acquiring again must yield the unique released specialist, and a waiter must stay queued
  const reacquired = await pool.acquire(3);
  assert.equal(reacquired, a1);
  assert.equal(pool.getQueueLength(3), 0);

  const got = new Set<string>([reacquired, a2]);
  assert.equal(got.size, 2);

  // Final releases + duplicate release keep exact capacity
  pool.release(reacquired);
  pool.release(a2);
  pool.release(a2);
  assert.equal(pool.getQueueLength(3), initialFloor3);
});

