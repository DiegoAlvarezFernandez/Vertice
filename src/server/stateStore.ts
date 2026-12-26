import fs from "node:fs";
import path from "node:path";
import type { JobStatus, ReliabilityMetrics, TokenUsage } from "../types";
import { sanitizeTokenUsage } from "../lib/tokenMetrics";
import { logger } from "./logger";

export const DATA_DIR = path.resolve(process.cwd(), ".vertice-data");
export const DATA_FILE = path.join(DATA_DIR, "state.json");
export const LEGACY_DATA_FILE = path.resolve(process.cwd(), ".torremente-data", "state.json");

export interface PersistedJobRecord {
  id: string;
  status: JobStatus;
  createdAt: number;
  [key: string]: unknown;
}

export interface PersistedState<TJob extends object> {
  jobs: Omit<TJob, "confirmations" | "cancelled">[];
  reliability: ReliabilityMetrics;
  tokenUsage?: TokenUsage;
}

export interface LoadedStateResult<TJob> {
  reliability?: ReliabilityMetrics;
  tokenUsage?: TokenUsage;
  jobs: TJob[];
  migratedFromLegacy: boolean;
}

/**
 * Loads persisted Vértice state from disk, transparently migrating from the
 * legacy `.torremente-data/state.json` path when reading the default location.
 */
export function loadPersistedState<
  TSaved extends { id: string; status: JobStatus },
  TJob,
>(
  dataFile: string,
  restoreJob: (saved: TSaved, restoredStatus: JobStatus) => TJob
): LoadedStateResult<TJob> | null {
  try {
    const sourceFile = fs.existsSync(dataFile)
      ? dataFile
      : dataFile === DATA_FILE && fs.existsSync(LEGACY_DATA_FILE)
        ? LEGACY_DATA_FILE
        : null;
    if (!sourceFile) return null;

    const migratedFromLegacy = sourceFile === LEGACY_DATA_FILE;
    const raw = JSON.parse(fs.readFileSync(sourceFile, "utf-8")) as {
      jobs?: TSaved[];
      reliability?: ReliabilityMetrics;
      tokenUsage?: TokenUsage;
    };

    const jobs: TJob[] = [];
    if (Array.isArray(raw.jobs)) {
      for (const saved of raw.jobs.slice(0, 30)) {
        const restoredStatus: JobStatus =
          saved.status === "running" ||
          saved.status === "queued" ||
          saved.status === "waiting_review"
            ? "completed_with_errors"
            : saved.status;
        jobs.push(restoreJob(saved, restoredStatus));
      }
    }

    return {
      reliability:
        raw.reliability && typeof raw.reliability.jobsCompleted === "number"
          ? { ...raw.reliability }
          : undefined,
      tokenUsage: raw.tokenUsage ? sanitizeTokenUsage(raw.tokenUsage) : undefined,
      jobs,
      migratedFromLegacy,
    };
  } catch (error) {
    logger.warn("No se pudo cargar state.json; iniciando estado limpio.", {
      event: "state_load_failed",
      reason: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/**
 * Atomically writes serialized state to disk using a temporary file + rename.
 */
export function writePersistedState<TJob extends object>(
  dataFile: string,
  payload: PersistedState<TJob>
): void {
  try {
    const targetDir = path.dirname(dataFile);
    fs.mkdirSync(targetDir, { recursive: true });
    const tmp = `${dataFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload), "utf-8");
    fs.renameSync(tmp, dataFile);
  } catch (error) {
    logger.warn("No se pudo persistir state.json.", {
      event: "state_save_failed",
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}

/**
 * Debounced atomic persistence scheduler for orchestrator state.
 */
export class StatePersistenceScheduler<TJob extends object> {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly dataFile: string,
    private readonly disableDisk: boolean,
    private readonly debounceMs = 400
  ) {}

  schedule(getPayload: () => PersistedState<TJob>): void {
    if (this.disableDisk) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      writePersistedState(this.dataFile, getPayload());
    }, this.debounceMs);
    this.timer.unref?.();
  }

  flush(getPayload: () => PersistedState<TJob>): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.disableDisk) return;
    writePersistedState(this.dataFile, getPayload());
  }
}
