import { buildDefaultEditorialCss, escapeHtml, renderSafeMarkdownToHtml } from "./documentAssembly";

export interface PreviewAssetFile {
  path: string;
  content?: string;
  isText: boolean;
  mediaType?: string;
  binaryBase64?: string;
}

export interface BundlePreviewOptions {
  includeErrorBridge?: boolean;
}

const PREVIEW_CSP_BASE = [
  "default-src 'none'",
  "style-src 'unsafe-inline'",
  "font-src data:",
  "script-src 'unsafe-inline'",
  "img-src data: blob:",
  "media-src data: blob:",
  "connect-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
  "object-src 'none'",
];

const PREVIEW_CSP = PREVIEW_CSP_BASE.join("; ");

const PREVIEW_CSP_WITH_MODULES = PREVIEW_CSP_BASE.map((directive) =>
  directive.startsWith("script-src ")
    ? "script-src 'unsafe-inline' data:"
    : directive
).join("; ");

const ERROR_BRIDGE_SCRIPT = `<script data-vertice-bridge="true">(function(){
  if (window.__verticePreviewBridge) return;
  window.__verticePreviewBridge = true;
  function send(source, message, line, column) {
    try {
      var text = String(message == null ? "Error desconocido" : message).slice(0, 600);
      window.parent.postMessage({
        type: "vertice-preview-error",
        source: source,
        message: text,
        line: typeof line === "number" ? line : undefined,
        column: typeof column === "number" ? column : undefined
      }, "*");
    } catch (_) {}
  }
  window.addEventListener("error", function(ev) {
    if (ev && ev.message) {
      send("onerror", ev.message, ev.lineno, ev.colno);
    } else if (ev && ev.target && (ev.target.src || ev.target.href)) {
      send("resource", "No se pudo cargar recurso: " + (ev.target.src || ev.target.href));
    }
  }, true);
  window.addEventListener("unhandledrejection", function(ev) {
    var r = ev ? ev.reason : "Promesa rechazada sin controlar";
    var msg = r && r.message ? r.message : String(r);
    send("unhandledrejection", msg);
  });
  var origError = console.error;
  console.error = function() {
    try {
      var parts = [];
      for (var i = 0; i < arguments.length; i++) {
        var a = arguments[i];
        parts.push(a && a.message ? a.message : (typeof a === "string" ? a : String(a)));
      }
      send("console.error", parts.join(" "));
    } catch (_) {}
    if (typeof origError === "function") {
      return origError.apply(console, arguments);
    }
  };
})();<` + `/script>`;

export const PREVIEW_CSP_CONTENT = PREVIEW_CSP;

function isExternalOrSpecialUrl(raw: string): boolean {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(raw.trim());
}

/**
 * Resolves a relative asset path from an HTML entry file strictly within the project root.
 * Blocks '..', absolute paths, Windows drives, backslashes escaping root, and external URLs.
 */
export function resolveRelativeAssetPath(entryPath: string, rawRef: string): string | null {
  const trimmed = rawRef.trim();
  if (!trimmed || isExternalOrSpecialUrl(trimmed)) return null;

  const cleanRef = trimmed.split(/[?#]/)[0].replace(/\\/g, "/");
  if (!cleanRef || cleanRef.startsWith("/") || /^[A-Za-z]:/.test(cleanRef)) {
    return null;
  }

  const refParts = cleanRef.split("/");
  if (refParts.some((seg) => seg === "..")) {
    return null;
  }

  const entryNorm = entryPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const dirParts = entryNorm.includes("/") ? entryNorm.split("/").slice(0, -1) : [];
  const combined = [...dirParts, ...refParts].filter((seg) => seg !== "" && seg !== ".");

  if (combined.length === 0 || combined.some((seg) => seg === "..")) {
    return null;
  }
  return combined.join("/");
}

function escapeInlineScript(code: string): string {
  return code.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
}

function escapeInlineStyle(css: string): string {
  return css.replace(/<\/style/gi, "<\\/style");
}

function getAttr(tag: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + "`" + `]+))`, "i");
  const match = tag.match(re);
  if (!match) return null;
  return match[1] ?? match[2] ?? match[3] ?? "";
}

function encodeUtf8Base64(text: string): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(text, "utf-8").toString("base64");
  }
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function inferImageMime(path: string, mediaType?: string): string {
  if (mediaType && mediaType.startsWith("image/")) return mediaType;
  const lower = path.toLowerCase();
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".ico")) return "image/x-icon";
  return "application/octet-stream";
}

function escapeImportMapJson(obj: { imports: Record<string, string> }): string {
  return JSON.stringify(obj)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/<\/script/gi, "<\\/script");
}

function isModuleScriptTag(attrs: string): boolean {
  const scriptType = (getAttr(`<script ${attrs}>`, "type") ?? "").trim().toLowerCase();
  return scriptType === "module";
}

function isSimpleRelativeModuleSpecifier(specifier: string): boolean {
  const trimmed = specifier.trim();
  if (!trimmed || isExternalOrSpecialUrl(trimmed)) return false;
  return trimmed.startsWith("./");
}

interface ModuleSpecifierMatch {
  start: number;
  end: number;
  quote: string;
  specifier: string;
}

function isIdentChar(ch: string): boolean {
  return /[A-Za-z0-9_$]/.test(ch);
}

function skipLineComment(code: string, i: number): number {
  let cursor = i + 2;
  while (cursor < code.length && code[cursor] !== "\n" && code[cursor] !== "\r") {
    cursor += 1;
  }
  return cursor;
}

function skipBlockComment(code: string, i: number): number {
  const close = code.indexOf("*/", i + 2);
  return close === -1 ? code.length : close + 2;
}

function skipQuotedString(code: string, i: number): number {
  const quote = code[i];
  let cursor = i + 1;
  while (cursor < code.length) {
    const ch = code[cursor];
    if (ch === "\\") {
      cursor += 2;
      continue;
    }
    if (ch === quote) return cursor + 1;
    cursor += 1;
  }
  return code.length;
}

function skipTemplateLiteral(code: string, i: number): number {
  let cursor = i + 1;
  while (cursor < code.length) {
    const ch = code[cursor];
    if (ch === "\\") {
      cursor += 2;
      continue;
    }
    if (ch === "`") return cursor + 1;
    if (ch === "$" && code[cursor + 1] === "{") {
      cursor += 2;
      let depth = 1;
      while (cursor < code.length && depth > 0) {
        const c = code[cursor];
        if (c === "/" && code[cursor + 1] === "/") {
          cursor = skipLineComment(code, cursor);
        } else if (c === "/" && code[cursor + 1] === "*") {
          cursor = skipBlockComment(code, cursor);
        } else if (c === "'" || c === '"') {
          cursor = skipQuotedString(code, cursor);
        } else if (c === "`") {
          cursor = skipTemplateLiteral(code, cursor);
        } else if (c === "{") {
          depth += 1;
          cursor += 1;
        } else if (c === "}") {
          depth -= 1;
          cursor += 1;
        } else {
          cursor += 1;
        }
      }
      continue;
    }
    cursor += 1;
  }
  return code.length;
}

function skipWsAndComments(code: string, i: number): number {
  let cursor = i;
  while (cursor < code.length) {
    const ch = code[cursor];
    if (/\s/.test(ch)) {
      cursor += 1;
    } else if (ch === "/" && code[cursor + 1] === "/") {
      cursor = skipLineComment(code, cursor);
    } else if (ch === "/" && code[cursor + 1] === "*") {
      cursor = skipBlockComment(code, cursor);
    } else {
      break;
    }
  }
  return cursor;
}

function readSimpleQuotedLiteral(
  code: string,
  start: number
): { start: number; end: number; quote: string; value: string } | null {
  const quote = code[start];
  if (quote !== "'" && quote !== '"') return null;
  let cursor = start + 1;
  let value = "";
  while (cursor < code.length) {
    const ch = code[cursor];
    if (ch === "\\" || ch === "\n" || ch === "\r") return null;
    if (ch === quote) {
      return { start, end: cursor + 1, quote, value };
    }
    value += ch;
    cursor += 1;
  }
  return null;
}

function matchKeywordAt(code: string, i: number, keyword: string): boolean {
  if (!code.startsWith(keyword, i)) return false;
  const prev = i > 0 ? code[i - 1] : "";
  const next = i + keyword.length < code.length ? code[i + keyword.length] : "";
  if (prev && (isIdentChar(prev) || prev === ".")) return false;
  if (next && isIdentChar(next)) return false;
  return true;
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return",
  "case",
  "throw",
  "delete",
  "void",
  "typeof",
  "yield",
  "await",
  "in",
  "instanceof",
  "new",
  "of",
  "else",
  "do",
]);

function skipRegexLiteral(code: string, start: number): number {
  let cursor = start + 1;
  let inCharClass = false;
  while (cursor < code.length) {
    const ch = code[cursor];
    if (ch === "\n" || ch === "\r") {
      // Not a valid single-line regex literal; bail out safely to avoid swallowing code.
      return start + 1;
    }
    if (ch === "\\") {
      cursor += 2;
      continue;
    }
    if (ch === "[") {
      inCharClass = true;
      cursor += 1;
      continue;
    }
    if (ch === "]") {
      inCharClass = false;
      cursor += 1;
      continue;
    }
    if (ch === "/" && !inCharClass) {
      cursor += 1;
      while (cursor < code.length && /[a-zA-Z]/.test(code[cursor])) {
        cursor += 1;
      }
      return cursor;
    }
    cursor += 1;
  }
  return start + 1;
}

/**
 * Lightweight lexical scanner that locates static import/export-from and dynamic import()
 * string-literal specifiers while ignoring comments (//, /* *\/), regex literals, and
 * string/template literals.
 */
export function scanModuleSpecifierRanges(code: string): ModuleSpecifierMatch[] {
  const matches: ModuleSpecifierMatch[] = [];
  let i = 0;
  let canBeRegex = true;

  while (i < code.length) {
    const ch = code[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === "/" && code[i + 1] === "/") {
      i = skipLineComment(code, i);
      continue;
    }
    if (ch === "/" && code[i + 1] === "*") {
      i = skipBlockComment(code, i);
      continue;
    }
    if (ch === "/") {
      if (canBeRegex) {
        const afterRegex = skipRegexLiteral(code, i);
        if (afterRegex > i + 1) {
          i = afterRegex;
          canBeRegex = false;
          continue;
        }
      }
      i += 1;
      canBeRegex = true;
      continue;
    }
    if (ch === "'" || ch === '"') {
      i = skipQuotedString(code, i);
      canBeRegex = false;
      continue;
    }
    if (ch === "`") {
      i = skipTemplateLiteral(code, i);
      canBeRegex = false;
      continue;
    }

    if (matchKeywordAt(code, i, "import")) {
      let cursor = skipWsAndComments(code, i + 6);

      // Ignore import.meta
      if (code[cursor] === ".") {
        i = cursor + 1;
        continue;
      }

      // Dynamic import("./mod.js")
      if (code[cursor] === "(") {
        const argStart = skipWsAndComments(code, cursor + 1);
        const lit = readSimpleQuotedLiteral(code, argStart);
        if (lit) {
          const afterLit = skipWsAndComments(code, lit.end);
          if (code[afterLit] === ")" || code[afterLit] === ",") {
            matches.push({
              start: lit.start,
              end: lit.end,
              quote: lit.quote,
              specifier: lit.value,
            });
            i = lit.end;
            continue;
          }
        }
        i = cursor + 1;
        continue;
      }

      // Static side-effect import "./mod.js"
      const directLit = readSimpleQuotedLiteral(code, cursor);
      if (directLit) {
        matches.push({
          start: directLit.start,
          end: directLit.end,
          quote: directLit.quote,
          specifier: directLit.value,
        });
        i = directLit.end;
        continue;
      }

      // Static import ... from "./mod.js"
      let braceDepth = 0;
      let foundLit: ReturnType<typeof readSimpleQuotedLiteral> = null;
      while (cursor < code.length) {
        const c = code[cursor];
        if (c === "/" && code[cursor + 1] === "/") {
          cursor = skipLineComment(code, cursor);
        } else if (c === "/" && code[cursor + 1] === "*") {
          cursor = skipBlockComment(code, cursor);
        } else if (c === "'" || c === '"') {
          cursor = skipQuotedString(code, cursor);
        } else if (c === "`") {
          cursor = skipTemplateLiteral(code, cursor);
        } else if (c === "{") {
          braceDepth += 1;
          cursor += 1;
        } else if (c === "}") {
          if (braceDepth === 0) break;
          braceDepth -= 1;
          cursor += 1;
        } else if (c === ";" && braceDepth === 0) {
          break;
        } else if (braceDepth === 0 && matchKeywordAt(code, cursor, "from")) {
          const specStart = skipWsAndComments(code, cursor + 4);
          foundLit = readSimpleQuotedLiteral(code, specStart);
          break;
        } else {
          cursor += 1;
        }
      }
      if (foundLit) {
        matches.push({
          start: foundLit.start,
          end: foundLit.end,
          quote: foundLit.quote,
          specifier: foundLit.value,
        });
        i = foundLit.end;
        continue;
      }
      i = i + 6;
      continue;
    }

    if (matchKeywordAt(code, i, "export")) {
      let cursor = skipWsAndComments(code, i + 6);
      // Skip non-re-export declarations quickly
      if (
        matchKeywordAt(code, cursor, "function") ||
        matchKeywordAt(code, cursor, "class") ||
        matchKeywordAt(code, cursor, "const") ||
        matchKeywordAt(code, cursor, "let") ||
        matchKeywordAt(code, cursor, "var") ||
        matchKeywordAt(code, cursor, "default") ||
        matchKeywordAt(code, cursor, "async")
      ) {
        i = cursor;
        continue;
      }
      // Re-export: export * from "./x.js" or export { a } from "./x.js"
      if (code[cursor] === "*" || code[cursor] === "{" || matchKeywordAt(code, cursor, "type")) {
        let braceDepth = 0;
        let foundLit: ReturnType<typeof readSimpleQuotedLiteral> = null;
        while (cursor < code.length) {
          const c = code[cursor];
          if (c === "/" && code[cursor + 1] === "/") {
            cursor = skipLineComment(code, cursor);
          } else if (c === "/" && code[cursor + 1] === "*") {
            cursor = skipBlockComment(code, cursor);
          } else if (c === "'" || c === '"') {
            cursor = skipQuotedString(code, cursor);
          } else if (c === "`") {
            cursor = skipTemplateLiteral(code, cursor);
          } else if (c === "{") {
            braceDepth += 1;
            cursor += 1;
          } else if (c === "}") {
            if (braceDepth === 0) break;
            braceDepth -= 1;
            cursor += 1;
          } else if (c === ";" && braceDepth === 0) {
            break;
          } else if (braceDepth === 0 && matchKeywordAt(code, cursor, "from")) {
            const specStart = skipWsAndComments(code, cursor + 4);
            foundLit = readSimpleQuotedLiteral(code, specStart);
            break;
          } else {
            cursor += 1;
          }
        }
        if (foundLit) {
          matches.push({
            start: foundLit.start,
            end: foundLit.end,
            quote: foundLit.quote,
            specifier: foundLit.value,
          });
          i = foundLit.end;
          continue;
        }
      }
      i = i + 6;
      canBeRegex = true;
      continue;
    }

    if (isIdentChar(ch)) {
      const wordStart = i;
      while (i < code.length && isIdentChar(code[i])) {
        i += 1;
      }
      const word = code.slice(wordStart, i);
      canBeRegex = REGEX_PRECEDING_KEYWORDS.has(word);
      continue;
    }

    if (ch === ")" || ch === "]") {
      canBeRegex = false;
      i += 1;
      continue;
    }

    if ("([{,;:=!&|^~+-*%<>?}".includes(ch)) {
      canBeRegex = true;
      i += 1;
      continue;
    }

    i += 1;
  }

  return matches;
}

/**
 * Resolves simple relative ES module imports (`./mod.js`, including dynamic `import("./mod.js")`)
 * inside module scripts into safe `data:text/javascript;base64,...` URLs exposed via
 * `<script type="importmap">`. When two top-level module scripts resolve the same relative
 * specifier to different files, only the first owns `imports[specifier]` and colliding
 * imports are rewritten inline inside the colliding script's body.
 * Strictly blocks `..`, absolute paths, Windows drives, and external URLs.
 */
function buildModuleImportMap(
  _entryPath: string,
  fileMap: Map<string, PreviewAssetFile>,
  moduleBodies: { id: number; sourcePath: string; code: string }[]
): {
  imports: Record<string, string>;
  blockedRefs: string[];
  circularRefs: string[];
  rewrittenBodies: Map<number, string>;
  hasInlineDataRewrite: boolean;
} {
  const imports: Record<string, string> = {};
  const specifierOwners = new Map<string, string>();
  const blockedSet = new Set<string>();
  const circularSet = new Set<string>();
  const resolvedToDataUrl = new Map<string, string>();
  const rewrittenBodies = new Map<number, string>();
  const inProgress = new Set<string>();
  let hasInlineDataRewrite = false;

  const buildDataUrlForModule = (resolvedPath: string, fromPath: string): string | null => {
    const key = resolvedPath.toLowerCase();
    const cached = resolvedToDataUrl.get(key);
    if (cached) return cached;
    if (inProgress.has(key)) {
      circularSet.add(`${fromPath} -> ${resolvedPath}`);
      return null;
    }

    const target = fileMap.get(key);
    if (!target || !target.isText || typeof target.content !== "string") {
      return null;
    }

    inProgress.add(key);
    const rewritten = rewriteModuleSource(target.path, target.content, false);
    inProgress.delete(key);

    const dataUrl = `data:text/javascript;base64,${encodeUtf8Base64(rewritten)}`;
    resolvedToDataUrl.set(key, dataUrl);
    return dataUrl;
  };

  const rewriteModuleSource = (
    ownerPath: string,
    code: string,
    registerTopLevel: boolean
  ): string => {
    const specMatches = scanModuleSpecifierRanges(code);
    if (specMatches.length === 0) return code;

    const edits: { start: number; end: number; replacement: string }[] = [];

    for (const match of specMatches) {
      const specifier = match.specifier.trim();
      if (!specifier) continue;

      if (isBlockedTraversalRef(specifier)) {
        blockedSet.add(specifier);
        continue;
      }
      if (isExternalOrSpecialUrl(specifier) || !isSimpleRelativeModuleSpecifier(specifier)) {
        continue;
      }

      const resolved = resolveRelativeAssetPath(ownerPath, specifier);
      if (!resolved) {
        blockedSet.add(specifier);
        continue;
      }

      const dataUrl = buildDataUrlForModule(resolved, ownerPath);
      if (!dataUrl) {
        continue;
      }

      const resolvedKey = resolved.toLowerCase();

      if (registerTopLevel) {
        const existingOwner = specifierOwners.get(specifier);
        if (!existingOwner) {
          specifierOwners.set(specifier, resolvedKey);
          imports[specifier] = dataUrl;
          continue;
        }
        if (existingOwner === resolvedKey) {
          continue;
        }
        // Collision: keep imports[specifier] pointing to its first owner and inline this one.
        hasInlineDataRewrite = true;
      }

      edits.push({
        start: match.start,
        end: match.end,
        replacement: `${match.quote}${dataUrl}${match.quote}`,
      });
    }

    if (edits.length === 0) return code;

    let result = "";
    let cursor = 0;
    for (const edit of edits) {
      result += code.slice(cursor, edit.start) + edit.replacement;
      cursor = edit.end;
    }
    result += code.slice(cursor);
    return result;
  };

  for (const mod of moduleBodies) {
    const rewritten = rewriteModuleSource(mod.sourcePath, mod.code, true);
    rewrittenBodies.set(mod.id, rewritten);
  }

  return {
    imports,
    blockedRefs: Array.from(blockedSet),
    circularRefs: Array.from(circularSet),
    rewrittenBodies,
    hasInlineDataRewrite,
  };
}

function injectHeadSecurity(
  html: string,
  includeErrorBridge: boolean,
  importMap: { imports: Record<string, string> } | null,
  blockedModuleRefs: string[],
  circularModuleRefs: string[],
  enableModuleDataCsp = false
): string {
  const hasImportMap = Boolean(importMap && Object.keys(importMap.imports).length > 0);
  const cspValue =
    hasImportMap || enableModuleDataCsp ? PREVIEW_CSP_WITH_MODULES : PREVIEW_CSP;
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="${escapeHtml(cspValue)}" />`;
  const parts: string[] = [cspMeta];
  if (includeErrorBridge) {
    parts.push(ERROR_BRIDGE_SCRIPT);
  }
  if (hasImportMap && importMap) {
    parts.push(
      `<script type="importmap" data-vertice-importmap="true">${escapeImportMapJson(importMap)}<` +
        `/script>`
    );
  }
  for (const blocked of blockedModuleRefs) {
    parts.push(
      `<!-- Vértice: módulo local bloqueado (${escapeHtml(blocked).replace(/--/g, "—")}) -->`
    );
  }
  for (const cycle of circularModuleRefs) {
    parts.push(
      `<!-- Vértice: importación circular detectada (${escapeHtml(cycle).replace(/--/g, "—")}) -->`
    );
  }
  const injection = parts.join("\n");

  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, (openTag) => `${openTag}\n${injection}`);
  }
  if (/<html[^>]*>/i.test(html)) {
    return html.replace(/<html[^>]*>/i, (openTag) => `${openTag}\n<head>\n${injection}\n</head>`);
  }
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
${injection}
</head>
<body>
${html}
</body>
</html>`;
}

function isBlockedTraversalRef(rawRef: string): boolean {
  const trimmed = rawRef.trim();
  if (!trimmed || isExternalOrSpecialUrl(trimmed)) return false;
  const clean = trimmed.split(/[?#]/)[0].replace(/\\/g, "/");
  return clean.startsWith("/") || /^[A-Za-z]:/.test(clean) || clean.split("/").includes("..");
}

/**
 * Pure multi-file HTML preview bundler for sandboxed srcDoc iframes.
 * Inlines local relative stylesheets, scripts, and images/SVGs safely,
 * skips matches inside HTML comments and inline <script> bodies,
 * blocks '..' / absolute local traversals, injects a balanced CSP meta tag,
 * and optionally registers a postMessage runtime error bridge.
 */
export function bundleHtmlPreview(
  entryPath: string,
  files: PreviewAssetFile[],
  options: BundlePreviewOptions = {}
): string {
  const includeErrorBridge = options.includeErrorBridge ?? true;
  const entry = files.find((f) => f.path === entryPath);
  const rawHtml = entry?.content ?? "";

  const fileMap = new Map<string, PreviewAssetFile>();
  for (const file of files) {
    const normalized = file.path.replace(/\\/g, "/").replace(/^\/+/, "");
    fileMap.set(normalized.toLowerCase(), file);
  }

  const moduleBodies: { id: number; sourcePath: string; code: string }[] = [];
  let moduleSentinel = "/*__VERTICE_MOD_SLOT__";
  while (rawHtml.includes(moduleSentinel)) {
    moduleSentinel += "_";
  }

  // Single-pass scan so HTML comments (<!-- ... -->) and inline <script> bodies are never mutated.
  const tokenRe =
    /(<!--[\s\S]*?-->)|(<script\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/script\s*>)|(<link\b(?:"[^"]*"|'[^']*'|[^>"'])*>)|(<img\b(?:"[^"]*"|'[^']*'|[^>"'])*>)/gi;

  const outputWithSlots = rawHtml.replace(
    tokenRe,
    (
      full,
      comment: string | undefined,
      scriptTag: string | undefined,
      scriptAttrs: string | undefined,
      scriptBody: string | undefined,
      linkTag: string | undefined,
      imgTag: string | undefined
    ) => {
      if (comment !== undefined) {
        return full;
      }

      if (scriptTag !== undefined) {
        const attrs = scriptAttrs ?? "";
        const src = getAttr(`<script ${attrs}>`, "src");
        const isModule = isModuleScriptTag(attrs);
        if (!src) {
          if (isModule && typeof scriptBody === "string") {
            const id = moduleBodies.length;
            moduleBodies.push({ id, sourcePath: entryPath, code: scriptBody });
            return `<script${attrs}>${moduleSentinel}:${id}:END*/<` + `/script>`;
          }
          return full;
        }
        if (isBlockedTraversalRef(src)) {
          return `<!-- Vértice: script local bloqueado (${escapeHtml(src).replace(/--/g, "—")}) -->`;
        }
        const resolved = resolveRelativeAssetPath(entryPath, src);
        if (!resolved) return full;
        const target = fileMap.get(resolved.toLowerCase());
        if (!target || !target.isText || typeof target.content !== "string") {
          return full;
        }
        const scriptType = getAttr(`<script ${attrs}>`, "type");
        const typeAttr = scriptType ? ` type="${escapeHtml(scriptType)}"` : "";
        if (isModule) {
          const id = moduleBodies.length;
          moduleBodies.push({ id, sourcePath: target.path, code: target.content });
          return (
            `<script${typeAttr} data-vertice-inlined="${escapeHtml(resolved)}">\n${moduleSentinel}:${id}:END*/\n<` +
            `/script>`
          );
        }
        return (
          `<script${typeAttr} data-vertice-inlined="${escapeHtml(resolved)}">\n${escapeInlineScript(target.content)}\n<` +
          `/script>`
        );
      }

      if (linkTag !== undefined) {
        const rel = (getAttr(linkTag, "rel") ?? "").toLowerCase();
        if (!rel.split(/\s+/).includes("stylesheet")) return linkTag;
        const href = getAttr(linkTag, "href");
        if (!href) return linkTag;
        if (isBlockedTraversalRef(href)) {
          return `<!-- Vértice: hoja de estilo local bloqueada (${escapeHtml(href).replace(/--/g, "—")}) -->`;
        }
        const resolved = resolveRelativeAssetPath(entryPath, href);
        if (!resolved) return linkTag;
        const target = fileMap.get(resolved.toLowerCase());
        if (!target || !target.isText || typeof target.content !== "string") {
          return linkTag;
        }
        return `<style data-vertice-inlined="${escapeHtml(resolved)}">\n${escapeInlineStyle(target.content)}\n</style>`;
      }

      if (imgTag !== undefined) {
        const src = getAttr(imgTag, "src");
        if (!src) return imgTag;
        if (isBlockedTraversalRef(src)) {
          return imgTag.replace(/\bsrc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/i, 'src=""');
        }
        const resolved = resolveRelativeAssetPath(entryPath, src);
        if (!resolved) return imgTag;
        const target = fileMap.get(resolved.toLowerCase());
        if (!target) return imgTag;

        const mime = inferImageMime(target.path, target.mediaType);
        let dataUri: string | null = null;
        if (target.isText && typeof target.content === "string" && mime === "image/svg+xml") {
          dataUri = `data:image/svg+xml;base64,${encodeUtf8Base64(target.content)}`;
        } else if (target.binaryBase64) {
          dataUri = `data:${mime};base64,${target.binaryBase64}`;
        }
        if (!dataUri) return imgTag;
        return imgTag.replace(/\bsrc\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+)/i, `src="${dataUri}"`);
      }

      return full;
    }
  );

  const importMapResult =
    moduleBodies.length > 0 ? buildModuleImportMap(entryPath, fileMap, moduleBodies) : null;

  let output = outputWithSlots;
  if (importMapResult) {
    const slotPattern = new RegExp(
      `${moduleSentinel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:(\\d+):END\\*/`,
      "g"
    );
    output = outputWithSlots.replace(slotPattern, (_full, idStr: string) => {
      const id = Number(idStr);
      const body = importMapResult.rewrittenBodies.get(id) ?? "";
      return escapeInlineScript(body);
    });
  }

  const hasImports = Boolean(
    importMapResult && Object.keys(importMapResult.imports).length > 0
  );

  return injectHeadSecurity(
    output,
    includeErrorBridge,
    hasImports ? { imports: importMapResult!.imports } : null,
    importMapResult?.blockedRefs ?? [],
    importMapResult?.circularRefs ?? [],
    Boolean(importMapResult?.hasInlineDataRewrite)
  );
}

/**
 * Renders a Markdown file safely inside a self-contained A4 editorial HTML preview
 * secured with the same CSP. The runtime error bridge defaults to false.
 */
export function bundleMarkdownPreview(
  entryPath: string,
  markdown: string,
  options: BundlePreviewOptions = {}
): string {
  const includeErrorBridge = options.includeErrorBridge ?? false;
  const safeBody = renderSafeMarkdownToHtml(markdown, { allowInlineSvg: true });
  const title = entryPath.split("/").pop() ?? entryPath;
  const html = `<!doctype html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>${buildDefaultEditorialCss()}</style>
</head>
<body>
  <main class="doc-sheet">
    <article class="doc-body">
${safeBody}
    </article>
  </main>
</body>
</html>`;
  return bundleHtmlPreview(
    entryPath,
    [{ path: entryPath, content: html, isText: true, mediaType: "text/html" }],
    { includeErrorBridge }
  );
}
