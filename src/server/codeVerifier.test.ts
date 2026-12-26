import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mergeAuditFindings, verifyProjectCode } from "./codeVerifier";
import type { AuditFinding } from "../types";

describe("verifyProjectCode", () => {
  it("passes valid TypeScript and TSX modules and catches syntax errors with exact line numbers", async () => {
    const result = await verifyProjectCode([
      {
        path: "src/ok.ts",
        content: "export const add = (a: number, b: number): number => a + b;\n",
      },
      {
        path: "src/Widget.tsx",
        content: "export function Widget() {\n  return <div className=\"box\">Hola</div>;\n}\n",
      },
      {
        path: "src/broken.ts",
        content: "export const a = 1;\nexport const b = (\nconst c = 3;\n",
      },
      {
        path: "src/BrokenView.tsx",
        content: "export function BrokenView() {\n  return (\n    <section><span>sin cerrar</section>\n  );\n}\n",
      },
    ]);

    assert.equal(result.summary.filesChecked, 4);
    assert.equal(result.summary.syntaxPassed, 2);
    assert.equal(result.summary.syntaxFailed, 2);

    const tsErr = result.findings.find(
      (f) => f.file === "src/broken.ts" && f.rule === "syntax_error"
    );
    assert.ok(tsErr, "expected syntax_error for src/broken.ts");
    assert.equal(tsErr.severity, "error");
    assert.equal(tsErr.line, 3);

    const tsxErr = result.findings.find(
      (f) => f.file === "src/BrokenView.tsx" && f.rule === "syntax_error"
    );
    assert.ok(tsxErr, "expected syntax_error for src/BrokenView.tsx");
    assert.equal(tsxErr.severity, "error");
    assert.equal(tsxErr.line, 3);
  });

  it("validates valid and invalid JSON files", async () => {
    const result = await verifyProjectCode([
      { path: "config/valid.json", content: '{\n  "ok": true\n}\n' },
      { path: "config/invalid.json", content: '{\n  "ok": true,\n}\n' },
    ]);

    assert.equal(result.summary.jsonChecked, 2);
    assert.equal(result.summary.jsonFailed, 1);

    const jsonErr = result.findings.find((f) => f.file === "config/invalid.json");
    assert.ok(jsonErr, "expected invalid_json finding");
    assert.equal(jsonErr.rule, "invalid_json");
    assert.equal(jsonErr.severity, "error");
  });

  it("resolves relative imports including .js -> .ts ESM mapping, detects missing files and named exports, and skips star reexports", async () => {
    const result = await verifyProjectCode([
      {
        path: "src/math.ts",
        content: "export function sum(a: number, b: number) { return a + b; }\nexport const PI = 3.14;\n",
      },
      {
        path: "src/barrel.ts",
        content: 'export * from "./math";\n',
      },
      {
        path: "src/entry.ts",
        content: [
          'import { sum } from "./math.js";',
          'import { doesNotExist } from "./math";',
          'import { anything } from "./barrel";',
          'import type { MissingType } from "./math";',
          'import { helper } from "./missing";',
          'console.log(sum(1, 2), doesNotExist, anything, helper);',
        ].join("\n"),
      },
    ]);

    assert.equal(result.summary.importsChecked, 6);
    assert.equal(result.summary.brokenImports, 2);

    const missingExport = result.findings.find((f) => f.rule === "missing_named_export");
    assert.ok(missingExport, "expected missing_named_export finding");
    assert.equal(missingExport.file, "src/entry.ts");
    assert.equal(missingExport.line, 2);
    assert.match(missingExport.message, /doesNotExist/);

    const brokenImport = result.findings.find((f) => f.rule === "broken_import");
    assert.ok(brokenImport, "expected broken_import finding");
    assert.equal(brokenImport.file, "src/entry.ts");
    assert.equal(brokenImport.line, 5);
    assert.match(brokenImport.message, /\.\/missing/);
  });

  it("detects broken local HTML script and stylesheet references while allowing valid and external ones", async () => {
    const result = await verifyProjectCode([
      { path: "styles.css", content: "body { margin: 0; }\n" },
      { path: "app.js", content: "console.log('ok');\n" },
      {
        path: "index.html",
        content: [
          "<!doctype html>",
          "<html><head>",
          '  <link rel="stylesheet" href="./styles.css" />',
          '  <link rel="stylesheet" href="./missing.css" />',
          '  <link rel="stylesheet" href="https://example.com/ext.css" />',
          "</head><body>",
          '  <script src="./app.js"></script>',
          '  <script src="./missing.js"></script>',
          "</body></html>",
        ].join("\n"),
      },
    ]);

    assert.equal(result.summary.htmlLinksBroken, 2);
    const broken = result.findings.filter((f) => f.rule === "broken_html_link");
    assert.equal(broken.length, 2);
    assert.equal(broken[0].line, 4);
    assert.equal(broken[1].line, 8);
  });

  it("deduplicates overlapping static audit findings with mergeAuditFindings", () => {
    const staticFindings: AuditFinding[] = [
      { file: "data.json", severity: "error", rule: "json_syntax", message: "static json" },
      { file: "src/a.ts", severity: "error", rule: "broken_import", line: 2, message: "static import" },
      { file: "index.html", severity: "warning", rule: "broken_reference", line: 4, message: "static html" },
      { file: "src/a.ts", severity: "warning", rule: "pending_fact", line: 9, message: "keep me" },
    ];
    const verificationFindings: AuditFinding[] = [
      { file: "data.json", severity: "error", rule: "invalid_json", line: 3, message: "real json" },
      { file: "src/a.ts", severity: "error", rule: "broken_import", line: 2, message: "real import" },
      { file: "index.html", severity: "error", rule: "broken_html_link", line: 4, message: "real html" },
    ];

    const merged = mergeAuditFindings(staticFindings, verificationFindings);
    assert.equal(merged.length, 4);
    assert.ok(merged.some((f) => f.rule === "invalid_json"));
    assert.ok(!merged.some((f) => f.rule === "json_syntax"));
    assert.ok(merged.some((f) => f.rule === "pending_fact"));
  });
});
