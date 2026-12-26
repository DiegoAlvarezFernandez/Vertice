import assert from "node:assert/strict";
import { test } from "node:test";
import type { JobSummary } from "../types";
import {
  buildExecutiveDossierMarkdown,
  computeProjectReadiness,
} from "./readinessScore";

function makeBaseJob(overrides: Partial<JobSummary> = {}): JobSummary {
  return {
    id: "job-test-01",
    goal: "Lanzar MVP de tablero SaaS en React",
    projectType: "software",
    status: "completed",
    mode: "scratch",
    files: [
      {
        path: "index.html",
        mediaType: "text/html",
        size: 1200,
        originalSize: 0,
        isText: true,
        editable: true,
        status: "completed",
        changed: true,
        parts: [],
      },
      {
        path: "README.md",
        mediaType: "text/markdown",
        size: 640,
        originalSize: 0,
        isText: true,
        editable: true,
        status: "completed",
        changed: true,
        parts: [],
      },
    ],
    workflow: {
      architecture: { status: "completed", label: "Plan", detail: "OK", plan: [{ path: "index.html", purpose: "UI" }] },
      development: { status: "completed", label: "Dev", detail: "OK" },
      quality: { status: "completed", label: "QA", detail: "OK" },
    },
    floorSignals: {},
    quality: {
      status: "passed",
      summary: "Sin errores ni vulnerabilidades detectadas.",
      findings: [],
      aiCritique: "Código modular y claro.",
      checkedFiles: 2,
    },
    errors: [],
    activity: [],
    createdAt: 1735000000000,
    updatedAt: 1735000600000,
    pendingStage: null,
    ...overrides,
  };
}

test("computeProjectReadiness awards 100/100 to a clean completed project", () => {
  const report = computeProjectReadiness(makeBaseJob());
  assert.equal(report.score, 100);
  assert.equal(report.grade, "Listo para entrega");
  assert.equal(report.tone, "green");
  assert.equal(report.items.every((item) => item.passed), true);
});

test("computeProjectReadiness downgrades score and grade when red floor signal or file error occurs", () => {
  const job = makeBaseJob({
    status: "completed_with_errors",
    floorSignals: {
      4: { state: "red", note: "Timeout en ruta /api/tasks", updatedAt: 1735000500000 },
    },
    files: [
      {
        path: "src/api.ts",
        mediaType: "text/typescript",
        size: 400,
        originalSize: 0,
        isText: true,
        editable: true,
        status: "error",
        changed: false,
        parts: [],
      },
    ],
  });
  const report = computeProjectReadiness(job);
  assert.equal(report.grade, "Requiere atención");
  assert.equal(report.tone, "red");
  assert.ok(report.score < 60);
});

test("buildExecutiveDossierMarkdown includes readiness score, floor notes, and file inventory", () => {
  const job = makeBaseJob({
    floorSignals: {
      2: { state: "yellow", note: "Revisar contraste de botones", updatedAt: 1735000400000 },
    },
    tokenUsage: {
      inputTokens: 1200,
      outputTokens: 2400,
      totalTokens: 3600,
      requests: 3,
      estimated: false,
    },
  });
  const md = buildExecutiveDossierMarkdown(job);
  assert.match(md, /Dossier Ejecutivo — Vértice/);
  assert.match(md, /Revisar contraste de botones/);
  assert.match(md, /index\.html/);
  assert.match(md, /README\.md/);
  assert.match(md, /3\.?600/);
});

test("buildExecutiveDossierMarkdown enforces per-job token isolation and labels execution report clearly", () => {
  const job = makeBaseJob({ tokenUsage: undefined });
  const md = buildExecutiveDossierMarkdown(job);
  assert.match(md, /Informe técnico de ejecución/);
  assert.match(md, /Consumo de tokens:\*\* No registrado/);
});

