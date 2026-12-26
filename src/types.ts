export type WorkflowStageId = "architecture" | "development" | "quality";

export type ProjectType = "software" | "document" | "game" | "script";

export type FloorSignal = "red" | "yellow" | "green";

export interface FloorSignalRecord {
  state: FloorSignal;
  note?: string;
  updatedAt: number;
}

export type FloorWorkState =
  | "idle"
  | "working"
  | "waiting"
  | "error"
  | "review"
  | "approved";

export type ElevatorTripPhase =
  | "idle"
  | "boarding"
  | "riding_up"
  | "delivering"
  | "returning_down";

export interface ElevatorTrip {
  id: string;
  fromFloor: number;
  toFloor: number;
  agentName: string;
  jacketColor: string;
  phase: ElevatorTripPhase;
}

export type StageStatus =
  | "idle"
  | "queued"
  | "working"
  | "waiting_confirmation"
  | "completed"
  | "error";

export type JobStatus =
  | "queued"
  | "running"
  | "waiting_review"
  | "completed"
  | "completed_with_errors"
  | "cancelled";

export type AgentState = "Idle" | "Working" | "Handoff" | "Error";

export type FileStatus =
  | "queued"
  | "working"
  | "completed"
  | "preserved"
  | "error";

export type ViewId = "studio" | "agents" | "files" | "history";

export interface AgentInfo {
  id: string;
  name: string;
  role: string;
  floor: number;
  state: AgentState;
  jobId: string | null;
  file: string | null;
  part: number | null;
  activity: string;
  tasksCompleted: number;
}

export interface FloorDefinition {
  id: number;
  name: string;
  subtitle: string;
  stageId?: WorkflowStageId;
}

export interface PlanEntry {
  path: string;
  purpose: string;
}

export interface FilePartRecord {
  id: string;
  number: number;
  total: number;
  lineStart: number;
  lineEnd: number;
  charStart: number;
  charEnd: number;
  status: FileStatus;
  agentId: string | null;
  error?: string;
}

export interface FileRecord {
  path: string;
  mediaType: string;
  size: number;
  originalSize: number;
  isText: boolean;
  editable: boolean;
  purpose?: string;
  status: FileStatus;
  changed: boolean;
  autoRepaired?: boolean;
  error?: string;
  parts: FilePartRecord[];
  content?: string;
  originalContent?: string;
}

export type DocumentTargetFormat = "pdf" | "docx" | "html" | "md";

export interface GlossaryTerm {
  term: string;
  definition: string;
}

export interface BlueprintFileSpec {
  path: string;
  purpose: string;
  floor: number;
  dependsOn: string[];
}

export interface DocumentSectionSpec {
  id: string;
  title: string;
  objective: string;
  estimatedWords: number;
  dependsOn: string[];
  requiresTable?: boolean;
  requiresVisual?: boolean;
}

export interface DocumentBlueprint {
  title: string;
  subtitle?: string;
  audience: string;
  tone: string;
  targetFormat: DocumentTargetFormat;
  targetWordCount: number;
  executiveSummaryGoal: string;
  coverNote?: string;
  glossary: GlossaryTerm[];
  sections: DocumentSectionSpec[];
}

export interface ProjectConventions {
  naming?: string;
  cssTokensOrRoutes?: string;
  glossary?: GlossaryTerm[];
}

export interface ProjectBlueprint {
  files: BlueprintFileSpec[];
  conventions: ProjectConventions;
  document?: DocumentBlueprint;
}

export interface PrimaryDeliverable {
  path: string;
  htmlPath?: string;
  mdPath?: string;
  format?: DocumentTargetFormat | string;
  title?: string;
}

export interface WorkflowStageState {
  status: StageStatus;
  label: string;
  detail: string;
  reviewRound?: number;
  plan?: PlanEntry[];
  blueprint?: ProjectBlueprint;
  feedback?: string;
}

export interface AuditFinding {
  file: string;
  severity: "error" | "warning" | "info";
  rule: string;
  message: string;
  line?: number;
}

export interface TechnicalVerificationSummary {
  filesChecked: number;
  syntaxPassed: number;
  syntaxFailed: number;
  jsonChecked: number;
  jsonFailed: number;
  importsChecked: number;
  brokenImports: number;
  htmlLinksBroken: number;
}

export interface QualityReport {
  status: "passed" | "warning" | "failed";
  summary: string;
  findings: AuditFinding[];
  aiCritique: string;
  checkedFiles: number;
  actionableFindings?: string[];
  repairFiles?: string[];
  verification?: TechnicalVerificationSummary;
}

export interface ActivityEvent {
  id: string;
  ts: number;
  type:
    | "project_submitted"
    | "stage_started"
    | "agent_started"
    | "agent_completed"
    | "agent_handoff"
    | "file_completed"
    | "file_repaired"
    | "file_updated"
    | "review_requested"
    | "review_decided"
    | "floor_signal"
    | "checkpoint_created"
    | "checkpoint_restored"
    | "project_completed"
    | "project_cancelled"
    | "error";
  actor?: string;
  stage?: WorkflowStageId;
  file?: string;
  part?: number;
  fromFloor?: number;
  toFloor?: number;
  signal?: FloorSignal;
  action?: "approve" | "revise";
  status?: string;
  message?: string;
}

export interface JobError {
  file: string | null;
  message: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  requests: number;
  estimated: boolean;
}

export interface GenerationProgressEvent {
  jobId: string;
  stage: WorkflowStageId;
  floor: number;
  file: string;
  part?: number;
  charsReceived: number;
  snippet: string;
  done?: boolean;
  ts: number;
}

export interface JobSummary {
  id: string;
  goal: string;
  projectType?: ProjectType;
  status: JobStatus;
  mode: "scratch" | "modify";
  files: Omit<FileRecord, "content" | "originalContent">[];
  workflow: Record<WorkflowStageId, WorkflowStageState>;
  floorSignals?: Record<number, FloorSignalRecord>;
  checkpoints?: FloorCheckpoint[];
  blueprint?: ProjectBlueprint;
  primaryDeliverable?: PrimaryDeliverable;
  tokenUsage?: TokenUsage;
  maxTokensBudget?: number;
  pausedByBudget?: boolean;
  pausedByFloor?: number | null;
  quality: QualityReport | null;
  errors: JobError[];
  activity: ActivityEvent[];
  createdAt: number;
  updatedAt: number;
  pendingStage: WorkflowStageId | null;
}

export interface FloorCheckpoint {
  id: string;
  floor: number;
  label: string;
  ts: number;
  totalTokens: number;
  fileCount: number;
  changedPaths: string[];
}

export type DiffLineType = "context" | "added" | "removed";

export interface DiffLine {
  type: DiffLineType;
  content: string;
  oldLine?: number;
  newLine?: number;
}

export interface FileDiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface CheckpointDiffFileSummary {
  path: string;
  status: "added" | "modified" | "removed";
  addedLines: number;
  removedLines: number;
}

export interface CheckpointDiffResult {
  checkpointId: string;
  floor: number;
  label: string;
  comparedTo: string | null;
  files: CheckpointDiffFileSummary[];
  selectedPath: string | null;
  hunks: FileDiffHunk[];
  truncated: boolean;
}

export interface FloorTraceMetric {
  floor: number;
  name: string;
  calls: number;
  tokens: number;
  retries: number;
  filesTouched: string[];
  durationMs: number;
}

export interface TraceReportPayload {
  jobId: string;
  goal: string;
  projectType: ProjectType;
  status: JobStatus;
  mode: "scratch" | "modify";
  generatedAt: number;
  totalTokens: number;
  maxTokensBudget?: number;
  floors: FloorTraceMetric[];
  checkpoints: FloorCheckpoint[];
  decisions: Array<{
    ts: number;
    stage?: WorkflowStageId;
    action?: string;
    message: string;
  }>;
  verification?: TechnicalVerificationSummary;
  qualitySummary?: string;
}

export interface UploadFilePayload {
  path: string;
  mediaType: string;
  size: number;
  isText: boolean;
  content: string;
  base64?: string;
}

export interface ReliabilityMetrics {
  jobsCompleted: number;
  filesGenerated: number;
  autoRepairsSucceeded: number;
  failedFiles: number;
}

export interface StudioSnapshot {
  agents: AgentInfo[];
  jobs: JobSummary[];
  activeModel: string;
  providerReady: boolean;
  reliability: ReliabilityMetrics;
  tokenUsage: TokenUsage;
}

export interface ReviewFilePreview {
  path: string;
  size: number;
  isText: boolean;
  status: FileStatus;
  changed: boolean;
  autoRepaired?: boolean;
  purpose?: string;
  preview: string | null;
  truncated: boolean;
}

export interface ReviewPayload {
  jobId: string;
  stage: WorkflowStageId;
  detail: string;
  plan: PlanEntry[];
  files: ReviewFilePreview[];
  quality: QualityReport | null;
  offset: number;
  limit: number;
  totalFiles: number;
}
