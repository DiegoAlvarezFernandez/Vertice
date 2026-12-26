import type {
  ActivityEvent,
  AgentInfo,
  FileRecord,
  FloorSignalRecord,
  GenerationProgressEvent,
  JobError,
  JobStatus,
  PrimaryDeliverable,
  ProjectBlueprint,
  ProjectType,
  QualityReport,
  TokenUsage,
  WorkflowStageId,
  WorkflowStageState,
} from "../types";
import { inferPreferredFloor } from "../lib/blueprint";
import { splitTextSmart } from "../lib/projectRules";
import type { StoredFloorCheckpoint } from "./checkpoints";
import type { DocumentLlmClient } from "./documentPipeline";

export interface InternalSourceFile {
  path: string;
  mediaType: string;
  isText: boolean;
  editable: boolean;
  purpose?: string;
  floor?: number;
  dependsOn?: string[];
  content: string;
  originalContent: string;
  binaryBase64?: string;
  parts: ReturnType<typeof splitTextSmart>;
}

export interface PendingDecision {
  resolve: (decision: { action: "approve" | "revise"; feedback: string }) => void;
  reject: (reason?: unknown) => void;
}

export interface InternalJob {
  id: string;
  goal: string;
  projectType?: ProjectType;
  status: JobStatus;
  mode: "scratch" | "modify";
  sourceFiles: InternalSourceFile[];
  files: FileRecord[];
  workflow: Record<WorkflowStageId, WorkflowStageState>;
  floorSignals?: Record<number, FloorSignalRecord>;
  checkpoints?: StoredFloorCheckpoint[];
  blueprint?: ProjectBlueprint;
  primaryDeliverable?: PrimaryDeliverable;
  tokenUsage?: TokenUsage;
  maxTokensBudget?: number;
  budgetWarned80?: boolean;
  pausedByBudget?: boolean;
  pausedByFloor?: number | null;
  quality: QualityReport | null;
  errors: JobError[];
  activity: ActivityEvent[];
  createdAt: number;
  updatedAt: number;
  pendingStage: WorkflowStageId | null;
  confirmations: Partial<Record<WorkflowStageId, PendingDecision>>;
  reviewFeedback: Partial<Record<WorkflowStageId, string>>;
  cancelled: boolean;
}

export type Subscriber = (payload: { type: string; data: unknown }) => void;

export interface VerticeOrchestratorOptions {
  llm?: DocumentLlmClient;
  disableDisk?: boolean;
  providerReadyOverride?: boolean;
  handoffMs?: number;
  broadcastThrottleMs?: number;
  stateFilePath?: string;
}

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string
  ) {
    super(message);
  }
}

export interface OrchestratorRuntimeHost {
  llm: DocumentLlmClient;
  handoffMs: number;
  runLimited: <T>(task: () => Promise<T>) => Promise<T>;
  acquireAgent: (preferredFloor: number, signal?: AbortSignal) => Promise<string>;
  releaseAgent: (agentId: string) => void;
  getAgentOrThrow: (agentId: string) => AgentInfo;
  getJobSignal: (jobId: string) => AbortSignal | undefined;
  recordActivity: (job: InternalJob, partial: Omit<ActivityEvent, "id" | "ts">) => void;
  recordTokenUsage: (job: InternalJob, usage: TokenUsage) => void;
  broadcastSnapshot: (immediate?: boolean) => void;
  emitProgress: (job: InternalJob, event: Omit<GenerationProgressEvent, "jobId" | "ts">) => void;
  waitIfPaused: (job: InternalJob) => Promise<void>;
  captureFloorCheckpoint: (
    job: InternalJob,
    floor: number,
    label: string,
    overrideFiles?: InternalSourceFile[]
  ) => StoredFloorCheckpoint;
  incrementFilesGenerated: (count?: number) => void;
  incrementFailedFiles: (count?: number) => void;
  incrementAutoRepair: (count?: number) => void;
}

export function pickPreferredFloor(source: InternalSourceFile): number {
  if (source.floor && Number.isInteger(source.floor) && source.floor >= 1 && source.floor <= 6) {
    return source.floor;
  }
  return inferPreferredFloor(source.path);
}

export function buildFileRecord(source: InternalSourceFile): FileRecord {
  const parts = source.parts.length > 0 ? source.parts : splitTextSmart("");
  return {
    path: source.path,
    mediaType: source.mediaType,
    size: source.isText
      ? Buffer.byteLength(source.content, "utf-8")
      : source.binaryBase64
        ? Buffer.from(source.binaryBase64, "base64").length
        : 0,
    originalSize: source.isText
      ? Buffer.byteLength(source.originalContent, "utf-8")
      : source.binaryBase64
        ? Buffer.from(source.binaryBase64, "base64").length
        : 0,
    isText: source.isText,
    editable: source.editable,
    purpose: source.purpose,
    status: "queued",
    changed: false,
    parts: parts.map((p, index) => ({
      id: `${source.path}:${index + 1}`,
      number: index + 1,
      total: parts.length,
      lineStart: p.lineStart,
      lineEnd: p.lineEnd,
      charStart: p.charStart,
      charEnd: p.charEnd,
      status: "queued",
      agentId: null,
    })),
  };
}
