import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildWaveContextDigest,
  detectDependencyCycles,
  detectTargetFormatFromGoal,
  extractFileOutlineSummary,
  normalizeProjectBlueprint,
  orderIntoTopologicalWaves,
} from "./blueprint";

test("detectTargetFormatFromGoal identifies requested output format accurately", () => {
  assert.equal(detectTargetFormatFromGoal("Prepara un informe en Word (DOCX)"), "docx");
  assert.equal(detectTargetFormatFromGoal("Redacta una guía en markdown"), "md");
  assert.equal(detectTargetFormatFromGoal("Crea un dossier web en HTML"), "html");
  assert.equal(detectTargetFormatFromGoal("Elabora una propuesta ejecutiva"), "pdf");
});

test("orderIntoTopologicalWaves groups independent nodes together and orders dependencies", () => {
  const result = orderIntoTopologicalWaves([
    { id: "styles.css", dependsOn: [] },
    { id: "types.ts", dependsOn: [] },
    { id: "api.ts", dependsOn: ["types.ts"] },
    { id: "App.tsx", dependsOn: ["styles.css", "api.ts"] },
  ]);

  assert.equal(result.brokenEdges.length, 0);
  assert.equal(result.waves.length, 3);
  assert.deepEqual(
    result.waves[0].map((n) => n.id).sort(),
    ["styles.css", "types.ts"]
  );
  assert.deepEqual(result.waves[1].map((n) => n.id), ["api.ts"]);
  assert.deepEqual(result.waves[2].map((n) => n.id), ["App.tsx"]);
});

test("detectDependencyCycles and orderIntoTopologicalWaves handle cycles in throw and break modes", () => {
  const cyclic = [
    { id: "a", dependsOn: ["b"] },
    { id: "b", dependsOn: ["c"] },
    { id: "c", dependsOn: ["a"] },
  ];
  const cycles = detectDependencyCycles(cyclic);
  assert.ok(cycles.length >= 1);

  assert.throws(
    () => orderIntoTopologicalWaves(cyclic, { onCycle: "throw" }),
    /Dependencias circulares/
  );

  const broken = orderIntoTopologicalWaves(cyclic, { onCycle: "break" });
  assert.ok(broken.brokenEdges.length >= 1);
  assert.equal(broken.waves.flat().length, 3);
});

test("normalizeProjectBlueprint sanitizes unsafe paths and keeps valid dependencies", () => {
  const bp = normalizeProjectBlueprint(
    {
      conventions: { naming: "kebab-case" },
      files: [
        { path: "src/types.ts", purpose: "Tipos", floor: 3, dependsOn: [] },
        { path: "../evil.ts", purpose: "No permitido", floor: 3, dependsOn: [] },
        {
          path: "src/app.tsx",
          purpose: "UI principal",
          floor: 2,
          dependsOn: ["src/types.ts", "missing.ts", "src/app.tsx"],
        },
      ],
    },
    "software",
    "App de tareas"
  );

  assert.equal(bp.files.length, 2);
  assert.equal(bp.conventions.naming, "kebab-case");
  const appSpec = bp.files.find((f) => f.path === "src/app.tsx");
  assert.deepEqual(appSpec?.dependsOn, ["src/types.ts"]);
});

test("extractFileOutlineSummary and buildWaveContextDigest capture contracts compactly", () => {
  const tsCode = [
    "export interface TaskItem { id: string; }",
    "export function createTask(title: string) { return { id: '1', title }; }",
    "const helper = () => 1;",
  ].join("\n");
  const outline = extractFileOutlineSummary(tsCode, "src/tasks.ts");
  assert.match(outline, /export interface TaskItem/);
  assert.match(outline, /export function createTask/);

  const bp = normalizeProjectBlueprint(
    {
      title: "Plan Trimestral",
      glossary: [{ term: "OKR", definition: "Objetivos y resultados clave" }],
      sections: [],
    },
    "document",
    "Plan trimestral"
  );
  const digest = buildWaveContextDigest(
    [{ path: "src/tasks.ts", purpose: "Lógica", content: tsCode }],
    bp
  );
  assert.match(digest, /OKR/);
  assert.match(digest, /src\/tasks\.ts/);
});

test("extractFileOutlineSummary captures exported signatures, interfaces, HTTP routes, fetch calls, and SQL tables", () => {
  const serverCode = [
    "export interface UserPayload { id: string; email: string; role: string; }",
    "export type UserRole = 'admin' | 'member';",
    "export async function createUser(payload: UserPayload): Promise<UserPayload> {",
    "  return payload;",
    "}",
    "app.get('/api/users', (_req, res) => res.json([]));",
    "app.post('/api/users', (_req, res) => res.status(201).json({}));",
    "await fetch('/api/audit');",
  ].join("\n");

  const serverOutline = extractFileOutlineSummary(serverCode, "src/server/users.ts");
  assert.match(serverOutline, /export interface UserPayload \{ id: string; email: string; role: string; \}/);
  assert.match(serverOutline, /export type UserRole = 'admin' \| 'member'/);
  assert.match(serverOutline, /export async function createUser\(payload: UserPayload\): Promise<UserPayload>/);
  assert.match(serverOutline, /GET \/api\/users/);
  assert.match(serverOutline, /POST \/api\/users/);
  assert.match(serverOutline, /\/api\/audit/);

  const sql = `CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    owner_id TEXT,
    PRIMARY KEY (id)
  );`;
  const sqlOutline = extractFileOutlineSummary(sql, "schema.sql");
  assert.match(sqlOutline, /SQL TABLE projects: id TEXT, title TEXT, owner_id TEXT/);
});

test("buildWaveContextDigest prioritizes direct dependsOn files first and uses 8000-char budget", () => {
  const manyUnrelated = Array.from({ length: 12 }, (_, idx) => ({
    path: `src/unrelated-${idx}.ts`,
    purpose: `Módulo auxiliar ${idx}`,
    content: Array.from(
      { length: 16 },
      (_, fn) => `export function helper_${idx}_${fn}(value: number): number { return value + ${fn}; }`
    ).join("\n"),
  }));

  const directDep = {
    path: "src/contracts/auth.ts",
    purpose: "Contrato de autenticación",
    content: [
      "export interface SessionToken { token: string; expiresAt: number; }",
      "export function verifySession(token: string): SessionToken | null { return null; }",
    ].join("\n"),
  };

  const digest = buildWaveContextDigest(
    [...manyUnrelated, directDep],
    undefined,
    { priorityPaths: ["src/contracts/auth.ts"] }
  );

  const depIndex = digest.indexOf("### src/contracts/auth.ts [dependencia directa]");
  const firstUnrelatedIndex = digest.indexOf("### src/unrelated-0.ts");
  assert.ok(depIndex !== -1, "Debe incluir el archivo de dependsOn marcado como dependencia directa");
  assert.ok(firstUnrelatedIndex !== -1);
  assert.ok(depIndex < firstUnrelatedIndex, "Las dependencias directas deben aparecer antes que el resto");
  assert.match(digest, /export interface SessionToken/);
  assert.match(digest, /export function verifySession/);
  assert.ok(digest.length > 3200, `Se esperaba presupuesto > 3200 chars, obtenido ${digest.length}`);
  assert.ok(digest.length <= 8000, `No debe exceder 8000 chars, obtenido ${digest.length}`);
});
