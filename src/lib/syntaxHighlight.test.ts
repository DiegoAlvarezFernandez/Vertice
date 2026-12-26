import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  detectHighlightLanguage,
  tokenizeCode,
  type SyntaxToken,
} from "./syntaxHighlight";

function flatten(lines: SyntaxToken[][]): string {
  return lines.map((line) => line.map((t) => t.value).join("")).join("\n");
}

function hasToken(lines: SyntaxToken[][], type: SyntaxToken["type"], value: string): boolean {
  return lines.some((line) => line.some((t) => t.type === type && t.value === value));
}

describe("detectHighlightLanguage", () => {
  test("maps all supported extensions accurately", () => {
    assert.equal(detectHighlightLanguage("index.html"), "html");
    assert.equal(detectHighlightLanguage("icon.svg"), "html");
    assert.equal(detectHighlightLanguage("styles/main.css"), "css");
    assert.equal(detectHighlightLanguage("src/app.tsx"), "js");
    assert.equal(detectHighlightLanguage("server.mjs"), "js");
    assert.equal(detectHighlightLanguage("package.json"), "json");
    assert.equal(detectHighlightLanguage("README.md"), "md");
    assert.equal(detectHighlightLanguage("scripts/build.py"), "py");
    assert.equal(detectHighlightLanguage("db/schema.sql"), "sql");
    assert.equal(detectHighlightLanguage("notes.txt"), "plain");
    assert.equal(detectHighlightLanguage("Makefile"), "plain");
  });
});

describe("tokenizeCode", () => {
  test("preserves exact source text losslessly across all 7 languages", () => {
    const samples: Array<{ lang: Parameters<typeof tokenizeCode>[1]; src: string }> = [
      {
        lang: "html",
        src: `<!-- cabecera -->\n<div class="card" data-id="1">Hola</div>`,
      },
      {
        lang: "css",
        src: `/* estilo base */\n.card {\n  color: #1D4ED8;\n  padding: 16px;\n}`,
      },
      {
        lang: "js",
        src: `const msg = "hola \\"mundo\\"";\n/* multi\nline */\nexport function sum(a: number) { return a + 42; }`,
      },
      {
        lang: "json",
        src: `{\n  "name": "vertice",\n  "count": 6,\n  "ready": true\n}`,
      },
      {
        lang: "md",
        src: `# Título\nTexto con **énfasis**, \`código\` y [enlace](https://example.com).\n\`\`\`js\nconst x = 1;\n\`\`\``,
      },
      {
        lang: "py",
        src: `# script\ndef run(name):\n    """Docstring\n    larga"""\n    return f"hi" + str(12)`,
      },
      {
        lang: "sql",
        src: `-- consulta\nSELECT "id", name FROM users WHERE active = TRUE AND age >= 18;`,
      },
    ];

    for (const sample of samples) {
      const result = tokenizeCode(sample.src, sample.lang);
      assert.equal(flatten(result), sample.src, `Lossless check failed for ${sample.lang}`);
    }
  });

  test("identifies key token categories in JS/TS, JSON, HTML, CSS, MD, Python and SQL", () => {
    const js = tokenizeCode(`// nota\nconst total = 100;\nconst s = "ok";`, "js");
    assert.ok(hasToken(js, "comment", "// nota"));
    assert.ok(hasToken(js, "keyword", "const"));
    assert.ok(hasToken(js, "number", "100"));
    assert.ok(hasToken(js, "string", '"ok"'));

    const json = tokenizeCode(`{"ok": true, "n": -3.5}`, "json");
    assert.ok(hasToken(json, "key", '"ok"'));
    assert.ok(hasToken(json, "keyword", "true"));
    assert.ok(hasToken(json, "number", "-3.5"));

    const html = tokenizeCode(`<section class="hero"><!-- c --></section>`, "html");
    assert.ok(hasToken(html, "tag", "section"));
    assert.ok(hasToken(html, "attr", "class"));
    assert.ok(hasToken(html, "string", '"hero"'));
    assert.ok(hasToken(html, "comment", "<!-- c -->"));

    const css = tokenizeCode(`.btn { background-color: #fff; font-size: 14px; }`, "css");
    assert.ok(hasToken(css, "key", "background-color"));
    assert.ok(hasToken(css, "number", "#fff"));
    assert.ok(hasToken(css, "number", "14px"));

    const md = tokenizeCode(`# Guía\n- [Docs](https://vertice.local)`, "md");
    assert.ok(hasToken(md, "heading", "# Guía"));
    assert.ok(hasToken(md, "tag", "[Docs]"));
    assert.ok(hasToken(md, "attr", "https://vertice.local"));

    const py = tokenizeCode(`@cache\ndef f(x):\n    return None # fin`, "py");
    assert.ok(hasToken(py, "attr", "@cache"));
    assert.ok(hasToken(py, "keyword", "def"));
    assert.ok(hasToken(py, "keyword", "None"));
    assert.ok(hasToken(py, "comment", "# fin"));

    const sql = tokenizeCode(`SELECT * FROM jobs WHERE title = 'Plan''s';`, "sql");
    assert.ok(hasToken(sql, "keyword", "SELECT"));
    assert.ok(hasToken(sql, "keyword", "WHERE"));
    assert.ok(hasToken(sql, "string", "'Plan''s'"));
  });

  test("normalizes CRLF line endings cleanly", () => {
    const out = tokenizeCode("const a = 1;\r\nconst b = 2;", "js");
    assert.equal(out.length, 2);
    assert.equal(flatten(out), "const a = 1;\nconst b = 2;");
  });
});
