import test from "node:test";
import assert from "node:assert/strict";
import {
  buildQualityAuditDigest,
  computeLineDiff,
  extractJsonArray,
  findPathConflicts,
  findSeamAuditErrors,
  getPartSeamLines,
  getRepairableErrors,
  resolveElevatorFloor,
  runStaticAudit,
  sanitizeArchiveEntries,
  shouldIgnorePath,
  splitTextSmart,
  unwrapCodeFence,
  validateUploadBatch,
  validateUploadPath,
} from "./projectRules";

test("validateUploadPath rejects traversal, credentials, and reserved names", () => {
  assert.equal(validateUploadPath("src/app/index.ts").ok, true);
  assert.equal(validateUploadPath("../secret.txt").ok, false);
  assert.equal(validateUploadPath("/etc/passwd").ok, false);
  assert.equal(validateUploadPath(".env").ok, false);
  assert.equal(validateUploadPath("keys/.env.production").ok, false);
  assert.equal(validateUploadPath("certs/server.pem").ok, false);
  assert.equal(validateUploadPath("CON.txt").ok, false);
  assert.equal(validateUploadPath("dir/file?.ts").ok, false);
});

test("findPathConflicts catches duplicates and file/folder collisions", () => {
  assert.equal(findPathConflicts(["src/a.ts", "src/b.ts"]), null);
  assert.notEqual(findPathConflicts(["src/a.ts", "SRC/A.ts"]), null);
  assert.notEqual(findPathConflicts(["src/app", "src/app/index.ts"]), null);
});

test("shouldIgnorePath skips dependency and build directories", () => {
  assert.equal(shouldIgnorePath("node_modules/react/index.js"), true);
  assert.equal(shouldIgnorePath("project/.venv/lib/site.py"), true);
  assert.equal(shouldIgnorePath("src/components/App.tsx"), false);
});

test("validateUploadBatch validates empty goal and size limits", () => {
  assert.equal(validateUploadBatch("   ", []).ok, false);
  assert.equal(validateUploadBatch("Crear API REST", [{ path: "app.ts", size: 100 }]).ok, true);
  assert.equal(
    validateUploadBatch("Crear API REST", [{ path: "big.bin", size: 21 * 1024 * 1024 }]).ok,
    false
  );
});

test("splitTextSmart splits large code at clean declaration boundaries", () => {
  const block = (name: string) =>
    `export function ${name}() {\n${"  const x = 1;\n".repeat(12)}}\n\n`;
  const code = block("alpha") + block("beta") + block("gamma") + block("delta");
  const chunks = splitTextSmart(code, 300);

  assert.ok(chunks.length >= 2);
  assert.equal(chunks.map((c) => c.content).join(""), code);
  assert.equal(chunks[0].lineStart, 1);
  assert.equal(chunks[chunks.length - 1].lineEnd, code.match(/[^\n]*\n|[^\n]+$/g)!.length);
});

test("unwrapCodeFence strips surrounding markdown fences cleanly", () => {
  assert.equal(unwrapCodeFence("```ts\nconst a = 1;\n```"), "const a = 1;");
  assert.equal(unwrapCodeFence("const plain = 2;"), "const plain = 2;");
});

test("extractJsonArray recovers JSON arrays wrapped in prose or fences", () => {
  assert.deepEqual(extractJsonArray('[{"path":"index.ts","purpose":"entry"}]'), [
    { path: "index.ts", purpose: "entry" },
  ]);
  assert.deepEqual(
    extractJsonArray('Aquí tienes el plan:\n```json\n[{"path":"a.js","purpose":"ok"}]\n```\nListo.'),
    [{ path: "a.js", purpose: "ok" }]
  );
  assert.equal(extractJsonArray("no hay json aqui"), null);
});

test("runStaticAudit catches invalid JSON, unbalanced braces, and leaked secrets", () => {
  const findings = runStaticAudit([
    { path: "config.json", content: "{ broken json", isText: true },
    { path: "src/main.ts", content: "function broken() {\n  const x = 1;", isText: true },
    { path: "src/keys.ts", content: "const k = 'AIzaSyFakeKeyValue1234567890abcdef';", isText: true },
    { path: "empty.ts", content: "   ", isText: true },
  ]);
  const rules = new Set(findings.map((f) => f.rule));
  assert.ok(rules.has("json_syntax"));
  assert.ok(rules.has("balance"));
  assert.ok(rules.has("secret_leak"));
  assert.ok(rules.has("empty_file"));
  assert.equal(getRepairableErrors(findings).length, 4);
});

test("runStaticAudit passes clean code with strings and comments containing braces", () => {
  const findings = runStaticAudit([
    {
      path: "src/clean.ts",
      content: `// comment with { brace\nexport const greet = (name: string) => {\n  return \`Hola \${name} }\`;\n};\n`,
      isText: true,
    },
    {
      path: "package.json",
      content: `{"name":"demo","version":"1.0.0"}`,
      isText: true,
    },
  ]);
  assert.equal(getRepairableErrors(findings).length, 0);
});

test("resolveElevatorFloor prioritizes highest active agent floor and falls back by stage", () => {
  assert.equal(resolveElevatorFloor([2, 5], "architecture"), 5);
  assert.equal(resolveElevatorFloor([], "quality"), 6);
  assert.equal(resolveElevatorFloor([], "development"), 3);
  assert.equal(resolveElevatorFloor([], null), 1);
});

test("computeLineDiff reports added, removed, and context lines", () => {
  const diff = computeLineDiff("a\nb\nc", "a\nB\nc\nd");
  assert.ok(diff.some((l) => l.type === "context" && l.text === "a"));
  assert.ok(diff.some((l) => l.type === "removed" && l.text === "b"));
  assert.ok(diff.some((l) => l.type === "added" && l.text === "B"));
  assert.ok(diff.some((l) => l.type === "added" && l.text === "d"));
});

test("runStaticAudit avoids false positives on regex literals and nested template literals", () => {
  const code = [
    "export function parse(input: string) {",
    "  const r1 = /}/;",
    "  const r2 = /[{}]/g;",
    "  const r3 = /a\\/b}/;",
    "  const a = 1;",
    "  const msg = `${{ a: 1 }} ${`inner ${a} }`}`;",
    "  const ratio = 10 / 2;",
    "  return { r1, r2, r3, msg, ratio };",
    "}",
  ].join("\n");

  const findings = runStaticAudit([{ path: "src/parser.ts", content: code, isText: true }]);
  assert.equal(getRepairableErrors(findings).length, 0);
});

test("runStaticAudit catches unclosed HTML tags, missing local refs, broken imports, and broken anchors", () => {
  const findings = runStaticAudit([
    {
      path: "index.html",
      isText: true,
      content: `<!doctype html><html><head><link rel="stylesheet" href="falta.css"></head><body><div><p>Hola<img src="x.png"><br><a href="#inexistente">Ir</a><script src="no-existe.js"></script></body></html>`,
    },
    {
      path: "src/app.ts",
      isText: true,
      content: `import { x } from "./no-existe";\nexport const y = x;\n`,
    },
    {
      path: "docs/guia.md",
      isText: true,
      content: `# Inicio\n\nVer [falta](#seccion-fantasma).\n`,
    },
  ]);

  assert.ok(findings.some((f) => f.rule === "html_tag_balance" && f.severity === "error"));
  assert.ok(findings.some((f) => f.rule === "broken_reference" && f.message.includes("no-existe.js")));
  assert.ok(findings.some((f) => f.rule === "broken_reference" && f.message.includes("falta.css")));
  assert.ok(findings.some((f) => f.rule === "broken_import" && f.message.includes("./no-existe")));
  assert.ok(findings.filter((f) => f.rule === "broken_anchor").length >= 2);
});

test("runStaticAudit flags Lorem ipsum/XXX as error and [dato pendiente] as info", () => {
  const findings = runStaticAudit([
    {
      path: "informe.md",
      isText: true,
      content: `# Informe\n\nCifra oficial: [dato pendiente de confirmar].\n\nLorem ipsum dolor sit amet.\n\nCódigo: XXX.\n`,
    },
  ]);

  const errors = findings.filter((f) => f.severity === "error");
  const infos = findings.filter((f) => f.severity === "info" && f.rule === "pending_fact");
  assert.equal(errors.length, 2);
  assert.equal(infos.length, 1);
});

test("sanitizeArchiveEntries filters unsafe paths and case-insensitive duplicates", () => {
  const result = sanitizeArchiveEntries([
    { path: "src/index.ts" },
    { path: "SRC/INDEX.TS" },
    { path: "../evil.txt" },
    { path: ".env" },
    { path: "docs/README.md" },
  ]);

  assert.deepEqual(
    result.valid.map((v) => v.path),
    ["src/index.ts", "docs/README.md"]
  );
  assert.deepEqual(result.skipped, ["SRC/INDEX.TS", "../evil.txt", ".env"]);
});

test("getPartSeamLines and findSeamAuditErrors detect structural seam issues", () => {
  const seams = getPartSeamLines(["const a = 1;\nfunction open() {\n", "  return a;\n", "}\n"]);
  assert.deepEqual(seams, [3, 4]);
  assert.deepEqual(getPartSeamLines(["solo-una-parte"]), []);

  const findings = [
    {
      file: "mod.ts",
      severity: "error" as const,
      rule: "balance",
      message: "Llave sin cerrar '{'.",
      line: 2,
    },
    {
      file: "mod.ts",
      severity: "error" as const,
      rule: "editorial_placeholder",
      message: "Lorem ipsum.",
      line: 3,
    },
    {
      file: "page.html",
      severity: "error" as const,
      rule: "html_tag_balance",
      message: "Etiqueta sin cerrar <div>.",
    },
  ];

  const seamHits = findSeamAuditErrors(findings, seams);
  assert.equal(seamHits.length, 2);
  assert.ok(seamHits.some((h) => h.rule === "balance"));
  assert.ok(seamHits.some((h) => h.rule === "html_tag_balance"));
});

test("buildQualityAuditDigest prioritizes errors, warnings, index.html, entry points, and routes within 14000 chars", () => {
  const padding = "x".repeat(2200);
  const files = [
    ...Array.from({ length: 12 }, (_, idx) => ({
      path: `misc/helper${idx}.ts`,
      isText: true,
      content: `export const h${idx} = "${padding}";\n`,
    })),
    {
      path: "src/routes/orders.ts",
      isText: true,
      content: `app.get("/api/orders", () => ({ ok: true }));\n`,
    },
    {
      path: "src/main.ts",
      isText: true,
      content: `export function bootstrap() { return true; }\n`,
    },
    {
      path: "index.html",
      isText: true,
      content: `<!doctype html><html><body>ok</body></html>\n`,
    },
    {
      path: "src/warned.ts",
      isText: true,
      content: `// TODO revisar\nexport const w = 1;\n`,
    },
    {
      path: "src/broken.ts",
      isText: true,
      content: `export function broken() { return 1;\n`,
    },
  ];

  const findings = [
    { file: "src/broken.ts", severity: "error" as const, rule: "balance", message: "Llave sin cerrar." },
    { file: "src/warned.ts", severity: "info" as const, rule: "pending_marker", message: "TODO." },
  ];

  const digest = buildQualityAuditDigest(files, findings, 14000);
  assert.ok(digest.length <= 14000, `Digest (${digest.length}) no debe superar 14000 caracteres`);

  const idxBroken = digest.indexOf("### src/broken.ts");
  const idxWarned = digest.indexOf("### src/warned.ts");
  const idxHtml = digest.indexOf("### index.html");
  const idxMain = digest.indexOf("### src/main.ts");
  const idxRoute = digest.indexOf("### src/routes/orders.ts");

  assert.ok(idxBroken >= 0, "Debe incluir el archivo con error");
  assert.ok(idxWarned > idxBroken, "Errores deben preceder a avisos");
  assert.ok(idxHtml > idxWarned, "Avisos deben preceder a index.html");
  assert.ok(idxMain > idxHtml, "index.html debe preceder al punto de entrada");
  assert.ok(idxRoute > idxMain, "Punto de entrada debe preceder a rutas/API");
});
