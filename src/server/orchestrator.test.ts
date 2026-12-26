import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { HttpError, VerticeOrchestrator } from "./orchestrator.ts";
import { createAbortError } from "./geminiClient.ts";
import type { JobSummary, UploadFilePayload } from "../types.ts";

function makeTextFile(path: string, content: string, mediaType = "text/plain"): UploadFilePayload {
  return {
    path,
    mediaType,
    size: Buffer.byteLength(content, "utf-8"),
    isText: true,
    content,
  };
}

async function waitFor(
  predicate: () => boolean,
  label: string,
  timeoutMs = 3000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error(`Timeout esperando condición: ${label}`);
}

function getJobOrThrow(orchestrator: VerticeOrchestrator, jobId: string): JobSummary {
  const snapshot = orchestrator.getSnapshot();
  const job = snapshot.jobs.find((j) => j.id === jobId);
  assert.ok(job, `Job ${jobId} debe existir en el snapshot`);
  return job;
}

describe("VerticeOrchestrator FASE 2 controls", () => {
  it("cancelJob aborts the in-flight AbortSignal immediately without retries", async () => {
    let signalSeen: AbortSignal | undefined;
    let calls = 0;

    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async () =>
          ({
            conventions: { naming: "default" },
            filesToModify: [{ path: "saludo.txt", purpose: "Optimizar saludo", floor: 3, dependsOn: [] }],
            filesToPreserve: [],
          }) as never,
        generateText: async ({ signal }) => {
          calls += 1;
          signalSeen = signal;
          return new Promise<string>((_resolve, reject) => {
            if (!signal) return;
            if (signal.aborted) {
              reject(createAbortError());
              return;
            }
            signal.addEventListener("abort", () => reject(createAbortError()), { once: true });
          });
        },
      },
    });

    const created = await orchestrator.submitProject(
      "Optimiza el saludo",
      [makeTextFile("saludo.txt", "hola", "text/plain")],
      "software"
    );

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.architecture.status === "waiting_confirmation",
      "plan de impacto P1 listo"
    );
    orchestrator.submitReview(created.id, "architecture", "approve", "");

    await waitFor(() => Boolean(signalSeen), "llamada LLM iniciada");
    assert.equal(calls, 1);

    const cancelled = orchestrator.cancelJob(created.id);
    assert.equal(cancelled.status, "cancelled");
    assert.equal(signalSeen?.aborted, true);

    await new Promise((r) => setTimeout(r, 40));
    assert.equal(calls, 1, "No debe reintentar tras cancelación del usuario");
    assert.equal(getJobOrThrow(orchestrator, created.id).status, "cancelled");
  });

  it("yellow signal without note on a waiting_confirmation floor throws HttpError 422", async () => {
    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async () =>
          ({
            conventions: { naming: "kebab", cssTokensOrRoutes: "default" },
            files: [{ path: "util.ts", purpose: "Utilidades", floor: 3, dependsOn: [] }],
          }) as never,
        generateText: async () => "Plan de arquitectura breve y claro.",
      },
    });

    const created = await orchestrator.submitProject(
      "Crea un módulo de utilidades",
      [],
      "software"
    );

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.architecture.status === "waiting_confirmation",
      "Planta 1 esperando confirmación"
    );

    assert.throws(
      () => orchestrator.setFloorSignal(created.id, 1, "yellow", "   "),
      (err: unknown) => err instanceof HttpError && err.statusCode === 422
    );

    // Job must remain waiting_confirmation when rejected
    assert.equal(
      getJobOrThrow(orchestrator, created.id).workflow.architecture.status,
      "waiting_confirmation"
    );

    // Cancel cleanly so no dangling promises remain
    orchestrator.cancelJob(created.id);
  });

  it("red signal pauses pipeline progression across floors and green resumes it", async () => {
    let releaseFirstFile!: () => void;
    let firstFileStarted = false;
    let secondFileStarted = false;

    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async () =>
          ({
            conventions: { naming: "kebab", cssTokensOrRoutes: "default" },
            files: [
              { path: "a.ts", purpose: "Base", floor: 3, dependsOn: [] },
              { path: "b.ts", purpose: "Dependiente", floor: 3, dependsOn: ["a.ts"] },
            ],
          }) as never,
        generateText: async ({ prompt }) => {
          if (prompt.includes("a.ts") && !firstFileStarted) {
            firstFileStarted = true;
            await new Promise<void>((resolve) => {
              releaseFirstFile = resolve;
            });
            return "export const a = 1;\n";
          }
          if (prompt.includes("b.ts")) {
            secondFileStarted = true;
            return "import { a } from './a';\nexport const b = a + 1;\n";
          }
          return "Plan arquitectónico listo.";
        },
      },
    });

    const created = await orchestrator.submitProject("Crea a.ts y b.ts en dos oleadas", [], "software");

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.architecture.status === "waiting_confirmation",
      "arquitectura lista"
    );

    // Approve floor 1 to enter wave 1 (a.ts)
    orchestrator.setFloorSignal(created.id, 1, "green");
    await waitFor(() => firstFileStarted, "oleada 1 iniciada");

    // Set red on floor 2 to pause before wave 2
    const pausedJob = orchestrator.setFloorSignal(created.id, 2, "red", "Revisar contrato");
    assert.equal(pausedJob.pausedByFloor, 2);

    // Finish wave 1; wave 2 must stay paused
    releaseFirstFile();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(secondFileStarted, false, "La oleada 2 no debe arrancar mientras siga en pausa roja");

    // Green on floor 2 resumes progression
    const resumedJob = orchestrator.setFloorSignal(created.id, 2, "green");
    assert.equal(resumedJob.pausedByFloor, null);

    await waitFor(() => secondFileStarted, "oleada 2 reanudada tras verde");
    orchestrator.cancelJob(created.id);
  });

  it("maxTokensBudget emits an 80% warning and pauses at 100% preserving generated state", async () => {
    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async (_sys, _prompt, _schema, _timeout, onUsage) => {
          onUsage?.({ inputTokens: 50, outputTokens: 35, totalTokens: 85, requests: 1, estimated: false });
          return {
            conventions: { naming: "kebab", cssTokensOrRoutes: "default" },
            files: [
              { path: "a.ts", purpose: "Base", floor: 3, dependsOn: [] },
              { path: "b.ts", purpose: "Dependiente", floor: 3, dependsOn: ["a.ts"] },
            ],
          } as never;
        },
        generateText: async ({ prompt, onUsage }) => {
          if (prompt.includes("a.ts")) {
            onUsage?.({ inputTokens: 15, outputTokens: 10, totalTokens: 25, requests: 1, estimated: false });
            return "export const a = 42;\n";
          }
          if (prompt.includes("b.ts")) {
            throw new Error("b.ts no debería ejecutarse al alcanzar el 100% del presupuesto");
          }
          return "Plan dentro de presupuesto.";
        },
      },
    });

    const created = await orchestrator.submitProject("Proyecto con presupuesto", [], "software", 100);

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.architecture.status === "waiting_confirmation",
      "arquitectura lista con 85% presupuesto"
    );

    const atArch = getJobOrThrow(orchestrator, created.id);
    assert.equal(atArch.tokenUsage?.totalTokens, 85);
    assert.ok(
      atArch.activity.some((ev) => ev.message?.includes("Presupuesto de tokens al 85%")),
      "Debe registrar alerta de presupuesto al superar el 80%"
    );
    assert.equal(Boolean(atArch.pausedByBudget), false);

    // Approve architecture -> wave 1 pushes usage to 110/100 and pauses before wave 2
    orchestrator.setFloorSignal(created.id, 1, "green");

    await waitFor(() => {
      const current = getJobOrThrow(orchestrator, created.id);
      return current.pausedByBudget === true && current.files.find((f) => f.path === "a.ts")?.status === "completed";
    }, "pausa automática al 100% del presupuesto tras completar a.ts");

    const paused = getJobOrThrow(orchestrator, created.id);
    assert.equal(paused.tokenUsage?.totalTokens, 110);
    assert.equal(paused.files.find((f) => f.path === "a.ts")?.status, "completed");
    assert.equal(paused.files.find((f) => f.path === "b.ts")?.status, "queued");
    assert.ok(
      paused.activity.some((ev) => ev.message?.includes("Presupuesto de tokens alcanzado")),
      "Debe registrar la pausa por límite de presupuesto"
    );

    orchestrator.cancelJob(created.id);
  });

  it("retrySingleFile recovers a completed_with_errors job and runs P6 quality re-audit", async () => {
    let failFirstAttempt = true;

    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async () =>
          ({
            conventions: { naming: "default" },
            filesToModify: [
              { path: "sano.ts", purpose: "Actualizar sano", floor: 3, dependsOn: [] },
              { path: "roto.ts", purpose: "Actualizar roto", floor: 3, dependsOn: [] },
            ],
            filesToPreserve: [],
          }) as never,
        generateText: async ({ systemInstruction, prompt }) => {
          if (systemInstruction.includes("Revisor de calidad")) {
            return '{"status":"passed","summary":"Auditoría P6 aprobada tras recuperación."}';
          }
          if (prompt.includes("roto.ts") && failFirstAttempt) {
            throw new Error("Fallo transitorio simulado en roto.ts");
          }
          if (prompt.includes("roto.ts")) {
            return "export const ok = true;\n";
          }
          if (prompt.includes("sano.ts")) {
            return "export const sano = 1;\n";
          }
          return "Plan arquitectónico mínimo.";
        },
      },
    });

    const created = await orchestrator.submitProject(
      "Actualiza sano.ts y roto.ts",
      [
        makeTextFile("sano.ts", "export const sano = 0;\n", "text/typescript"),
        makeTextFile("roto.ts", "export const ok = false;\n", "text/typescript"),
      ],
      "software"
    );

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.architecture.status === "waiting_confirmation",
      "plan de impacto P1 listo"
    );
    orchestrator.submitReview(created.id, "architecture", "approve", "");

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).status === "completed_with_errors",
      "proyecto finalizado con error en roto.ts"
    );

    const errored = getJobOrThrow(orchestrator, created.id);
    assert.equal(errored.workflow.development.status, "error");
    assert.ok(errored.errors.some((e) => e.file === "roto.ts"));

    // Recover the failed file
    failFirstAttempt = false;
    const recoveredRecord = await orchestrator.retrySingleFile(created.id, "roto.ts");
    assert.equal(recoveredRecord.status, "completed");

    const finalJob = getJobOrThrow(orchestrator, created.id);
    assert.equal(finalJob.errors.length, 0);
    assert.ok(finalJob.quality, "Debe ejecutar la re-auditoría P6 y guardar job.quality");
    assert.equal(finalJob.workflow.quality.status, "completed");
    assert.equal(finalJob.status, "completed");
  });

  it("buildArchive filters unsafe traversal paths and case-insensitive duplicates", async () => {
    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async () =>
          ({
            conventions: { naming: "kebab", cssTokensOrRoutes: "default" },
            files: [{ path: "safe.txt", purpose: "OK", floor: 5, dependsOn: [] }],
          }) as never,
        generateText: async () => "contenido seguro",
      },
    });

    const created = await orchestrator.submitProject("ZIP seguro", [], "software");
    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.architecture.status === "waiting_confirmation",
      "plan listo"
    );

    // Simulate tampered/legacy sourceFiles entering buildArchive
    const internalJob = (
      orchestrator as unknown as {
        jobs: Map<string, { files: unknown[]; sourceFiles: Array<{ path: string; isText: boolean; content: string }> }>;
      }
    ).jobs.get(created.id)!;
    internalJob.files = [{ path: "safe.txt", status: "completed", size: 4, isText: true, editable: true, mediaType: "text/plain" }];
    internalJob.sourceFiles = [
      { path: "safe.txt", isText: true, content: "hola" },
      { path: "SAFE.TXT", isText: true, content: "duplicado" },
      { path: "../evil.txt", isText: true, content: "traversal" },
      { path: ".env", isText: true, content: "SECRET=1" },
    ];

    const buffer = await orchestrator.buildArchive(created.id);
    const zip = await JSZip.loadAsync(buffer);
    const names = Object.keys(zip.files);
    assert.deepEqual(names, ["safe.txt"]);
    assert.equal(await zip.file("safe.txt")?.async("string"), "hola");
    orchestrator.cancelJob(created.id);
  });

  it("flushSave writes state synchronously to disk without waiting for the 400ms timer", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "vertice-flush-"));
    const stateFile = path.join(tmpDir, "state.json");
    try {
      const orchestrator = new VerticeOrchestrator({
        stateFilePath: stateFile,
        providerReadyOverride: true,
        handoffMs: 0,
        llm: {
          generateJson: async () =>
            ({
              conventions: { naming: "kebab", cssTokensOrRoutes: "default" },
              files: [{ path: "doc.md", purpose: "Doc", floor: 5, dependsOn: [] }],
            }) as never,
          generateText: async () => "listo",
        },
      });

      const created = await orchestrator.submitProject("Guardar inmediato", [], "software");
      orchestrator.flushSave();

      assert.equal(fs.existsSync(stateFile), true, "flushSave debe escribir state.json inmediatamente");
      const persisted = JSON.parse(fs.readFileSync(stateFile, "utf-8")) as { jobs: { id: string }[] };
      assert.ok(persisted.jobs.some((j) => j.id === created.id));
      orchestrator.cancelJob(created.id);
      orchestrator.flushSave();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("emits lightweight tokens SSE events and preserves accumulated usage without snapshot spam", async () => {
    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      broadcastThrottleMs: 120,
      llm: {
        generateJson: async () => ({ conventions: {}, files: [] }) as never,
        generateText: async () => "ok",
      },
    });

    const events: { type: string; data: unknown }[] = [];
    const unsubscribe = orchestrator.subscribe((ev) => {
      events.push(ev);
    });

    const created = await orchestrator.submitProject(
      "Medir tokens",
      [makeTextFile("a.txt", "uno")],
      "software"
    );
    orchestrator.cancelJob(created.id);

    // Clear submission/cancel snapshots and simulate 3 rapid LLM usage updates
    events.length = 0;
    const internal = orchestrator as unknown as {
      jobs: Map<string, unknown>;
      recordTokenUsage: (job: unknown, usage: { inputTokens: number; outputTokens: number; totalTokens: number; requests: number; estimated: boolean }) => void;
    };
    const job = internal.jobs.get(created.id)!;
    internal.recordTokenUsage(job, { inputTokens: 10, outputTokens: 5, totalTokens: 15, requests: 1, estimated: false });
    internal.recordTokenUsage(job, { inputTokens: 20, outputTokens: 10, totalTokens: 30, requests: 1, estimated: false });
    internal.recordTokenUsage(job, { inputTokens: 5, outputTokens: 5, totalTokens: 10, requests: 1, estimated: false });

    const tokenEvents = events.filter((e) => e.type === "tokens");
    const snapshotEvents = events.filter((e) => e.type === "snapshot");

    assert.equal(tokenEvents.length, 3);
    assert.equal(snapshotEvents.length, 0, "recordTokenUsage no debe emitir snapshots completos");

    const lastPayload = tokenEvents[2].data as {
      jobId: string;
      jobTokenUsage: { totalTokens: number; requests: number };
      totalTokenUsage: { totalTokens: number; requests: number };
    };
    assert.equal(lastPayload.jobId, created.id);
    assert.equal(lastPayload.jobTokenUsage.totalTokens, 55);
    assert.equal(lastPayload.jobTokenUsage.requests, 3);
    assert.equal(lastPayload.totalTokenUsage.totalTokens, 55);

    unsubscribe();
  });

  it("E2E document project runs P1->P6 through orchestrator with deliverables, handoffs, token isolation, and cancel cleanup", async () => {
    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      broadcastThrottleMs: 0,
      llm: {
        generateJson: async (_sys, _prompt, _schema, _timeout, onUsage) => {
          onUsage?.({ inputTokens: 100, outputTokens: 50, totalTokens: 150, requests: 1, estimated: false });
          return {
            title: "Plan de Continuidad E2E",
            subtitle: "Protocolo operativo de referencia",
            audience: "Dirección técnica",
            tone: "Ejecutivo y directo",
            targetFormat: "html",
            targetWordCount: 600,
            executiveSummaryGoal: "Asegurar recuperación ante incidencias.",
            glossary: [{ term: "RTO", definition: "Tiempo objetivo de recuperación." }],
            sections: [
              { id: "alcance", title: "Alcance", objective: "Definir sistemas críticos.", estimatedWords: 150, dependsOn: [] },
              { id: "respuesta", title: "Respuesta", objective: "Secuencia de actuación.", estimatedWords: 180, dependsOn: ["alcance"] },
            ],
          } as never;
        },
        generateText: async ({ systemInstruction, onUsage }) => {
          onUsage?.({ inputTokens: 20, outputTokens: 10, totalTokens: 30, requests: 1, estimated: false });
          if (systemInstruction.includes("Planta 2")) return `:root { --doc-accent: #1D4ED8; }`;
          if (systemInstruction.includes("Planta 3")) return "Contenido claro y verificable. Ventana exacta: [dato pendiente de confirmar].";
          if (systemInstruction.includes("Planta 4")) return `### Resumen operativo\n\n| Fase | Objetivo |\n| :--- | :--- |\n| Inicio | Contención |`;
          return "Auditoría editorial correcta y sin errores críticos.";
        },
      },
    });

    const jobA = await orchestrator.submitProject("Crea un plan de continuidad", [], "document");
    await waitFor(
      () => getJobOrThrow(orchestrator, jobA.id).workflow.architecture.status === "waiting_confirmation",
      "P1 esperando aprobación"
    );
    orchestrator.submitReview(jobA.id, "architecture", "approve", "");

    await waitFor(
      () => getJobOrThrow(orchestrator, jobA.id).workflow.development.status === "waiting_confirmation",
      "P5 esperando aprobación antes de P6"
    );
    orchestrator.submitReview(jobA.id, "development", "approve", "");

    await waitFor(
      () => getJobOrThrow(orchestrator, jobA.id).workflow.quality.status === "waiting_confirmation",
      "P6 esperando confirmación final"
    );
    orchestrator.submitReview(jobA.id, "quality", "approve", "");

    await waitFor(
      () => getJobOrThrow(orchestrator, jobA.id).status === "completed",
      "proyecto documento completado"
    );

    const completedA = getJobOrThrow(orchestrator, jobA.id);
    const md = orchestrator.getDeliverableFile(jobA.id, "md");
    const html = orchestrator.getDeliverableFile(jobA.id, "html");
    assert.equal(md.filename, "plan-de-continuidad-e2e.md");
    assert.ok(md.content.includes("Plan de Continuidad E2E"));
    assert.equal(html.filename, "plan-de-continuidad-e2e.html");
    assert.ok(html.content.includes("@media print"));
    assert.equal(completedA.primaryDeliverable?.mdPath, "documento.md");
    assert.equal(completedA.primaryDeliverable?.htmlPath, "documento.html");

    // Verify real elevator handoffs traversed 1->2->3->4->5->6
    const handoffs = completedA.activity
      .filter((e) => e.type === "agent_handoff")
      .map((e) => `${e.fromFloor}->${e.toFloor}`);
    assert.ok(handoffs.includes("1->2") && handoffs.includes("2->3") && handoffs.includes("3->4") && handoffs.includes("4->5") && handoffs.includes("5->6"));

    // Strict per-job vs global token isolation
    const tokensA = completedA.tokenUsage?.totalTokens ?? 0;
    assert.ok(tokensA > 0);
    assert.equal(orchestrator.getSnapshot().tokenUsage.totalTokens, tokensA);

    // Start a second job and cancel immediately -> global tokens include both, job A stays isolated
    const jobB = await orchestrator.submitProject("Segundo borrador cancelado", [], "document");
    await waitFor(
      () => getJobOrThrow(orchestrator, jobB.id).workflow.architecture.status === "waiting_confirmation",
      "jobB en P1"
    );
    const cancelledB = orchestrator.cancelJob(jobB.id);
    assert.equal(cancelledB.status, "cancelled");

    const finalSnap = orchestrator.getSnapshot();
    const afterA = finalSnap.jobs.find((j) => j.id === jobA.id)!;
    const afterB = finalSnap.jobs.find((j) => j.id === jobB.id)!;
    assert.equal(afterA.tokenUsage?.totalTokens, tokensA, "jobA tokenUsage debe permanecer aislado");
    assert.equal(
      finalSnap.tokenUsage.totalTokens,
      tokensA + (afterB.tokenUsage?.totalTokens ?? 0),
      "global tokenUsage debe ser la suma exacta de ambos proyectos reales"
    );
    assert.ok(finalSnap.agents.every((a) => a.state === "Idle"), "Todos los agentes deben quedar Idle tras cancelar");
  });

  it("resumeBudgetJob validates budget, expands or removes limit, and resumes paused wave execution", async () => {
    let secondFileStarted = false;

    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async (_sys, _prompt, _schema, _timeout, onUsage) => {
          onUsage?.({ inputTokens: 60, outputTokens: 30, totalTokens: 90, requests: 1, estimated: false });
          return {
            conventions: { naming: "kebab", cssTokensOrRoutes: "default" },
            files: [
              { path: "a.ts", purpose: "Base", floor: 3, dependsOn: [] },
              { path: "b.ts", purpose: "Dependiente", floor: 3, dependsOn: ["a.ts"] },
            ],
          } as never;
        },
        generateText: async ({ prompt, onUsage }) => {
          if (prompt.includes("Tu archivo asignado: a.ts")) {
            onUsage?.({ inputTokens: 15, outputTokens: 15, totalTokens: 30, requests: 1, estimated: false });
            return "export const a = 1;\n";
          }
          if (prompt.includes("Tu archivo asignado: b.ts")) {
            secondFileStarted = true;
            onUsage?.({ inputTokens: 10, outputTokens: 10, totalTokens: 20, requests: 1, estimated: false });
            return "import { a } from './a';\nexport const b = a + 2;\n";
          }
          return "ok";
        },
      },
    });

    const created = await orchestrator.submitProject("Reanudar por presupuesto", [], "software", 100);
    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.architecture.status === "waiting_confirmation",
      "arquitectura lista"
    );

    // Not paused by budget yet -> 409
    assert.throws(
      () => orchestrator.resumeBudgetJob(created.id, 300),
      (err: unknown) => err instanceof HttpError && err.statusCode === 409
    );

    orchestrator.setFloorSignal(created.id, 1, "green");
    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).pausedByBudget === true,
      "pausa automática por presupuesto 120/100"
    );
    assert.equal(secondFileStarted, false);

    // Rejects invalid / <= used budget with 422
    assert.throws(
      () => orchestrator.resumeBudgetJob(created.id, 120),
      (err: unknown) => err instanceof HttpError && err.statusCode === 422
    );
    assert.throws(
      () => orchestrator.resumeBudgetJob(created.id, -5),
      (err: unknown) => err instanceof HttpError && err.statusCode === 422
    );

    // Expanding budget resumes wave 2 immediately
    const resumed = orchestrator.resumeBudgetJob(created.id, 300);
    assert.equal(resumed.pausedByBudget, false);
    assert.equal(resumed.maxTokensBudget, 300);
    assert.equal(resumed.status, "running");
    assert.ok(resumed.activity.some((ev) => ev.message?.includes("Presupuesto ampliado a 300 tokens")));

    await waitFor(() => secondFileStarted, "b.ts reanudado tras ampliar presupuesto");
    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.development.status === "waiting_confirmation",
      "desarrollo finalizado tras reanudar"
    );

    // Test continuing without limit while pausedByFloor keeps floor gate closed
    const job2 = await orchestrator.submitProject("Reanudar sin límite", [], "software", 50);
    await waitFor(
      () => getJobOrThrow(orchestrator, job2.id).workflow.architecture.status === "waiting_confirmation",
      "job2 arquitectura"
    );
    const internalJob2 = (
      orchestrator as unknown as { jobs: Map<string, { pausedByBudget?: boolean; pausedByFloor?: number | null }> }
    ).jobs.get(job2.id)!;
    internalJob2.pausedByBudget = true;
    internalJob2.pausedByFloor = 2;
    const unlimited = orchestrator.resumeBudgetJob(job2.id);
    assert.equal(unlimited.pausedByBudget, false);
    assert.equal(unlimited.maxTokensBudget, undefined);
    assert.equal(unlimited.pausedByFloor, 2);

    orchestrator.cancelJob(created.id);
    orchestrator.cancelJob(job2.id);
  });

  it("cancelJob aborts a Floor 1 blueprint job waiting for an agent slot in acquireAgent(1)", async () => {
    let llmCalls = 0;
    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async () => {
          llmCalls += 1;
          return { files: [{ path: "x.ts", purpose: "x", floor: 3, dependsOn: [] }] } as never;
        },
        generateText: async () => "ok",
      },
    });

    // Occupy both P1 specialist slots via the internal StrictFloorAgentPool
    const pool = (
      orchestrator as unknown as {
        agentPool: { acquire: (floor: number) => Promise<string>; release: (id: string) => void };
      }
    ).agentPool;
    const heldA = await pool.acquire(1);
    const heldB = await pool.acquire(1);

    try {
      const created = await orchestrator.submitProject("Esperando agente en P1", [], "software");
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(llmCalls, 0, "No debe llamar al LLM mientras ambos agentes P1 están ocupados");

      const cancelled = orchestrator.cancelJob(created.id);
      assert.equal(cancelled.status, "cancelled");

      // Even after releasing both P1 agents, the cancelled job must not invoke LLM
      pool.release(heldA);
      pool.release(heldB);
      await new Promise((r) => setTimeout(r, 50));
      assert.equal(llmCalls, 0, "El trabajo cancelado en cola de P1 no debe ejecutarse al liberar agentes");
    } finally {
      pool.release(heldA);
      pool.release(heldB);
    }
  });

  it("respects this.handoffMs in createProjectBlueprint and processPart instead of hardcoded HANDOFF_MS", async () => {
    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async () =>
          ({
            conventions: { naming: "kebab", cssTokensOrRoutes: "default" },
            files: [{ path: "fast.ts", purpose: "Archivo rápido", floor: 3, dependsOn: [] }],
          }) as never,
        generateText: async () => "export const fast = true;\n",
      },
    });

    const start = Date.now();
    const created = await orchestrator.submitProject("Medir handoffMs=0", [], "software");
    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.architecture.status === "waiting_confirmation",
      "arquitectura rápida"
    );
    orchestrator.submitReview(created.id, "architecture", "approve", "");
    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.development.status === "waiting_confirmation",
      "desarrollo rápido"
    );
    const elapsed = Date.now() - start;

    // Two hardcoded HANDOFF_MS delays would take >= 900ms; with handoffMs: 0 it completes much faster
    assert.ok(elapsed < 420, `Se esperaba < 420ms con handoffMs=0, tardó ${elapsed}ms`);
    orchestrator.cancelJob(created.id);
  });

  it("updateFileContent syncs documento.md edits into documento.html and re-runs editorial + static audit including styles.css", async () => {
    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async () =>
          ({
            title: "Informe de Operaciones",
            subtitle: "Revisión trimestral",
            audience: "Dirección",
            tone: "Ejecutivo",
            targetFormat: "html",
            targetWordCount: 400,
            executiveSummaryGoal: "Resumir hallazgos.",
            glossary: [],
            sections: [
              { id: "resumen", title: "Resumen", objective: "Síntesis", estimatedWords: 120, dependsOn: [] },
            ],
          }) as never,
        generateText: async ({ systemInstruction }) => {
          if (systemInstruction.includes("Planta 2")) return `:root { --doc-accent: #1D4ED8; }`;
          if (systemInstruction.includes("Planta 3")) return "Contenido inicial verificado.";
          if (systemInstruction.includes("Planta 4")) return "";
          return "Auditoría inicial correcta.";
        },
      },
    });

    const created = await orchestrator.submitProject("Crea informe operativo", [], "document");
    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.architecture.status === "waiting_confirmation",
      "P1 listo"
    );
    orchestrator.submitReview(created.id, "architecture", "approve", "");
    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.development.status === "waiting_confirmation",
      "P5 ensamblado"
    );

    const beforeFiles = orchestrator.getJobFiles(created.id);
    const mdBefore = beforeFiles.find((f) => f.path === "documento.md")!;
    assert.ok(mdBefore.content, "documento.md debe tener contenido de texto");
    const updatedMd = mdBefore.content.replace(
      "Contenido inicial verificado.",
      "Contenido actualizado manualmente con indicador de prueba."
    );
    await orchestrator.updateFileContent(created.id, "documento.md", updatedMd);

    const afterFiles = orchestrator.getJobFiles(created.id);
    const htmlAfter = afterFiles.find((f) => f.path === "documento.html")!;
    assert.ok(
      htmlAfter.content?.includes("Contenido actualizado manualmente con indicador de prueba."),
      "documento.html debe re-ensamblarse con el nuevo contenido de documento.md"
    );
    assert.equal(htmlAfter.size, Buffer.byteLength(htmlAfter.content ?? "", "utf-8"));
    assert.equal(htmlAfter.changed, true);

    const qualityAfter = getJobOrThrow(orchestrator, created.id).quality;
    assert.ok(qualityAfter, "Debe generar/actualizar el informe de calidad");
    assert.equal(qualityAfter.checkedFiles, 3, "Debe auditar documento.md, documento.html y styles.css");

    // Introduce a forbidden placeholder to confirm editorial audit catches it immediately
    await orchestrator.updateFileContent(
      created.id,
      "documento.md",
      updatedMd.replace("indicador de prueba", "Lorem ipsum")
    );
    const qualityWithError = getJobOrThrow(orchestrator, created.id).quality;
    assert.equal(qualityWithError?.status, "failed");
    assert.ok(
      qualityWithError?.findings.some((f) => /lorem/i.test(f.message)),
      "Debe detectar Lorem ipsum mediante runEditorialAudit tras editar documento.md"
    );

    orchestrator.cancelJob(created.id);
  });

  it("modify mode runs P1 impact plan, preserves untouched files, feeds preserved contracts into dependsOn digest, and emits progress events", async () => {
    const progressEvents: { floor: number; file: string; done: boolean }[] = [];
    let servicePromptSeen = "";
    const modifiedFilesCalled: string[] = [];

    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async () =>
          ({
            conventions: { naming: "camelCase", cssTokensOrRoutes: "/api/items" },
            filesToModify: [
              {
                path: "service.ts",
                purpose: "Validar precio positivo usando ItemContract",
                floor: 3,
                dependsOn: ["types.ts"],
              },
            ],
            filesToPreserve: [
              { path: "types.ts", reason: "El contrato de tipos ya está completo." },
              { path: "README.md", reason: "No requiere cambios de documentación." },
            ],
          }) as never,
        generateText: async ({ systemInstruction, prompt, onProgress }) => {
          if (systemInstruction.includes("ingeniero QA senior")) {
            onProgress?.(18, "Calidad aceptable.", "Calidad aceptable.");
            return "Calidad aceptable.";
          }
          const match = prompt.match(/Archivo:\s*([^\n]+)/);
          if (match) modifiedFilesCalled.push(match[1].trim());
          if (prompt.includes("Archivo: service.ts")) {
            servicePromptSeen = prompt;
            const out = "export function priceItem(p: number) { if (p <= 0) throw new Error('inválido'); return p; }\n";
            onProgress?.(out.length, out, out);
            return out;
          }
          return "ok";
        },
      },
    });

    const unsub = orchestrator.subscribe((ev) => {
      if (ev.type === "progress") {
        progressEvents.push(ev.data as { floor: number; file: string; done: boolean });
      }
    });

    try {
      const created = await orchestrator.submitProject(
        "Valida que el precio sea positivo en el servicio",
        [
          makeTextFile("types.ts", "export interface ItemContract { id: string; price: number; }\n", "text/typescript"),
          makeTextFile("service.ts", "export function priceItem(p: number) { return p; }\n", "text/typescript"),
          makeTextFile("README.md", "# Demo\n", "text/markdown"),
        ],
        "software"
      );

      // Must pause at architecture review gate BEFORE touching code
      await waitFor(
        () => getJobOrThrow(orchestrator, created.id).workflow.architecture.status === "waiting_confirmation",
        "plan de impacto P1 esperando revisión"
      );
      assert.equal(modifiedFilesCalled.length, 0, "No debe editar ningún archivo antes de aprobar el plan de impacto");

      const planJob = getJobOrThrow(orchestrator, created.id);
      assert.deepEqual(
        planJob.workflow.architecture.plan?.map((p) => p.path),
        ["service.ts"]
      );
      assert.match(planJob.workflow.architecture.detail, /1 archivo\(s\) a modificar.*2 conservado\(s\)/);

      // Approve impact plan
      orchestrator.submitReview(created.id, "architecture", "approve", "");

      await waitFor(
        () => getJobOrThrow(orchestrator, created.id).workflow.development.status === "waiting_confirmation",
        "desarrollo completado en modo modify"
      );

      assert.deepEqual(modifiedFilesCalled, ["service.ts"], "Solo debe modificar los archivos aprobados en el plan");
      const afterDev = getJobOrThrow(orchestrator, created.id);
      assert.equal(afterDev.files.find((f) => f.path === "types.ts")?.status, "preserved");
      assert.equal(afterDev.files.find((f) => f.path === "README.md")?.status, "preserved");
      assert.equal(afterDev.files.find((f) => f.path === "service.ts")?.status, "completed");

      // Approve dev to run P6 and capture P6 progress events
      orchestrator.submitReview(created.id, "development", "approve", "");
      await waitFor(
        () => getJobOrThrow(orchestrator, created.id).workflow.quality.status === "waiting_confirmation",
        "calidad P6 completada"
      );
      orchestrator.submitReview(created.id, "quality", "approve", "");
      await waitFor(
        () => getJobOrThrow(orchestrator, created.id).status === "completed",
        "proyecto modify completado"
      );

      // Ensure live progress events fired across P1, P3/development, and P6
      assert.ok(progressEvents.some((p) => p.floor === 1), "Debe emitir progreso en P1");
      assert.ok(progressEvents.some((p) => p.file === "service.ts" && p.done), "Debe emitir progreso en desarrollo");
      assert.ok(progressEvents.some((p) => p.floor === 6 && p.done), "Debe emitir progreso en P6");
      assert.match(servicePromptSeen, /types\.ts \[dependencia directa\]/);
      assert.match(servicePromptSeen, /export interface ItemContract/);
    } finally {
      unsub();
    }
  });

  it("multi-part modify validates seams after joining and runs attemptSelfRepair with full assembled file and seam context", async () => {
    let repairPromptSeen = "";
    let repairCalls = 0;

    // Build a file large enough to split naturally into >= 2 parts (> 4500 chars)
    const fillerLines = Array.from(
      { length: 90 },
      (_, i) => `export const item_${i} = "valor_de_prueba_numero_${i}_para_superar_limite";`
    ).join("\n");
    const bigContent = `${fillerLines}\nexport function computeTotal(a: number, b: number) {\n  return a + b;\n}\n`;

    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async () =>
          ({
            conventions: { naming: "default" },
            filesToModify: [{ path: "big.ts", purpose: "Refactorizar en partes", floor: 3, dependsOn: [] }],
            filesToPreserve: [],
          }) as never,
        generateText: async ({ systemInstruction, prompt }) => {
          if (systemInstruction.includes("especialista en depuración")) {
            repairCalls += 1;
            repairPromptSeen = prompt;
            // Fix the missing closing brace in the full joined file
            return `${fillerLines}\nexport function computeTotal(a: number, b: number) {\n  return a + b;\n}\n`;
          }
          if (systemInstruction.includes("ingeniero QA senior")) {
            return JSON.stringify({
              summary: "Costura validada y reparada correctamente.",
              actionableFindings: [],
              filesToRepair: [],
            });
          }
          // Part 1 keeps valid code; Part 2 drops the closing brace to simulate a seam break
          if (prompt.includes("(parte 2 de")) {
            return `export function computeTotal(a: number, b: number) {\n  return a + b;\n`;
          }
          return fillerLines + "\n";
        },
      },
    });

    const created = await orchestrator.submitProject(
      "Refactoriza las utilidades sin perder llaves",
      [makeTextFile("big.ts", bigContent, "text/typescript")],
      "software"
    );

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.architecture.status === "waiting_confirmation",
      "plan de impacto listo"
    );
    orchestrator.submitReview(created.id, "architecture", "approve", "");

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.development.status === "waiting_confirmation",
      "desarrollo multi-parte completado"
    );

    assert.equal(repairCalls, 1, "Debe ejecutar auto-reparación de costuras al detectar llave desbalanceada");
    assert.match(repairPromptSeen, /múltiples fragmentos|costuras/i, "Debe enviar contexto de costuras");
    assert.ok(repairPromptSeen.includes("item_0"), "Debe enviar el archivo completo unido desde la parte 1");
    assert.ok(repairPromptSeen.includes("computeTotal"), "Debe incluir también la parte 2 en el archivo unido");

    const fileRec = getJobOrThrow(orchestrator, created.id).files.find((f) => f.path === "big.ts");
    assert.equal(fileRec?.autoRepaired, true, "Debe marcar autoRepaired al reducir errores");
    assert.ok(fileRec && fileRec.parts.length >= 2, "El archivo debe haberse dividido en al menos 2 partes");
  });

  it("P6 auto-repairs at most 3 files, rejects regressions without setting autoRepaired, leaves valid files untouched, and returns structured critique", async () => {
    let inQualityPhase = false;
    const p6RepairAttempted: string[] = [];
    const devRepairAttempted: string[] = [];

    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async () =>
          ({
            conventions: { naming: "default", cssTokensOrRoutes: "none" },
            files: [
              { path: "bad1.ts", purpose: "Módulo 1", floor: 3, dependsOn: [] },
              { path: "bad2.ts", purpose: "Módulo 2", floor: 3, dependsOn: [] },
              { path: "bad3.ts", purpose: "Módulo 3", floor: 3, dependsOn: [] },
              { path: "bad4.ts", purpose: "Módulo 4", floor: 3, dependsOn: [] },
              { path: "valid.ts", purpose: "Módulo válido", floor: 3, dependsOn: [] },
            ],
          }) as never,
        generateText: async ({ systemInstruction, prompt }) => {
          if (systemInstruction.includes("especialista en depuración")) {
            const match = prompt.match(/Archivo:\s*([^\n]+)/);
            const file = match?.[1]?.trim() ?? "";
            if (!inQualityPhase) {
              devRepairAttempted.push(file);
              // Keep broken during dev so all 4 broken files reach P6
              return "export function broken() { return 1;\n";
            }
            p6RepairAttempted.push(file);
            if (file === "bad2.ts") {
              // Simulate a bad repair that introduces MORE errors (unclosed brace + paren)
              return "export function broken( { return ((1;\n";
            }
            return "export function fixed() { return 1; }\n";
          }
          if (systemInstruction.includes("ingeniero QA senior")) {
            return JSON.stringify({
              summary: "Se repararon errores críticos de sintaxis en P6.",
              actionableFindings: ["Revisar manualmente bad2.ts y bad4.ts."],
              filesToRepair: ["bad2.ts", "bad4.ts"],
            });
          }
          if (prompt.includes("Tu archivo asignado: valid.ts")) {
            return "export const ok = 42;\n";
          }
          return "export function broken() { return 1;\n";
        },
      },
    });

    const created = await orchestrator.submitProject(
      "Crea 5 módulos TypeScript",
      [],
      "software"
    );

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.architecture.status === "waiting_confirmation",
      "arquitectura lista"
    );
    orchestrator.submitReview(created.id, "architecture", "approve", "");

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.development.status === "waiting_confirmation",
      "desarrollo finalizado"
    );
    assert.ok(devRepairAttempted.length >= 4, "Dev intentó reparar los 4 archivos con error");

    inQualityPhase = true;
    orchestrator.submitReview(created.id, "development", "approve", "");

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.quality.status === "waiting_confirmation",
      "auditoría P6 completada"
    );

    assert.equal(p6RepairAttempted.length, 3, "P6 debe limitar la auto-reparación a máximo 3 archivos");
    assert.ok(!p6RepairAttempted.includes("valid.ts"), "No debe tocar archivos válidos");

    const jobAfterP6 = getJobOrThrow(orchestrator, created.id);
    assert.equal(jobAfterP6.files.find((f) => f.path === "bad1.ts")?.autoRepaired, true);
    assert.equal(jobAfterP6.files.find((f) => f.path === "bad3.ts")?.autoRepaired, true);
    assert.equal(
      jobAfterP6.files.find((f) => f.path === "bad2.ts")?.autoRepaired,
      false,
      "No debe marcar autoRepaired cuando la reparación degrada o no reduce errores"
    );
    assert.equal(jobAfterP6.files.find((f) => f.path === "bad4.ts")?.autoRepaired, false);
    assert.equal(jobAfterP6.files.find((f) => f.path === "valid.ts")?.autoRepaired, false);

    // Ensure bad2.ts kept its original content (not the worse candidate)
    const bad2Content = orchestrator.getJobFiles(created.id).find((f) => f.path === "bad2.ts")?.content;
    assert.equal(bad2Content, "export function broken() { return 1;\n");

    // Ensure structured critique is preserved
    assert.ok(jobAfterP6.quality, "Debe guardar el reporte de calidad");
    assert.equal(jobAfterP6.quality?.status, "failed");
    assert.deepEqual(jobAfterP6.quality?.actionableFindings, ["Revisar manualmente bad2.ts y bad4.ts."]);
    assert.ok(jobAfterP6.quality?.repairFiles?.includes("bad2.ts"));
    assert.ok(jobAfterP6.quality?.repairFiles?.includes("bad4.ts"));
    assert.match(jobAfterP6.quality?.aiCritique ?? "", /Se repararon errores críticos/);
  });

  it("P6 auto-repair stops immediately when maxTokensBudget is exhausted and skips narrative critique", async () => {
    let inQualityPhase = false;
    const p6RepairAttempted: string[] = [];
    let p6CritiqueCalls = 0;

    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async (_sys, _prompt, _schema, _timeout, onUsage) => {
          onUsage?.({ inputTokens: 10, outputTokens: 10, totalTokens: 20, requests: 1, estimated: false });
          return {
            conventions: { naming: "default", cssTokensOrRoutes: "none" },
            files: [
              { path: "b1.ts", purpose: "B1", floor: 3, dependsOn: [] },
              { path: "b2.ts", purpose: "B2", floor: 3, dependsOn: [] },
              { path: "b3.ts", purpose: "B3", floor: 3, dependsOn: [] },
            ],
          } as never;
        },
        generateText: async ({ systemInstruction, prompt, onUsage }) => {
          if (systemInstruction.includes("especialista en depuración")) {
            if (!inQualityPhase) {
              onUsage?.({ inputTokens: 5, outputTokens: 5, totalTokens: 10, requests: 1, estimated: false });
              return "export function broken() { return 1;\n";
            }
            const match = prompt.match(/Archivo:\s*([^\n]+)/);
            p6RepairAttempted.push(match?.[1]?.trim() ?? "");
            // Exceed remaining budget during the VERY FIRST P6 repair
            onUsage?.({ inputTokens: 100, outputTokens: 100, totalTokens: 200, requests: 1, estimated: false });
            return "export function fixed() { return 1; }\n";
          }
          if (systemInstruction.includes("ingeniero QA senior")) {
            p6CritiqueCalls += 1;
            return JSON.stringify({ summary: "ok", actionableFindings: [], filesToRepair: [] });
          }
          onUsage?.({ inputTokens: 5, outputTokens: 5, totalTokens: 10, requests: 1, estimated: false });
          return "export function broken() { return 1;\n";
        },
      },
    });

    const created = await orchestrator.submitProject(
      "Crea 3 archivos",
      [],
      "software",
      200
    );

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.architecture.status === "waiting_confirmation",
      "arquitectura lista"
    );
    orchestrator.submitReview(created.id, "architecture", "approve", "");

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.development.status === "waiting_confirmation",
      "desarrollo finalizado"
    );

    inQualityPhase = true;
    orchestrator.submitReview(created.id, "development", "approve", "");

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.quality.status === "waiting_confirmation",
      "P6 completado respetando presupuesto"
    );

    assert.equal(p6RepairAttempted.length, 1, "Debe detenerse tras alcanzar el presupuesto en el primer archivo");
    assert.equal(p6CritiqueCalls, 0, "Debe omitir la crítica narrativa si se agotó el presupuesto");
    assert.equal(getJobOrThrow(orchestrator, created.id).pausedByBudget, true);
    assert.match(
      getJobOrThrow(orchestrator, created.id).quality?.aiCritique ?? "",
      /presupuesto máximo de tokens/i
    );
  });

  it("refineGoal validates input length, requires configured provider, enforces anti-hallucination prompt, and parses structured output", async () => {
    let systemSeen = "";
    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async () => ({} as never),
        generateText: async ({ systemInstruction }) => {
          systemSeen = systemInstruction;
          return JSON.stringify({
            refinedGoal:
              "Alcance: Panel de seguimiento.\nFuncionalidades clave: KPIs y filtros.\nCriterios de calidad: Responsive y accesible.\nRestricciones / datos por confirmar: [dato pendiente de confirmar].",
            missingInfo: ["Audiencia objetivo", "Fuente de datos"],
          });
        },
      },
    });

    await assert.rejects(
      () => orchestrator.refineGoal("corto", "software"),
      (err: unknown) => err instanceof HttpError && err.statusCode === 422
    );

    const refined = await orchestrator.refineGoal("Necesito un panel de seguimiento interno", "software");
    assert.match(systemSeen, /anti-alucinación/i);
    assert.match(systemSeen, /dato pendiente de confirmar/i);
    assert.match(refined.refinedGoal, /Alcance:/);
    assert.deepEqual(refined.missingInfo, ["Audiencia objetivo", "Fuente de datos"]);

    const unconfigured = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: false,
      handoffMs: 0,
    });
    await assert.rejects(
      () => unconfigured.refineGoal("Necesito un panel de seguimiento interno", "software"),
      (err: unknown) => err instanceof HttpError && err.statusCode === 503
    );
  });

  it("retrySingleFile rejects with 409 when token budget is exhausted and buildArchiveWithMeta reports skipped paths", async () => {
    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async (_sys, _prompt, _schema, _timeout, onUsage) => {
          onUsage?.({ inputTokens: 60, outputTokens: 60, totalTokens: 120, requests: 1, estimated: false });
          return {
            conventions: { naming: "default" },
            filesToModify: [{ path: "app.ts", purpose: "Principal", floor: 3, dependsOn: [] }],
            filesToPreserve: [],
          } as never;
        },
        generateText: async () => "Plan breve.",
      },
    });

    const created = await orchestrator.submitProject(
      "App con límite",
      [makeTextFile("app.ts", "export const x = 1;\n", "text/typescript")],
      "software",
      100
    );
    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).pausedByBudget === true,
      "job pausado por presupuesto"
    );

    await assert.rejects(
      () => orchestrator.retrySingleFile(created.id, "app.ts"),
      (err: unknown) => err instanceof HttpError && err.statusCode === 409
    );
    assert.equal(getJobOrThrow(orchestrator, created.id).pausedByBudget, true);

    // Add an unsafe path and verify buildArchiveWithMeta returns { buffer, skipped }
    const internalJob = (
      orchestrator as unknown as {
        jobs: Map<string, { sourceFiles: { path: string; mediaType: string; isText: boolean; editable: boolean; content: string; originalContent: string; parts: unknown[] }[] }>;
      }
    ).jobs.get(created.id)!;
    internalJob.sourceFiles.push({
      path: "../evil.txt",
      mediaType: "text/plain",
      isText: true,
      editable: true,
      content: "nope",
      originalContent: "nope",
      parts: [],
    });
    const meta = await orchestrator.buildArchiveWithMeta(created.id);
    assert.ok(Buffer.isBuffer(meta.buffer) && meta.buffer.length > 0);
    assert.deepEqual(meta.skipped, ["../evil.txt"]);
  });

  it("populates QualityReport.verification during P6 for software projects", async () => {
    const orchestrator = new VerticeOrchestrator({
      disableDisk: true,
      providerReadyOverride: true,
      handoffMs: 0,
      llm: {
        generateJson: async () =>
          ({
            conventions: { naming: "default" },
            filesToModify: [{ path: "src/app.ts", purpose: "Entrada", floor: 3, dependsOn: [] }],
            filesToPreserve: ["config.json", "index.html"],
          }) as never,
        generateText: async ({ systemInstruction }) => {
          if (systemInstruction.includes("QA senior")) {
            return JSON.stringify({
              summary: "Verificación correcta.",
              actionableFindings: [],
              filesToRepair: [],
            });
          }
          if (systemInstruction.includes("arquitecto") || systemInstruction.includes("plan")) {
            return "Plan breve.";
          }
          return 'export const greeting = "hola";\n';
        },
      },
    });

    const created = await orchestrator.submitProject(
      "Pequeña app TS con JSON y HTML",
      [
        makeTextFile("src/app.ts", 'export const greeting = "hola";\n', "text/typescript"),
        makeTextFile("config.json", '{"name":"demo"}\n', "application/json"),
        makeTextFile(
          "index.html",
          '<!doctype html><html><body><script src="./missing.js"></script></body></html>',
          "text/html"
        ),
      ],
      "software"
    );

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.architecture.status === "waiting_confirmation",
      "espera revisión P1"
    );
    orchestrator.submitReview(created.id, "architecture", "approve", "");

    await waitFor(
      () => getJobOrThrow(orchestrator, created.id).workflow.development.status === "waiting_confirmation",
      "espera revisión desarrollo"
    );
    orchestrator.submitReview(created.id, "development", "approve", "");

    await waitFor(
      () => Boolean(getJobOrThrow(orchestrator, created.id).quality?.verification),
      "informe P6 con verificación técnica"
    );
    const finished = getJobOrThrow(orchestrator, created.id);
    const v = finished.quality!.verification!;
    assert.equal(v.syntaxPassed, 1);
    assert.equal(v.syntaxFailed, 0);
    assert.equal(v.jsonChecked, 1);
    assert.equal(v.jsonFailed, 0);
    assert.equal(v.htmlLinksBroken, 1);
    assert.ok(
      finished.quality!.findings.some((f) => f.rule === "broken_html_link" && f.file === "index.html")
    );
    orchestrator.cancelJob(created.id);
  });
});



