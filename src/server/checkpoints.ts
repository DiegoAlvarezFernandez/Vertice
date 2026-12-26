import crypto from "node:crypto";
import type {
  ActivityEvent,
  CheckpointDiffFileSummary,
  CheckpointDiffResult,
  DiffLine,
  FileDiffHunk,
  FloorCheckpoint,
  FloorTraceMetric,
  ProjectType,
  QualityReport,
  TokenUsage,
  TraceReportPayload,
  WorkflowStageId,
  JobStatus,
} from "../types";
import { AGENT_ROLES, FLOOR_DEFINITIONS } from "../lib/projectRules";

export const MAX_CHECKPOINTS_PER_JOB = 12;
export const MAX_CHECKPOINT_FILE_BYTES = 120 * 1024;
export const MAX_CHECKPOINT_TOTAL_BYTES = 1_500_000;
export const MAX_DIFF_LINES = 600;
const MAX_LCS_CELLS = 250_000;

export interface StoredCheckpointFile {
  path: string;
  sha256: string;
  size: number;
  content: string;
  mediaType?: string;
  editable?: boolean;
}

export interface StoredFloorCheckpoint extends FloorCheckpoint {
  files: StoredCheckpointFile[];
  omittedPaths?: string[];
}

export interface CheckpointSourceFile {
  path: string;
  mediaType?: string;
  isText: boolean;
  editable?: boolean;
  content: string;
}

export interface LineDiffResult {
  hunks: FileDiffHunk[];
  addedLines: number;
  removedLines: number;
  truncated: boolean;
}

export interface TraceableJobInput {
  id: string;
  goal: string;
  projectType?: ProjectType;
  status: JobStatus;
  mode: "scratch" | "modify";
  tokenUsage?: TokenUsage;
  maxTokensBudget?: number;
  activity: ActivityEvent[];
  checkpoints?: FloorCheckpoint[];
  quality?: QualityReport | null;
  createdAt: number;
  updatedAt: number;
}

export function sha256Hex(content: string): string {
  return crypto.createHash("sha256").update(content, "utf-8").digest("hex");
}

export function estimateCheckpointBytes(cp: StoredFloorCheckpoint): number {
  let total = 0;
  for (const file of cp.files) {
    total += file.size;
  }
  return total;
}

export function toPublicCheckpoint(cp: StoredFloorCheckpoint): FloorCheckpoint {
  return {
    id: cp.id,
    floor: cp.floor,
    label: cp.label,
    ts: cp.ts,
    totalTokens: cp.totalTokens,
    fileCount: cp.fileCount,
    changedPaths: [...cp.changedPaths],
  };
}

/**
 * Creates a bounded floor snapshot omitting binary files and oversized individual text files.
 */
export function createFloorCheckpoint(params: {
  floor: number;
  label: string;
  files: CheckpointSourceFile[];
  previous?: StoredFloorCheckpoint | null;
  totalTokens: number;
  ts?: number;
  id?: string;
  maxFileBytes?: number;
  maxTotalBytes?: number;
}): StoredFloorCheckpoint {
  const maxFileBytes = params.maxFileBytes ?? MAX_CHECKPOINT_FILE_BYTES;
  const maxTotalBytes = params.maxTotalBytes ?? MAX_CHECKPOINT_TOTAL_BYTES;
  const prevByPath = new Map<string, string>();
  if (params.previous) {
    for (const f of params.previous.files) {
      prevByPath.set(f.path, f.sha256);
    }
  }

  const storedFiles: StoredCheckpointFile[] = [];
  const omittedPaths: string[] = [];
  const changedPaths: string[] = [];
  let accumulatedBytes = 0;

  // Sort smallest files first only when enforcing total snapshot budget, preserving deterministic order after.
  const textFiles = params.files.filter((f) => f.isText);
  const candidates: StoredCheckpointFile[] = [];

  for (const file of textFiles) {
    const size = Buffer.byteLength(file.content, "utf-8");
    if (size > maxFileBytes) {
      omittedPaths.push(file.path);
      continue;
    }
    candidates.push({
      path: file.path,
      sha256: sha256Hex(file.content),
      size,
      content: file.content,
      mediaType: file.mediaType,
      editable: file.editable,
    });
  }

  for (const candidate of candidates) {
    if (accumulatedBytes + candidate.size > maxTotalBytes) {
      omittedPaths.push(candidate.path);
      continue;
    }
    accumulatedBytes += candidate.size;
    storedFiles.push(candidate);
  }

  storedFiles.sort((a, b) => a.path.localeCompare(b.path));
  const currentPaths = new Set<string>();
  for (const f of storedFiles) {
    currentPaths.add(f.path);
    const prevHash = prevByPath.get(f.path);
    if (!params.previous || prevHash !== f.sha256) {
      changedPaths.push(f.path);
    }
  }
  if (params.previous) {
    for (const prevPath of prevByPath.keys()) {
      if (!currentPaths.has(prevPath) && !omittedPaths.includes(prevPath)) {
        changedPaths.push(prevPath);
      }
    }
  }
  changedPaths.sort((a, b) => a.localeCompare(b));

  return {
    id: params.id ?? `cp-p${params.floor}-${crypto.randomBytes(3).toString("hex")}`,
    floor: params.floor,
    label: params.label,
    ts: params.ts ?? Date.now(),
    totalTokens: Math.max(0, Math.round(params.totalTokens)),
    fileCount: storedFiles.length,
    changedPaths,
    files: storedFiles,
    ...(omittedPaths.length > 0 ? { omittedPaths: omittedPaths.sort() } : {}),
  };
}

/**
 * Appends a checkpoint while enforcing both per-job count and total byte limits.
 * Oldest snapshots are evicted first; the newest snapshot is always preserved.
 */
export function appendFloorCheckpoint(
  existing: StoredFloorCheckpoint[],
  next: StoredFloorCheckpoint,
  options?: { maxCheckpoints?: number; maxTotalBytes?: number }
): StoredFloorCheckpoint[] {
  const maxCheckpoints = Math.max(1, options?.maxCheckpoints ?? MAX_CHECKPOINTS_PER_JOB);
  const maxTotalBytes = Math.max(1, options?.maxTotalBytes ?? MAX_CHECKPOINT_TOTAL_BYTES);

  const list = [...existing, next];
  while (list.length > maxCheckpoints) {
    list.shift();
  }

  let totalBytes = list.reduce((sum, cp) => sum + estimateCheckpointBytes(cp), 0);
  while (list.length > 1 && totalBytes > maxTotalBytes) {
    const removed = list.shift();
    if (removed) {
      totalBytes -= estimateCheckpointBytes(removed);
    }
  }

  return list;
}

function splitLines(text: string): string[] {
  if (!text) return [];
  return text.replace(/\r\n/g, "\n").split("\n");
}

interface RawDiffOp {
  type: "context" | "added" | "removed";
  content: string;
  oldLine?: number;
  newLine?: number;
}

function computeRawDiffOps(oldLines: string[], newLines: string[]): RawDiffOp[] {
  // Trim common prefix & suffix for speed and deterministic minimal diffs.
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const ops: RawDiffOp[] = [];
  for (let i = 0; i < prefix; i++) {
    ops.push({ type: "context", content: oldLines[i], oldLine: i + 1, newLine: i + 1 });
  }

  const midOld = oldLines.slice(prefix, oldLines.length - suffix);
  const midNew = newLines.slice(prefix, newLines.length - suffix);

  if (midOld.length === 0) {
    for (let j = 0; j < midNew.length; j++) {
      ops.push({ type: "added", content: midNew[j], newLine: prefix + j + 1 });
    }
  } else if (midNew.length === 0) {
    for (let i = 0; i < midOld.length; i++) {
      ops.push({ type: "removed", content: midOld[i], oldLine: prefix + i + 1 });
    }
  } else if (midOld.length * midNew.length <= MAX_LCS_CELLS) {
    const rows = midOld.length;
    const cols = midNew.length;
    // Uint32Array keeps memory compact and deterministic.
    const dp = new Uint32Array((rows + 1) * (cols + 1));
    const stride = cols + 1;

    for (let i = rows - 1; i >= 0; i--) {
      for (let j = cols - 1; j >= 0; j--) {
        if (midOld[i] === midNew[j]) {
          dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * stride + j];
          const right = dp[i * stride + (j + 1)];
          dp[i * stride + j] = down >= right ? down : right;
        }
      }
    }

    let i = 0;
    let j = 0;
    while (i < rows && j < cols) {
      if (midOld[i] === midNew[j]) {
        ops.push({
          type: "context",
          content: midOld[i],
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
        });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        ops.push({ type: "removed", content: midOld[i], oldLine: prefix + i + 1 });
        i += 1;
      } else {
        ops.push({ type: "added", content: midNew[j], newLine: prefix + j + 1 });
        j += 1;
      }
    }
    while (i < rows) {
      ops.push({ type: "removed", content: midOld[i], oldLine: prefix + i + 1 });
      i += 1;
    }
    while (j < cols) {
      ops.push({ type: "added", content: midNew[j], newLine: prefix + j + 1 });
      j += 1;
    }
  } else {
    // Safe bounded fallback for very large edits: emit removed block then added block.
    for (let i = 0; i < midOld.length; i++) {
      ops.push({ type: "removed", content: midOld[i], oldLine: prefix + i + 1 });
    }
    for (let j = 0; j < midNew.length; j++) {
      ops.push({ type: "added", content: midNew[j], newLine: prefix + j + 1 });
    }
  }

  for (let k = 0; k < suffix; k++) {
    const oldIdx = oldLines.length - suffix + k;
    const newIdx = newLines.length - suffix + k;
    ops.push({
      type: "context",
      content: oldLines[oldIdx],
      oldLine: oldIdx + 1,
      newLine: newIdx + 1,
    });
  }

  return ops;
}

/**
 * Computes deterministic unified diff hunks between two text strings with a strict line cap.
 */
export function computeLineDiff(
  before: string,
  after: string,
  options?: { contextLines?: number; maxLines?: number }
): LineDiffResult {
  const contextLines = Math.max(0, options?.contextLines ?? 3);
  const maxLines = Math.max(10, options?.maxLines ?? MAX_DIFF_LINES);

  const oldLines = splitLines(before);
  const newLines = splitLines(after);
  const ops = computeRawDiffOps(oldLines, newLines);

  let addedLines = 0;
  let removedLines = 0;
  const changedIndexes: number[] = [];

  for (let idx = 0; idx < ops.length; idx++) {
    if (ops[idx].type === "added") {
      addedLines += 1;
      changedIndexes.push(idx);
    } else if (ops[idx].type === "removed") {
      removedLines += 1;
      changedIndexes.push(idx);
    }
  }

  if (changedIndexes.length === 0) {
    return { hunks: [], addedLines: 0, removedLines: 0, truncated: false };
  }

  // Merge nearby change ranges into unified hunks.
  const ranges: Array<{ start: number; end: number }> = [];
  for (const idx of changedIndexes) {
    const start = Math.max(0, idx - contextLines);
    const end = Math.min(ops.length - 1, idx + contextLines);
    const last = ranges[ranges.length - 1];
    if (last && start <= last.end + 1) {
      last.end = Math.max(last.end, end);
    } else {
      ranges.push({ start, end });
    }
  }

  const hunks: FileDiffHunk[] = [];
  let emittedLines = 0;
  let truncated = false;

  for (const range of ranges) {
    if (emittedLines >= maxLines) {
      truncated = true;
      break;
    }

    const slice = ops.slice(range.start, range.end + 1);
    const allowed = slice.slice(0, maxLines - emittedLines);
    if (allowed.length < slice.length) {
      truncated = true;
    }

    let oldStart = 0;
    let newStart = 0;
    let oldCount = 0;
    let newCount = 0;
    const lines: DiffLine[] = [];

    for (const op of allowed) {
      if (op.type !== "added") {
        if (oldStart === 0 && op.oldLine !== undefined) oldStart = op.oldLine;
        oldCount += 1;
      }
      if (op.type !== "removed") {
        if (newStart === 0 && op.newLine !== undefined) newStart = op.newLine;
        newCount += 1;
      }
      lines.push({
        type: op.type,
        content: op.content,
        ...(op.oldLine !== undefined ? { oldLine: op.oldLine } : {}),
        ...(op.newLine !== undefined ? { newLine: op.newLine } : {}),
      });
    }

    emittedLines += lines.length;
    hunks.push({
      oldStart: oldStart || 1,
      oldLines: oldCount,
      newStart: newStart || 1,
      newLines: newCount,
      lines,
    });
  }

  return { hunks, addedLines, removedLines, truncated };
}

/**
 * Computes file-level change summaries and unified hunks for a checkpoint compared to its predecessor.
 */
export function computeCheckpointDiff(
  target: StoredFloorCheckpoint,
  previous: StoredFloorCheckpoint | null,
  requestedPath?: string | null,
  maxLines = MAX_DIFF_LINES
): CheckpointDiffResult {
  const prevMap = new Map<string, StoredCheckpointFile>();
  if (previous) {
    for (const file of previous.files) {
      prevMap.set(file.path, file);
    }
  }
  const currMap = new Map<string, StoredCheckpointFile>();
  for (const file of target.files) {
    currMap.set(file.path, file);
  }

  const allPaths = Array.from(new Set([...prevMap.keys(), ...currMap.keys()])).sort((a, b) =>
    a.localeCompare(b)
  );
  const files: CheckpointDiffFileSummary[] = [];

  for (const filePath of allPaths) {
    const prev = prevMap.get(filePath);
    const curr = currMap.get(filePath);
    if (prev && curr && prev.sha256 === curr.sha256) continue;

    const status: CheckpointDiffFileSummary["status"] = !prev
      ? "added"
      : !curr
        ? "removed"
        : "modified";
    const diff = computeLineDiff(prev?.content ?? "", curr?.content ?? "", {
      maxLines: 10_000,
    });
    files.push({
      path: filePath,
      status,
      addedLines: diff.addedLines,
      removedLines: diff.removedLines,
    });
  }

  const cleanRequested = typeof requestedPath === "string" ? requestedPath.trim() : "";
  const validPath =
    cleanRequested && (currMap.has(cleanRequested) || prevMap.has(cleanRequested))
      ? cleanRequested
      : files[0]?.path ?? target.files[0]?.path ?? null;

  if (!validPath) {
    return {
      checkpointId: target.id,
      floor: target.floor,
      label: target.label,
      comparedTo: previous?.id ?? null,
      files,
      selectedPath: null,
      hunks: [],
      truncated: false,
    };
  }

  const selectedDiff = computeLineDiff(
    prevMap.get(validPath)?.content ?? "",
    currMap.get(validPath)?.content ?? "",
    { maxLines }
  );

  return {
    checkpointId: target.id,
    floor: target.floor,
    label: target.label,
    comparedTo: previous?.id ?? null,
    files,
    selectedPath: validPath,
    hunks: selectedDiff.hunks,
    truncated: selectedDiff.truncated,
  };
}

const AGENT_FLOOR_MAP = new Map<string, number>(AGENT_ROLES.map((a) => [a.id, a.floor]));
const FLOOR_NAME_MAP = new Map<number, string>(FLOOR_DEFINITIONS.map((f) => [f.id, f.name]));

function inferEventFloor(ev: ActivityEvent): number | null {
  if (ev.actor && AGENT_FLOOR_MAP.has(ev.actor)) {
    return AGENT_FLOOR_MAP.get(ev.actor)!;
  }
  if (typeof ev.fromFloor === "number" && ev.fromFloor >= 1 && ev.fromFloor <= 6) {
    return ev.fromFloor;
  }
  if (ev.stage === "architecture") return 1;
  if (ev.stage === "quality") return 6;
  if (ev.stage === "development") return 3;
  return null;
}

function isRealFileLabel(label?: string): boolean {
  if (!label) return false;
  const trimmed = label.trim();
  if (!trimmed) return false;
  return (
    trimmed.includes(".") ||
    trimmed.includes("/") ||
    trimmed.includes("\\")
  );
}

/**
 * Aggregates per-floor trace metrics (calls, tokens, retries, duration, files touched)
 * from a job's activity log, token totals, and optional floor checkpoints.
 */
export function buildFloorTraceReport(job: TraceableJobInput): TraceReportPayload {
  const buckets = new Map<
    number,
    {
      calls: number;
      retries: number;
      durationMs: number;
      files: Set<string>;
      checkpointTokens: number;
      hasCheckpointTokenDelta: boolean;
    }
  >();

  for (let floor = 1; floor <= 6; floor++) {
    buckets.set(floor, {
      calls: 0,
      retries: 0,
      durationMs: 0,
      files: new Set<string>(),
      checkpointTokens: 0,
      hasCheckpointTokenDelta: false,
    });
  }

  const activeStartByActor = new Map<string, { ts: number; floor: number }>();
  const completedKeys = new Set<string>();
  const startedCountByFloor = new Map<number, number>();
  const completedCountByFloor = new Map<number, number>();
  const sortedActivity = [...(job.activity ?? [])].sort((a, b) => a.ts - b.ts);

  for (const ev of sortedActivity) {
    const floor = inferEventFloor(ev);
    if (!floor) continue;
    const bucket = buckets.get(floor)!;

    if (isRealFileLabel(ev.file)) {
      bucket.files.add(ev.file!.trim());
    }

    if (ev.type === "agent_started") {
      startedCountByFloor.set(floor, (startedCountByFloor.get(floor) ?? 0) + 1);
      if (ev.actor) {
        activeStartByActor.set(ev.actor, { ts: ev.ts, floor });
      }
      if (ev.file) {
        const key = `${floor}:${ev.file}:${ev.part ?? 1}`;
        if (completedKeys.has(key)) {
          bucket.retries += 1;
        }
      }
    } else if (ev.type === "agent_completed") {
      completedCountByFloor.set(floor, (completedCountByFloor.get(floor) ?? 0) + 1);
      if (ev.file) {
        completedKeys.add(`${floor}:${ev.file}:${ev.part ?? 1}`);
      }
      if (ev.actor) {
        const start = activeStartByActor.get(ev.actor);
        if (start && ev.ts >= start.ts) {
          bucket.durationMs += ev.ts - start.ts;
          activeStartByActor.delete(ev.actor);
        }
      }
    } else if (ev.type === "file_repaired") {
      bucket.retries += 1;
    } else if (ev.type === "error") {
      bucket.retries += 1;
      if (ev.actor) {
        const start = activeStartByActor.get(ev.actor);
        if (start && ev.ts >= start.ts) {
          bucket.durationMs += ev.ts - start.ts;
          activeStartByActor.delete(ev.actor);
        }
      }
    }
  }

  for (let floor = 1; floor <= 6; floor++) {
    const bucket = buckets.get(floor)!;
    bucket.calls = Math.max(
      startedCountByFloor.get(floor) ?? 0,
      completedCountByFloor.get(floor) ?? 0
    );
  }

  // Use exact token deltas from checkpoints when available.
  const orderedCheckpoints = [...(job.checkpoints ?? [])].sort((a, b) => a.ts - b.ts);
  let lastCheckpointTokens = 0;
  let checkpointDeltaSum = 0;
  for (const cp of orderedCheckpoints) {
    const bucket = buckets.get(cp.floor);
    if (!bucket) continue;
    const delta = Math.max(0, cp.totalTokens - lastCheckpointTokens);
    lastCheckpointTokens = Math.max(lastCheckpointTokens, cp.totalTokens);
    if (delta > 0) {
      bucket.checkpointTokens += delta;
      bucket.hasCheckpointTokenDelta = true;
      checkpointDeltaSum += delta;
    }
    for (const changed of cp.changedPaths) {
      if (isRealFileLabel(changed)) bucket.files.add(changed);
    }
  }

  const totalTokens = Math.max(0, Math.round(job.tokenUsage?.totalTokens ?? 0));
  const totalCalls = Array.from(buckets.values()).reduce((s, b) => s + b.calls, 0);

  const floors: FloorTraceMetric[] = [];
  let allocatedTokens = 0;

  if (checkpointDeltaSum > 0) {
    for (let floor = 1; floor <= 6; floor++) {
      const bucket = buckets.get(floor)!;
      const tokens = bucket.checkpointTokens;
      allocatedTokens += tokens;
      floors.push({
        floor,
        name: FLOOR_NAME_MAP.get(floor) ?? `Planta ${floor}`,
        calls: bucket.calls,
        tokens,
        retries: bucket.retries,
        filesTouched: Array.from(bucket.files).sort((a, b) => a.localeCompare(b)),
        durationMs: bucket.durationMs,
      });
    }
    // Attribute any residual tokens recorded after the latest checkpoint to the highest active floor.
    const remainder = totalTokens - allocatedTokens;
    if (remainder > 0) {
      const targetFloor =
        [...floors].reverse().find((f) => f.calls > 0 || f.tokens > 0) ?? floors[floors.length - 1];
      targetFloor.tokens += remainder;
    }
  } else if (totalTokens > 0 && totalCalls > 0) {
    let remaining = totalTokens;
    const activeFloors = [1, 2, 3, 4, 5, 6].filter((f) => buckets.get(f)!.calls > 0);
    for (let floor = 1; floor <= 6; floor++) {
      const bucket = buckets.get(floor)!;
      let tokens = 0;
      if (bucket.calls > 0) {
        const isLast = floor === activeFloors[activeFloors.length - 1];
        tokens = isLast
          ? remaining
          : Math.min(remaining, Math.round((totalTokens * bucket.calls) / totalCalls));
        remaining -= tokens;
      }
      floors.push({
        floor,
        name: FLOOR_NAME_MAP.get(floor) ?? `Planta ${floor}`,
        calls: bucket.calls,
        tokens,
        retries: bucket.retries,
        filesTouched: Array.from(bucket.files).sort((a, b) => a.localeCompare(b)),
        durationMs: bucket.durationMs,
      });
    }
  } else {
    for (let floor = 1; floor <= 6; floor++) {
      const bucket = buckets.get(floor)!;
      floors.push({
        floor,
        name: FLOOR_NAME_MAP.get(floor) ?? `Planta ${floor}`,
        calls: bucket.calls,
        tokens: 0,
        retries: bucket.retries,
        filesTouched: Array.from(bucket.files).sort((a, b) => a.localeCompare(b)),
        durationMs: bucket.durationMs,
      });
    }
  }

  const decisions = sortedActivity
    .filter(
      (ev) =>
        ev.type === "review_decided" ||
        ev.type === "floor_signal" ||
        ev.type === "checkpoint_restored"
    )
    .map((ev) => ({
      ts: ev.ts,
      ...(ev.stage ? { stage: ev.stage as WorkflowStageId } : {}),
      ...(ev.action ? { action: ev.action } : {}),
      message:
        ev.message ??
        (ev.type === "review_decided"
          ? `Revisión: ${ev.action ?? "decisión"}`
          : `Señal de planta: ${ev.signal ?? "info"}`),
    }));

  return {
    jobId: job.id,
    goal: job.goal,
    projectType: job.projectType ?? "software",
    status: job.status,
    mode: job.mode,
    generatedAt: Date.now(),
    totalTokens,
    ...(typeof job.maxTokensBudget === "number" ? { maxTokensBudget: job.maxTokensBudget } : {}),
    floors,
    checkpoints: orderedCheckpoints,
    decisions,
    ...(job.quality?.verification ? { verification: job.quality.verification } : {}),
    ...(job.quality?.summary ? { qualitySummary: job.quality.summary } : {}),
  };
}

function formatDurationShort(ms: number): string {
  if (ms <= 0) return "0 s";
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

/**
 * Formats a TraceReportPayload as clean Spanish Markdown for downloadable audit reports.
 */
export function formatTraceReportMarkdown(report: TraceReportPayload): string {
  const lines: string[] = [
    `# Informe de trazabilidad — Vértice (${report.jobId})`,
    "",
    `- **Objetivo:** ${report.goal}`,
    `- **Tipo:** ${report.projectType} · **Modo:** ${report.mode} · **Estado:** ${report.status}`,
    `- **Tokens totales:** ${report.totalTokens.toLocaleString("es-ES")}${
      report.maxTokensBudget ? ` / ${report.maxTokensBudget.toLocaleString("es-ES")}` : ""
    }`,
    `- **Generado:** ${new Date(report.generatedAt).toISOString()}`,
    "",
    "## Métricas por planta (P1–P6)",
    "",
    "| Planta | Nombre | Llamadas | Tokens | Reintentos | Duración | Archivos |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: |",
  ];

  for (const f of report.floors) {
    lines.push(
      `| P${f.floor} | ${f.name} | ${f.calls} | ${f.tokens.toLocaleString("es-ES")} | ${f.retries} | ${formatDurationShort(f.durationMs)} | ${f.filesTouched.length} |`
    );
  }

  lines.push("", "## Checkpoints por planta", "");
  if (report.checkpoints.length === 0) {
    lines.push("_Sin checkpoints registrados para este trabajo._");
  } else {
    for (const cp of report.checkpoints) {
      lines.push(
        `- **P${cp.floor} · ${cp.label}** (\`${cp.id}\`) — ${cp.fileCount} archivo(s), ${cp.changedPaths.length} cambio(s), ${cp.totalTokens.toLocaleString("es-ES")} tok`
      );
    }
  }

  if (report.verification) {
    const v = report.verification;
    lines.push(
      "",
      "## Verificación técnica P6",
      "",
      `- **Sintaxis (esbuild):** ${v.syntaxPassed}/${v.syntaxPassed + v.syntaxFailed}`,
      `- **JSON:** ${Math.max(0, v.jsonChecked - v.jsonFailed)}/${v.jsonChecked}`,
      `- **Imports relativos:** ${Math.max(0, v.importsChecked - v.brokenImports)}/${v.importsChecked}`,
      `- **Enlaces HTML rotos:** ${v.htmlLinksBroken}`
    );
  }

  if (report.qualitySummary) {
    lines.push("", "## Resumen QA", "", report.qualitySummary);
  }

  lines.push("", "## Decisiones y restauraciones", "");
  if (report.decisions.length === 0) {
    lines.push("_Sin decisiones humanas registradas._");
  } else {
    for (const d of report.decisions) {
      lines.push(
        `- \`${new Date(d.ts).toISOString()}\`${d.stage ? ` [${d.stage}]` : ""}: ${d.message}`
      );
    }
  }

  lines.push("");
  return lines.join("\n");
}
