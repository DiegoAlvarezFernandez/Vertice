import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  appendFloorCheckpoint,
  buildFloorTraceReport,
  computeCheckpointDiff,
  computeLineDiff,
  createFloorCheckpoint,
  formatTraceReportMarkdown,
} from "./checkpoints";
import { HttpError, VerticeOrchestrator } from "./orchestrator";
import type { UploadFilePayload } from "../types";

function makeTextFile(filePath: string, content: string, mediaType = "text/plain"): UploadFilePayload {
  return {
    path: filePath,
    mediaType,
    size: Buffer.byteLength(content, "utf-8"),
    isText: true,
    content,
  };
}

async function waitFor(predicate: () => boolean, label: string, timeoutMs = 4000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error(`Timeout esperando: ${label}`);
}

describe("checkpoints engine", () => {
  it("omits binary and oversized files and evicts oldest snapshots under memory limits", () => {
    const cp1 = createFloorCheckpoint({
      id: "cp-1",
      floor: 1,
      label: "Base",
      totalTokens: 100,
      maxFileBytes: 100,
      files: [
        { path: "small.txt", isText: true, content: "hola mundo" },
        { path: "huge.txt", isText: true, content: "x".repeat(250) },
        { path: "logo.png", isText: false, content: "" },
      ],
    });

    assert.equal(cp1.fileCount, 1);
    assert.deepEqual(cp1.omittedPaths, ["huge.txt"]);
    assert.deepEqual(cp1.changedPaths, ["small.txt"]);

    const cp2 = createFloorCheckpoint({
      id: "cp-2",
      floor: 2,
      label: "Diseño",
      totalTokens: 250,
      previous: cp1,
      files: [{ path: "small.txt", isText: true, content: "a".repeat(80) }],
    });
    const cp3 = createFloorCheckpoint({
      id: "cp-3",
      floor: 3,
      label: "Código",
      totalTokens: 450,
      previous: cp2,
      files: [{ path: "small.txt", isText: true, content: "b".repeat(80) }],
    });

    // Enforce total byte budget: cp1+cp2+cp3 = 170B > 120B, so cp1 and cp2 are evicted keeping cp3
    let history = appendFloorCheckpoint([], cp1, { maxCheckpoints: 5, maxTotalBytes: 120 });
    history = appendFloorCheckpoint(history, cp2, { maxCheckpoints: 5, maxTotalBytes: 120 });
    history = appendFloorCheckpoint(history, cp3, { maxCheckpoints: 5, maxTotalBytes: 120 });

    assert.equal(history.length, 1);
    assert.equal(history[0].id, "cp-3");

    // Enforce max count cap
    const many = [1, 2, 3, 4].reduce(
      (acc, n) =>
        appendFloorCheckpoint(
          acc,
          createFloorCheckpoint({
            id: `cp-c${n}`,
            floor: n,
            label: `P${n}`,
            totalTokens: n * 10,
            files: [{ path: "f.ts", isText: true, content: `const v = ${n};` }],
          }),
          { maxCheckpoints: 2, maxTotalBytes: 100_000 }
        ),
      [] as ReturnType<typeof createFloorCheckpoint>[]
    );
    assert.deepEqual(many.map((c) => c.id), ["cp-c3", "cp-c4"]);
  });

  it("computeLineDiff handles add, remove, modify, new file, identical file, and truncation cap", () => {
    const identical = computeLineDiff("a\nb\n", "a\nb\n");
    assert.equal(identical.hunks.length, 0);
    assert.equal(identical.addedLines, 0);
    assert.equal(identical.removedLines, 0);

    const newFile = computeLineDiff("", "line1\nline2");
    assert.equal(newFile.addedLines, 2);
    assert.equal(newFile.removedLines, 0);
    assert.equal(newFile.hunks.length, 1);

    const modified = computeLineDiff("alpha\nbeta\ngamma\ndelta", "alpha\nBETA\ngamma\nepsilon\nzeta");
    assert.equal(modified.removedLines, 2);
    assert.equal(modified.addedLines, 3);
    assert.ok(modified.hunks[0].lines.some((l) => l.type === "removed" && l.content === "beta"));
    assert.ok(modified.hunks[0].lines.some((l) => l.type === "added" && l.content === "BETA"));

    const bigBefore = Array.from({ length: 40 }, (_, i) => `old-${i}`).join("\n");
    const bigAfter = Array.from({ length: 40 }, (_, i) => `new-${i}`).join("\n");
    const capped = computeLineDiff(bigBefore, bigAfter, { maxLines: 12 });
    assert.equal(capped.truncated, true);
    const totalEmitted = capped.hunks.reduce((s, h) => s + h.lines.length, 0);
    assert.equal(totalEmitted, 12);
  });

  it("computeCheckpointDiff returns file summaries and rejects traversal paths", () => {
    const prev = createFloorCheckpoint({
      id: "prev",
      floor: 1,
      label: "P1",
      totalTokens: 50,
      files: [
        { path: "a.ts", isText: true, content: "export const a = 1;" },
        { path: "old.ts", isText: true, content: "export const old = true;" },
      ],
    });
    const curr = createFloorCheckpoint({
      id: "curr",
      floor: 3,
      label: "P3",
      totalTokens: 150,
      previous: prev,
      files: [
        { path: "a.ts", isText: true, content: "export const a = 2;" },
        { path: "new.ts", isText: true, content: "export const created = true;" },
      ],
    });

    const diff = computeCheckpointDiff(curr, prev, "../../etc/passwd");
    assert.deepEqual(
      diff.files.map((f) => `${f.path}:${f.status}`),
      ["a.ts:modified", "new.ts:added", "old.ts:removed"]
    );
    // Unsafe requested path falls back safely to the first changed file in the checkpoint
    assert.equal(diff.selectedPath, "a.ts");
    assert.ok(diff.hunks.length > 0);
  });

  it("buildFloorTraceReport aggregates calls, retries, duration, tokens, and formats Markdown", () => {
    const report = buildFloorTraceReport({
      id: "job-trace",
      goal: "App de prueba",
      projectType: "software",
      status: "completed",
      mode: "scratch",
      createdAt: 1000,
      updatedAt: 5000,
      tokenUsage: {
        inputTokens: 300,
        outputTokens: 200,
        totalTokens: 500,
        requests: 3,
        estimated: false,
      },
      activity: [
        { id: "1", ts: 1000, type: "agent_started", actor: "agent-1", stage: "architecture", file: "plan.json" },
        { id: "2", ts: 1500, type: "agent_completed", actor: "agent-1", stage: "architecture", file: "plan.json" },
        { id: "3", ts: 2000, type: "agent_started", actor: "agent-5", stage: "development", file: "src/app.ts", part: 1 },
        { id: "4", ts: 2800, type: "agent_completed", actor: "agent-5", stage: "development", file: "src/app.ts", part: 1 },
        { id: "5", ts: 3000, type: "file_repaired", actor: "agent-11", stage: "quality", file: "src/app.ts" },
        { id: "6", ts: 3200, type: "review_decided", stage: "quality", action: "approve", message: "Aprobado" },
      ],
      checkpoints: [
        { id: "cp-1", floor: 1, label: "P1", ts: 1500, totalTokens: 120, fileCount: 1, changedPaths: ["plan.json"] },
        { id: "cp-3", floor: 3, label: "P3", ts: 2800, totalTokens: 420, fileCount: 1, changedPaths: ["src/app.ts"] },
        { id: "cp-6", floor: 6, label: "P6", ts: 3500, totalTokens: 500, fileCount: 1, changedPaths: [] },
      ],
    });

    const p1 = report.floors.find((f) => f.floor === 1)!;
    const p3 = report.floors.find((f) => f.floor === 3)!;
    const p6 = report.floors.find((f) => f.floor === 6)!;
    assert.equal(p1.tokens, 120);
    assert.equal(p1.durationMs, 500);
    assert.equal(p3.tokens, 300);
    assert.equal(p3.durationMs, 800);
    assert.equal(p6.tokens, 80);
    assert.equal(p6.retries, 1);
    assert.equal(report.decisions.length, 1);

    const md = formatTraceReportMarkdown(report);
    assert.match(md, /# Informe de trazabilidad — Vértice \(job-trace\)/);
    assert.match(md, /\| P3 \|/);
    assert.match(md, /Aprobado/);
  });

  it("orchestrator captures checkpoints, restores files without affecting other jobs, serves trace reports, and loads legacy state.json safely", async () => {
    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async () =>
          ({
            conventions: { naming: "default" },
            filesToModify: [{ path: "app.ts", purpose: "Principal", floor: 3, dependsOn: [] }],
            filesToPreserve: ["logo.bin"],
          }) as never,
        generateText: async ({ systemInstruction }) => {
          if (systemInstruction.includes("QA senior")) {
            return JSON.stringify({ summary: "OK", actionableFindings: [], filesToRepair: [] });
          }
          return 'export const version = "v2";\n';
        },
      },
    });

    // Job A (untouched control job)
    const jobA = await orchestrator.submitProject(
      "Proyecto control A",
      [makeTextFile("other.ts", "export const a = 1;\n", "text/typescript")],
      "software"
    );
    await waitFor(
      () => orchestrator.getJobSummary(jobA.id).workflow.architecture.status === "waiting_confirmation",
      "jobA waiting P1"
    );
    orchestrator.cancelJob(jobA.id);

    // Job B (runs full P1 -> P6)
    const jobB = await orchestrator.submitProject(
      "Proyecto con checkpoints",
      [
        makeTextFile("app.ts", 'export const version = "v1";\n', "text/typescript"),
        {
          path: "logo.bin",
          mediaType: "application/octet-stream",
          size: 4,
          isText: false,
          content: "",
          base64: Buffer.from([1, 2, 3, 4]).toString("base64"),
        },
      ],
      "software"
    );
    await waitFor(
      () => orchestrator.getJobSummary(jobB.id).workflow.architecture.status === "waiting_confirmation",
      "jobB waiting P1"
    );
    orchestrator.submitReview(jobB.id, "architecture", "approve", "");

    await waitFor(
      () => orchestrator.getJobSummary(jobB.id).workflow.development.status === "waiting_confirmation",
      "jobB waiting development"
    );

    const cpListWhileWaiting = orchestrator.getJobCheckpoints(jobB.id);
    const p1Cp = cpListWhileWaiting.checkpoints.find((c) => c.floor === 1);
    const p3Cp = cpListWhileWaiting.checkpoints.find((c) => c.floor === 3);
    assert.ok(p1Cp, "expected P1 checkpoint");
    assert.ok(p3Cp, "expected P3 checkpoint");

    const diffP3 = orchestrator.getCheckpointDiff(jobB.id, p3Cp.id, "app.ts");
    assert.equal(diffP3.selectedPath, "app.ts");
    assert.ok(diffP3.hunks.length > 0);

    // Complete P6 so jobB.quality.verification is populated before rollback
    orchestrator.submitReview(jobB.id, "development", "approve", "");
    await waitFor(
      () => orchestrator.getJobSummary(jobB.id).workflow.quality.status === "waiting_confirmation",
      "jobB waiting P6"
    );
    orchestrator.submitReview(jobB.id, "quality", "approve", "");
    await waitFor(
      () => orchestrator.getJobSummary(jobB.id).status === "completed",
      "jobB completed P6"
    );

    // Restore P1 (while job is completed — allowed; running would throw 409)
    const restoredSummary = await orchestrator.restoreCheckpoint(jobB.id, p1Cp.id);
    assert.ok(restoredSummary.activity.some((e) => e.type === "checkpoint_restored"));
    assert.ok(restoredSummary.quality?.verification, "expected quality.verification after restore");
    assert.ok(
      restoredSummary.quality.verification.filesChecked >= 1,
      "expected verifier to check restored JS/TS files"
    );

    const restoredFiles = orchestrator.getJobFiles(jobB.id);
    const restoredApp = restoredFiles.find((f) => f.path === "app.ts");
    assert.equal(restoredApp?.content, 'export const version = "v1";\n');
    // Preserved binary file must survive rollback intact
    assert.ok(restoredFiles.some((f) => f.path === "logo.bin"));

    // Job A must be completely unaffected
    const jobAFiles = orchestrator.getJobFiles(jobA.id);
    assert.equal(jobAFiles.find((f) => f.path === "other.ts")?.content, "export const a = 1;\n");

    // Trace report formats
    const jsonReport = orchestrator.getTraceReport(jobB.id, "json");
    assert.equal(jsonReport.mediaType, "application/json; charset=utf-8");
    const parsed = JSON.parse(jsonReport.content);
    assert.equal(parsed.jobId, jobB.id);
    assert.equal(parsed.floors.length, 6);

    const mdReport = orchestrator.getTraceReport(jobB.id, "md");
    assert.equal(mdReport.mediaType, "text/markdown; charset=utf-8");
    assert.match(mdReport.content, /Checkpoints por planta/);

    // Verify restore rejects when status is running
    const internalJob = (
      orchestrator as unknown as { jobs: Map<string, { status: string }> }
    ).jobs.get(jobB.id)!;
    internalJob.status = "running";
    await assert.rejects(
      () => orchestrator.restoreCheckpoint(jobB.id, p1Cp.id),
      (err: unknown) => err instanceof HttpError && err.statusCode === 409
    );
    internalJob.status = "completed";

    // Legacy state.json backwards compatibility (no checkpoints field)
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vertice-legacy-cp-"));
    const legacyStatePath = path.join(tmpDir, "state.json");
    try {
      fs.writeFileSync(
        legacyStatePath,
        JSON.stringify({
          reliability: { jobsCompleted: 1, filesGenerated: 1, autoRepairsSucceeded: 0, failedFiles: 0 },
          jobs: [
            {
              id: "legacy1",
              goal: "Antiguo",
              status: "completed",
              mode: "scratch",
              sourceFiles: [],
              files: [],
              workflow: {
                architecture: { status: "completed", label: "Planificación", detail: "OK" },
                development: { status: "completed", label: "Desarrollo", detail: "OK" },
                quality: { status: "completed", label: "Calidad", detail: "OK" },
              },
              quality: null,
              errors: [],
              activity: [],
              createdAt: 100,
              updatedAt: 200,
              pendingStage: null,
              reviewFeedback: {},
            },
          ],
        }),
        "utf-8"
      );
      const legacyOrch = new VerticeOrchestrator({
        stateFilePath: legacyStatePath,
        providerReadyOverride: false,
      });
      const legacyCps = legacyOrch.getJobCheckpoints("legacy1");
      assert.deepEqual(legacyCps.checkpoints, []);
      assert.equal(legacyCps.floors.length, 6);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
