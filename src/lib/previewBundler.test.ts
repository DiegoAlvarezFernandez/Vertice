import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PREVIEW_CSP_CONTENT,
  bundleHtmlPreview,
  bundleMarkdownPreview,
  resolveRelativeAssetPath,
} from "./previewBundler.ts";

describe("resolveRelativeAssetPath", () => {
  it("resolves safe relative paths and blocks traversal, absolute paths, and external URLs", () => {
    assert.equal(resolveRelativeAssetPath("index.html", "styles.css"), "styles.css");
    assert.equal(resolveRelativeAssetPath("docs/page.html", "./styles.css"), "docs/styles.css");
    assert.equal(resolveRelativeAssetPath("docs/page.html", "js/app.js?v=1#top"), "docs/js/app.js");

    assert.equal(resolveRelativeAssetPath("docs/page.html", "../secret.css"), null);
    assert.equal(resolveRelativeAssetPath("index.html", "/etc/passwd"), null);
    assert.equal(resolveRelativeAssetPath("index.html", "https://cdn.example.com/a.js"), null);
    assert.equal(resolveRelativeAssetPath("index.html", "//evil.com/a.js"), null);
    assert.equal(resolveRelativeAssetPath("index.html", "javascript:alert(1)"), null);
    assert.equal(resolveRelativeAssetPath("index.html", "data:text/html,hi"), null);
  });
});

describe("bundleHtmlPreview", () => {
  it("inlines relative CSS and JS, escapes </script> and </style>, adds CSP and error bridge", () => {
    const html = bundleHtmlPreview("app/index.html", [
      {
        path: "app/index.html",
        isText: true,
        content: `<!doctype html><html><head><link rel="stylesheet" href="./styles.css"></head><body><h1>Hola</h1><img src="logo.svg"><script src="main.js"></script></body></html>`,
      },
      {
        path: "app/styles.css",
        isText: true,
        content: `body { color: #111; } /* </style><script>alert(1)</script> */`,
      },
      {
        path: "app/main.js",
        isText: true,
        content: `const s = "</script><img src=x onerror=alert(1)>"; console.log(s);`,
      },
      {
        path: "app/logo.svg",
        isText: true,
        mediaType: "image/svg+xml",
        content: `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>`,
      },
    ]);

    assert.ok(html.includes('http-equiv="Content-Security-Policy"'));
    assert.ok(PREVIEW_CSP_CONTENT.includes("style-src 'unsafe-inline'"));
    assert.ok(PREVIEW_CSP_CONTENT.includes("font-src data:"));
    assert.equal(PREVIEW_CSP_CONTENT.includes("fonts.googleapis.com"), false);
    assert.equal(PREVIEW_CSP_CONTENT.includes("fonts.gstatic.com"), false);
    assert.ok(PREVIEW_CSP_CONTENT.includes("object-src 'none'"));
    assert.ok(PREVIEW_CSP_CONTENT.includes("form-action 'none'"));
    assert.equal(PREVIEW_CSP_CONTENT.includes("frame-ancestors"), false, "Meta CSP must omit frame-ancestors to avoid browser warnings");
    assert.ok(html.includes("vertice-preview-error"));
    assert.ok(html.includes("body { color: #111; }"));
    assert.ok(html.includes("<\\/style>"));
    assert.ok(html.includes("<\\/script>"));
    assert.ok(html.includes('src="data:image/svg+xml;base64,'));
  });

  it("blocks ../ local traversal references without inlining them", () => {
    const html = bundleHtmlPreview("app/index.html", [
      {
        path: "app/index.html",
        isText: true,
        content: `<html><head><link rel="stylesheet" href="../secret.css"></head><body><script src="../secret.js"></script></body></html>`,
      },
      {
        path: "secret.css",
        isText: true,
        content: `body { background: red; }`,
      },
      {
        path: "secret.js",
        isText: true,
        content: `window.leaked = true;`,
      },
    ]);

    assert.equal(html.includes("background: red"), false);
    assert.equal(html.includes("window.leaked"), false);
    assert.ok(html.includes("bloqueada"));
  });
  it("omits the error bridge when includeErrorBridge is false", () => {
    const html = bundleHtmlPreview(
      "index.html",
      [{ path: "index.html", isText: true, content: `<html><head></head><body><p>OK</p></body></html>` }],
      { includeErrorBridge: false }
    );

    assert.ok(html.includes('http-equiv="Content-Security-Policy"'));
    assert.equal(html.includes("vertice-preview-error"), false);
    assert.equal(html.includes("data-vertice-bridge"), false);
  });

  it("does not rewrite link, script src, or img src inside HTML comments or inline script bodies", () => {
    const commentBlock = `<!-- <link rel="stylesheet" href="./styles.css"> <script src="main.js"></script> <img src="logo.svg"> -->`;
    const inlineScript = `<script>const tpl = '<link rel="stylesheet" href="./styles.css"><img src="logo.svg"><script src="main.js"><\\/script>';</script>`;
    const html = bundleHtmlPreview("app/index.html", [
      {
        path: "app/index.html",
        isText: true,
        content: `<!doctype html><html><head>${commentBlock}</head><body>${inlineScript}<link rel="stylesheet" href="./styles.css"><img src="logo.svg"></body></html>`,
      },
      {
        path: "app/styles.css",
        isText: true,
        content: `body { color: #222; }`,
      },
      {
        path: "app/main.js",
        isText: true,
        content: `window.shouldNotInlineFromComment = true;`,
      },
      {
        path: "app/logo.svg",
        isText: true,
        mediaType: "image/svg+xml",
        content: `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"></svg>`,
      },
    ]);

    assert.ok(html.includes(commentBlock), "HTML comment must remain untouched");
    assert.ok(html.includes(inlineScript), "Inline script body must remain untouched");
    assert.equal(html.includes("shouldNotInlineFromComment"), false, "Script referenced only in comment/string must not be inlined");
    assert.ok(html.includes('data-vertice-inlined="app/styles.css"'), "Real <link> outside comment/script must be inlined");
    assert.ok(html.includes('src="data:image/svg+xml;base64,'), "Real <img> outside comment/script must be inlined");
  });
});

describe("bundleMarkdownPreview", () => {
  it("renders Markdown safely escaping raw HTML scripts, injecting CSP, and omitting bridge by default", () => {
    const html = bundleMarkdownPreview(
      "README.md",
      `# Título\n\nTexto con <script>alert(1)</script> y [enlace](#titulo).`
    );

    assert.ok(html.includes('http-equiv="Content-Security-Policy"'));
    assert.equal(html.includes("vertice-preview-error"), false);
    assert.equal(html.includes("data-vertice-bridge"), false);
    assert.ok(html.includes('<h1 id="titulo">Título</h1>'));
    assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.equal(html.includes("<script>alert(1)</script>"), false);
  });

  it("includes the error bridge in Markdown previews when includeErrorBridge is true", () => {
    const html = bundleMarkdownPreview("README.md", `# Hola`, { includeErrorBridge: true });

    assert.ok(html.includes("vertice-preview-error"));
    assert.ok(html.includes("data-vertice-bridge"));
  });
});

describe("ES module importmap resolution", () => {
  it("resolves simple and nested relative ES module imports into a safe data: importmap", () => {
    const html = bundleHtmlPreview("app/index.html", [
      {
        path: "app/index.html",
        isText: true,
        content: `<!doctype html><html><head></head><body><script type="module" src="./main.js"></script></body></html>`,
      },
      {
        path: "app/main.js",
        isText: true,
        content: `import { greet } from "./utils/greet.js";\nconsole.log(greet("Vértice"));`,
      },
      {
        path: "app/utils/greet.js",
        isText: true,
        content: `import { upper } from "./format.js";\nexport function greet(name) { return "Hola " + upper(name); }`,
      },
      {
        path: "app/utils/format.js",
        isText: true,
        content: `export function upper(v) { return String(v).toUpperCase(); }`,
      },
    ]);

    assert.ok(html.includes('script-src &#39;unsafe-inline&#39; data:') || html.includes("script-src 'unsafe-inline' data:"));
    const mapMatch = html.match(/<script type="importmap" data-vertice-importmap="true">([\s\S]*?)<\/script>/);
    assert.ok(mapMatch, "Expected importmap script tag to be injected in <head>");

    const mapIndex = html.indexOf('data-vertice-importmap="true"');
    const moduleIndex = html.indexOf('data-vertice-inlined="app/main.js"');
    assert.ok(mapIndex < moduleIndex, "Importmap must appear before module scripts");

    const parsed = JSON.parse(mapMatch[1]) as { imports: Record<string, string> };
    assert.ok(parsed.imports["./utils/greet.js"]?.startsWith("data:text/javascript;base64,"));

    const greetB64 = parsed.imports["./utils/greet.js"].replace("data:text/javascript;base64,", "");
    const greetDecoded = Buffer.from(greetB64, "base64").toString("utf-8");
    assert.ok(
      greetDecoded.includes("data:text/javascript;base64,"),
      "Nested relative import inside greet.js must be rewritten to data: URL"
    );
  });

  it("blocks traversal (../), absolute paths, and external URLs from importmap", () => {
    const html = bundleHtmlPreview("app/index.html", [
      {
        path: "app/index.html",
        isText: true,
        content: `<html><head></head><body><script type="module">
import { secret } from "../secret.js";
import { abs } from "/abs.js";
import { ext } from "https://cdn.example.com/lib.js";
import { ok } from "./ok.js";
console.log(secret, abs, ext, ok);
</script></body></html>`,
      },
      {
        path: "secret.js",
        isText: true,
        content: `export const secret = "LEAKED";`,
      },
      {
        path: "abs.js",
        isText: true,
        content: `export const abs = "ABS_LEAK";`,
      },
      {
        path: "app/ok.js",
        isText: true,
        content: `export const ok = "SAFE";`,
      },
    ]);

    const mapMatch = html.match(/<script type="importmap" data-vertice-importmap="true">([\s\S]*?)<\/script>/);
    assert.ok(mapMatch, "Safe relative import ./ok.js should still be mapped");
    const parsed = JSON.parse(mapMatch[1]) as { imports: Record<string, string> };

    assert.ok(parsed.imports["./ok.js"]);
    assert.equal(parsed.imports["../secret.js"], undefined);
    assert.equal(parsed.imports["/abs.js"], undefined);
    assert.equal(parsed.imports["https://cdn.example.com/lib.js"], undefined);
    assert.equal(html.includes("LEAKED"), false);
    assert.equal(html.includes("ABS_LEAK"), false);
    assert.ok(html.includes("módulo local bloqueado (../secret.js)"));
    assert.ok(html.includes("módulo local bloqueado (/abs.js)"));
  });

  it("keeps script-src without data: when no module imports exist", () => {
    const html = bundleHtmlPreview("index.html", [
      { path: "index.html", isText: true, content: `<html><head></head><body><p>Static</p></body></html>` },
    ]);
    assert.equal(html.includes("data-vertice-importmap"), false);
    assert.equal(html.includes("script-src &#39;unsafe-inline&#39; data:"), false);
  });

  it("avoids collisions when two module scripts in different folders import ./utils.js", () => {
    const html = bundleHtmlPreview("index.html", [
      {
        path: "index.html",
        isText: true,
        content: `<html><head></head><body><script type="module" src="./a/main.js"></script><script type="module" src="./b/main.js"></script></body></html>`,
      },
      {
        path: "a/main.js",
        isText: true,
        content: `import { who } from "./utils.js";\nconsole.log("A:", who);`,
      },
      {
        path: "a/utils.js",
        isText: true,
        content: `export const who = "FROM_A";`,
      },
      {
        path: "b/main.js",
        isText: true,
        content: `import { who } from "./utils.js";\nconsole.log("B:", who);`,
      },
      {
        path: "b/utils.js",
        isText: true,
        content: `export const who = "FROM_B";`,
      },
    ]);

    const mapMatch = html.match(/<script type="importmap" data-vertice-importmap="true">([\s\S]*?)<\/script>/);
    assert.ok(mapMatch, "Expected importmap for first ./utils.js owner");
    const parsed = JSON.parse(mapMatch[1]) as { imports: Record<string, string> };

    const ownerUrl = parsed.imports["./utils.js"];
    assert.ok(ownerUrl?.startsWith("data:text/javascript;base64,"));
    const ownerDecoded = Buffer.from(
      ownerUrl.replace("data:text/javascript;base64,", ""),
      "base64"
    ).toString("utf-8");
    assert.ok(ownerDecoded.includes("FROM_A"), "First owner must remain in imports['./utils.js']");

    // Second script must NOT overwrite imports['./utils.js']; it must inline data: URL for b/utils.js
    const bScriptMatch = html.match(
      /<script type="module" data-vertice-inlined="b\/main\.js">([\s\S]*?)<\/script>/
    );
    assert.ok(bScriptMatch, "Expected b/main.js to be inlined");
    const inlineDataMatch = bScriptMatch[1].match(/from\s+"(data:text\/javascript;base64,[^"]+)"/);
    assert.ok(inlineDataMatch, "Colliding ./utils.js in b/main.js must be rewritten inline to a data: URL");
    const bDecoded = Buffer.from(
      inlineDataMatch[1].replace("data:text/javascript;base64,", ""),
      "base64"
    ).toString("utf-8");
    assert.ok(bDecoded.includes("FROM_B"), "Inline rewrite in b/main.js must resolve to b/utils.js");
  });

  it("ignores import statements inside comments, strings, and template literals", () => {
    const html = bundleHtmlPreview("app/index.html", [
      {
        path: "app/index.html",
        isText: true,
        content: `<html><head></head><body><script type="module">
// import("./fake1.js");
/* import { x } from "./fake2.js"; */
const s1 = 'import("./fake3.js")';
const s2 = "import { y } from './fake4.js'";
const t1 = \`demo import("./fake5.js") \${"import './fake6.js'"}\`;
console.log(s1, s2, t1);
</script></body></html>`,
      },
      { path: "app/fake1.js", isText: true, content: `export const f = 1;` },
      { path: "app/fake2.js", isText: true, content: `export const f = 2;` },
      { path: "app/fake3.js", isText: true, content: `export const f = 3;` },
      { path: "app/fake4.js", isText: true, content: `export const f = 4;` },
      { path: "app/fake5.js", isText: true, content: `export const f = 5;` },
      { path: "app/fake6.js", isText: true, content: `export const f = 6;` },
    ]);

    assert.equal(html.includes("data-vertice-importmap"), false);
    assert.ok(html.includes('import("./fake1.js")'));
    assert.ok(html.includes('import { x } from "./fake2.js"'));
    assert.ok(html.includes('import("./fake3.js")'));
    assert.ok(html.includes("import { y } from './fake4.js'"));
    assert.ok(html.includes('import("./fake5.js")'));
    assert.ok(html.includes("import './fake6.js'"));
  });

  it("resolves dynamic import('./dinamico.js') in both top-level and nested modules", () => {
    const html = bundleHtmlPreview("app/index.html", [
      {
        path: "app/index.html",
        isText: true,
        content: `<html><head></head><body><script type="module" src="./entry.js"></script></body></html>`,
      },
      {
        path: "app/entry.js",
        isText: true,
        content: `export async function boot() { return import("./dinamico.js"); }`,
      },
      {
        path: "app/dinamico.js",
        isText: true,
        content: `export async function loadSub() { return import("./sub.js"); }`,
      },
      {
        path: "app/sub.js",
        isText: true,
        content: `export const ok = "SUB_OK";`,
      },
    ]);

    const mapMatch = html.match(/<script type="importmap" data-vertice-importmap="true">([\s\S]*?)<\/script>/);
    assert.ok(mapMatch, "Expected importmap containing dynamic ./dinamico.js");
    const parsed = JSON.parse(mapMatch[1]) as { imports: Record<string, string> };
    const dynUrl = parsed.imports["./dinamico.js"];
    assert.ok(dynUrl?.startsWith("data:text/javascript;base64,"));

    const dynDecoded = Buffer.from(
      dynUrl.replace("data:text/javascript;base64,", ""),
      "base64"
    ).toString("utf-8");
    const nestedMatch = dynDecoded.match(/import\("(data:text\/javascript;base64,[^"]+)"\)/);
    assert.ok(nestedMatch, "Nested dynamic import inside dinamico.js must be rewritten to a data: URL");
    const subDecoded = Buffer.from(
      nestedMatch[1].replace("data:text/javascript;base64,", ""),
      "base64"
    ).toString("utf-8");
    assert.ok(subDecoded.includes("SUB_OK"));
  });

  it("reports circular ES module imports without hanging and keeps bundling the rest", () => {
    const html = bundleHtmlPreview("app/index.html", [
      {
        path: "app/index.html",
        isText: true,
        content: `<html><head></head><body><script type="module">
import { a } from "./a.js";
import { ok } from "./ok.js";
console.log(a, ok);
</script></body></html>`,
      },
      {
        path: "app/a.js",
        isText: true,
        content: `import { b } from "./b.js";\nexport const a = "A:" + b;`,
      },
      {
        path: "app/b.js",
        isText: true,
        content: `import { a } from "./a.js";\nexport const b = "B:" + a;`,
      },
      {
        path: "app/ok.js",
        isText: true,
        content: `export const ok = "STILL_WORKS";`,
      },
    ]);

    assert.ok(
      html.includes("importación circular detectada (app/b.js -&gt; app/a.js)") ||
        html.includes("importación circular detectada"),
      "Expected circular import warning comment in preview HTML"
    );
    const mapMatch = html.match(/<script type="importmap" data-vertice-importmap="true">([\s\S]*?)<\/script>/);
    assert.ok(mapMatch, "Expected valid importmap even when a cycle exists");
    const parsed = JSON.parse(mapMatch[1]) as { imports: Record<string, string> };
    assert.ok(parsed.imports["./ok.js"]?.startsWith("data:text/javascript;base64,"));
  });

  it("ignores regex literals resembling imports while handling division and real imports", () => {
    const html = bundleHtmlPreview("app/index.html", [
      {
        path: "app/index.html",
        isText: true,
        content: `<html><head></head><body><script type="module">
const re = /import\\s+from\\s+"\\.\\/fake\\.js"/g;
const ratio = 10 / 2;
const check = (x) => /import ".\\/fake\\.js"/.test(x);
import { real } from "./real.js";
console.log(re, ratio, check("x"), real);
</script></body></html>`,
      },
      { path: "app/fake.js", isText: true, content: `export const fake = "NO";` },
      { path: "app/real.js", isText: true, content: `export const real = "YES";` },
    ]);

    const mapMatch = html.match(/<script type="importmap" data-vertice-importmap="true">([\s\S]*?)<\/script>/);
    assert.ok(mapMatch, "Expected importmap for real.js");
    const parsed = JSON.parse(mapMatch[1]) as { imports: Record<string, string> };
    assert.ok(parsed.imports["./real.js"]?.startsWith("data:text/javascript;base64,"));
    assert.equal(parsed.imports["./fake.js"], undefined);
  });
});

