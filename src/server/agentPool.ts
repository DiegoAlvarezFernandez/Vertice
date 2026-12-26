import type { AgentInfo } from "../types";

/**
 * Strict per-floor agent pool.
 * Each floor (1..6) owns its own FIFO queue and waiter list so tasks NEVER
 * steal specialists from another floor even when a floor is saturated.
 */
export class StrictFloorAgentPool {
  private readonly agents: Map<string, AgentInfo> = new Map();
  private readonly floorQueues: Map<number, string[]> = new Map();
  private readonly floorWaiters: Map<number, ((agentId: string) => void)[]> = new Map();
  private readonly inFlight: Set<string> = new Set();

  constructor(roles: { id: string; name: string; role: string; floor: number }[]) {
    for (let floor = 1; floor <= 6; floor++) {
      this.floorQueues.set(floor, []);
      this.floorWaiters.set(floor, []);
    }
    for (const def of roles) {
      const clampedFloor = Math.max(1, Math.min(6, Math.round(def.floor)));
      this.agents.set(def.id, {
        ...def,
        floor: clampedFloor,
        state: "Idle",
        jobId: null,
        file: null,
        part: null,
        activity: "Disponible",
        tasksCompleted: 0,
      });
      this.floorQueues.get(clampedFloor)!.push(def.id);
    }
  }

  public get(agentId: string): AgentInfo | undefined {
    return this.agents.get(agentId);
  }

  public getAll(): AgentInfo[] {
    return Array.from(this.agents.values());
  }

  public getQueueLength(floor: number): number {
    const f = Math.max(1, Math.min(6, Math.round(floor)));
    return this.floorQueues.get(f)?.length ?? 0;
  }

  public getWaiterCount(floor: number): number {
    const f = Math.max(1, Math.min(6, Math.round(floor)));
    return this.floorWaiters.get(f)?.length ?? 0;
  }

  public async acquire(floor: number, signal?: AbortSignal): Promise<string> {
    if (signal?.aborted) {
      const err = new Error("Operación cancelada por el usuario.");
      err.name = "AbortError";
      throw err;
    }
    const targetFloor = Math.max(1, Math.min(6, Math.round(floor)));
    const queue = this.floorQueues.get(targetFloor);
    const waiters = this.floorWaiters.get(targetFloor);
    if (!queue || !waiters) {
      throw new Error(`La planta ${targetFloor} no tiene especialistas configurados.`);
    }
    if (queue.length > 0) {
      const agentId = queue.shift()!;
      this.inFlight.add(agentId);
      return agentId;
    }
    return new Promise<string>((resolve, reject) => {
      const onResolve = (agentId: string) => {
        signal?.removeEventListener("abort", onAbort);
        resolve(agentId);
      };
      const onAbort = () => {
        const idx = waiters.indexOf(onResolve);
        if (idx !== -1) waiters.splice(idx, 1);
        const err = new Error("Operación cancelada por el usuario.");
        err.name = "AbortError";
        reject(err);
      };
      waiters.push(onResolve);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  public release(agentId: string): void {
    const agent = this.agents.get(agentId);
    if (!agent || !this.inFlight.has(agentId)) return;
    this.inFlight.delete(agentId);

    agent.state = "Idle";
    agent.jobId = null;
    agent.file = null;
    agent.part = null;
    agent.activity = "Disponible";

    const waiters = this.floorWaiters.get(agent.floor);
    const queue = this.floorQueues.get(agent.floor);
    if (!waiters || !queue) return;

    const nextWaiter = waiters.shift();
    if (nextWaiter) {
      this.inFlight.add(agentId);
      nextWaiter(agentId);
    } else {
      queue.push(agentId);
    }
  }
}
