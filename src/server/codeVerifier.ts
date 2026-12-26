import esbuild from "esbuild";
import type { AuditFinding, TechnicalVerificationSummary } from "../types";
import { scanModuleSpecifierRanges } from "../lib/previewBundler";

export interface VerifiableFileInput {
  path: string;
  content: string;
  isText?: boolean;
}

export interface CodeVerificationResult {
  findings: AuditFinding[];
  summary: TechnicalVerificationSummary;
}

const JS_TS_LOADER_BY_EXT: Record<string, esbuild.Loader> = {
  ".js": "js",
  ".mjs": "js",
  ".cjs": "js",
  ".jsx": "jsx",
  ".ts": "ts",
  ".mts": "ts",
  ".cts": "ts",
  ".tsx": "tsx",
};

const CODE_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const JS_TO_TS_EQUIVALENTS: Record<string, string[]> = {
  ".js": [".ts", ".tsx", ".jsx"],
  ".jsx": [".tsx"],
  ".mjs": [".mts", ".ts"],
  ".cjs": [".cts", ".ts"],
};

const MAX_ERRORS_PER_FILE = 5;

function getLowerExt(filePath: string): string {
  const clean = filePath.split(/[?#]/)[0];
  const lastSlash = clean.lastIndexOf("/");
  const lastDot = clean.lastIndexOf(".");
  if (lastDot <= lastSlash) return "";
  return clean.slice(lastDot).toLowerCase();
}

function getLineFromOffset(text: string, offset: number): number {
  let line = 1;
  const end = Math.min(offset, text.length);
  for (let i = 0; i < end; i++) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function normalizeProjectPath(raw: string): string {
  return raw.replace(/\\/g, "/").replace(/^\/+/, "");
}

function resolveRelativePath(fromFile: string, rawRef: string): { path: string | null; escaped: boolean } {
  const cleanRef = rawRef.split(/[?#]/)[0].replace(/\\/g, "/").trim();
  if (!cleanRef) return { path: null, escaped: false };
  if (cleanRef.startsWith("/") || /^[A-Za-z]:/.test(cleanRef)) {
    return { path: null, escaped: true };
  }

  const fromNorm = normalizeProjectPath(fromFile);
  const stack = fromNorm.includes("/") ? fromNorm.split("/").slice(0, -1) : [];
  for (const seg of cleanRef.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length === 0) {
        return { path: null, escaped: true };
      }
      stack.pop();
    } else {
      stack.push(seg);
    }
  }
  if (stack.length === 0) return { path: null, escaped: false };
  return { path: stack.join("/"), escaped: false };
}

function resolveCodeTarget(
  fromFile: string,
  specifier: string,
  fileMap: Map<string, VerifiableFileInput>
): { file: VerifiableFileInput | null; escaped: boolean } {
  const { path: basePath, escaped } = resolveRelativePath(fromFile, specifier);
  if (escaped || !basePath) {
    return { file: null, escaped };
  }

  const exact = fileMap.get(basePath.toLowerCase());
  if (exact) return { file: exact, escaped: false };

  const ext = getLowerExt(basePath);
  if (ext) {
    const mappedExts = JS_TO_TS_EQUIVALENTS[ext];
    if (mappedExts) {
      const stem = basePath.slice(0, -ext.length);
      for (const altExt of mappedExts) {
        const hit = fileMap.get((stem + altExt).toLowerCase());
        if (hit) return { file: hit, escaped: false };
      }
    }
    return { file: null, escaped: false };
  }

  for (const candidateExt of CODE_EXTENSIONS) {
    const hit = fileMap.get((basePath + candidateExt).toLowerCase());
    if (hit) return { file: hit, escaped: false };
  }
  for (const candidateExt of CODE_EXTENSIONS) {
    const hit = fileMap.get(`${basePath}/index${candidateExt}`.toLowerCase());
    if (hit) return { file: hit, escaped: false };
  }
  return { file: null, escaped: false };
}

function stripCommentsForAnalysis(code: string): string {
  let out = "";
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    if (ch === "/" && code[i + 1] === "/") {
      while (i < code.length && code[i] !== "\n") i += 1;
      out += " ";
      continue;
    }
    if (ch === "/" && code[i + 1] === "*") {
      const close = code.indexOf("*/", i + 2);
      if (close === -1) {
        out += code.slice(i).replace(/[^\n]/g, " ");
        break;
      }
      out += code.slice(i, close + 2).replace(/[^\n]/g, " ");
      i = close + 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

interface ExportInfo {
  hasStarReexport: boolean;
  names: Set<string>;
}

function extractExportedNames(source: string): ExportInfo {
  const clean = stripCommentsForAnalysis(source);
  const names = new Set<string>();

  // If `export * as ns from "..."` is used, record `ns` as well (still sets hasStarReexport for plain `*`).
  const starAsRe = /\bexport\s+\*\s+as\s+([A-Za-z_$][\w$]*)\s+from\b/g;
  let m: RegExpExecArray | null;
  while ((m = starAsRe.exec(clean)) !== null) {
    names.add(m[1]);
  }
  const plainStarReexport = /\bexport\s+\*\s+from\b/.test(clean);

  const declRe =
    /\bexport\s+(?:default\s+)?(?:async\s+)?(?:abstract\s+)?(?:function\*?|class|const|let|var|enum|interface|type|namespace)\s+([A-Za-z_$][\w$]*)/g;
  while ((m = declRe.exec(clean)) !== null) {
    names.add(m[1]);
  }

  if (/\bexport\s+default\b/.test(clean)) {
    names.add("default");
  }

  // export const { a, b: c } = ...
  const objDestructRe = /\bexport\s+(?:const|let|var)\s*\{([^}]*)\}\s*=/g;
  while ((m = objDestructRe.exec(clean)) !== null) {
    for (const part of m[1].split(",")) {
      const trimmed = part.trim().split("=")[0].trim();
      if (!trimmed) continue;
      const pieces = trimmed.split(":");
      const bound = (pieces.length > 1 ? pieces[1] : pieces[0]).trim();
      if (/^[A-Za-z_$][\w$]*$/.test(bound)) names.add(bound);
    }
  }

  // export { a, b as c } or export { a, b as c } from "./mod"
  const listRe = /\bexport\s+(?:type\s+)?\{([^}]*)\}/g;
  while ((m = listRe.exec(clean)) !== null) {
    for (const part of m[1].split(",")) {
      const cleaned = part.trim().replace(/^type\s+/, "").trim();
      if (!cleaned) continue;
      const asMatch = cleaned.match(/^([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)$/);
      if (asMatch) {
        names.add(asMatch[2]);
      } else if (/^[A-Za-z_$][\w$]*$/.test(cleaned)) {
        names.add(cleaned);
      }
    }
  }

  return {
    hasStarReexport: plainStarReexport,
    names,
  };
}

/**
 * Extracts runtime named imports from the `import ... from` clause immediately preceding a specifier literal.
 * Skips `import type { ... }` and individual `type Foo` specifiers to avoid type-only false positives.
 */
function extractNamedImportsBeforeSpecifier(code: string, specifierStart: number): string[] {
  const windowStart = Math.max(0, specifierStart - 600);
  const before = code.slice(windowStart, specifierStart);
  const importIdx = Math.max(before.lastIndexOf("import"), before.lastIndexOf(";"));
  if (importIdx === -1) return [];
  const clause = before.slice(importIdx);
  if (!/^import\b/.test(clause)) return [];
  if (/^import\s+type\b/.test(clause)) return [];

  const braceStart = clause.indexOf("{");
  const braceEnd = clause.lastIndexOf("}");
  if (braceStart === -1 || braceEnd === -1 || braceEnd < braceStart) return [];

  const fromIdx = clause.indexOf("from", braceEnd);
  if (fromIdx === -1) return [];

  const inner = stripCommentsForAnalysis(clause.slice(braceStart + 1, braceEnd));
  const imported: string[] = [];
  for (const part of inner.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (/^type\s+/.test(trimmed)) continue;
    const asMatch = trimmed.match(/^([A-Za-z_$][\w$]*)\s+as\s+[A-Za-z_$][\w$]*$/);
    const name = asMatch ? asMatch[1] : trimmed;
    if (/^[A-Za-z_$][\w$]*$/.test(name) && name !== "default") {
      imported.push(name);
    }
  }
  return imported;
}

function isExternalOrSpecialRef(raw: string): boolean {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(raw.trim());
}

function getHtmlAttr(tag: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + "`" + `]+))`, "i");
  const match = tag.match(re);
  if (!match) return null;
  return match[1] ?? match[2] ?? match[3] ?? "";
}

function extractJsonErrorLine(content: string, errMessage: string): number | undefined {
  const lineMatch = errMessage.match(/\bline\s+(\d+)/i);
  if (lineMatch) {
    const n = Number(lineMatch[1]);
    if (Number.isInteger(n) && n > 0) return n;
  }
  const posMatch = errMessage.match(/\bposition\s+(\d+)/i);
  if (posMatch) {
    const pos = Number(posMatch[1]);
    if (Number.isInteger(pos) && pos >= 0) {
      return getLineFromOffset(content, pos);
    }
  }
  return undefined;
}

/**
 * Pure, deterministic static code verifier for generated software, game, and script projects.
 * Validates JS/TS/JSX/TSX syntax via `esbuild.transform` (no code execution), JSON syntax via
 * `JSON.parse`, relative JS/TS module imports (including `.js -> .ts` and named exports), and
 * local HTML `<script src>` / `<link rel="stylesheet" href>` references.
 */
export async function verifyProjectCode(
  files: VerifiableFileInput[]
): Promise<CodeVerificationResult> {
  const textFiles = files.filter((f) => f.isText !== false && typeof f.content === "string");
  const fileMap = new Map<string, VerifiableFileInput>();
  for (const file of textFiles) {
    fileMap.set(normalizeProjectPath(file.path).toLowerCase(), file);
  }

  const exportCache = new Map<string, ExportInfo>();
  const getExports = (file: VerifiableFileInput): ExportInfo => {
    const key = file.path.toLowerCase();
    const cached = exportCache.get(key);
    if (cached) return cached;
    const info = extractExportedNames(file.content);
    exportCache.set(key, info);
    return info;
  };

  const findings: AuditFinding[] = [];
  const summary: TechnicalVerificationSummary = {
    filesChecked: 0,
    syntaxPassed: 0,
    syntaxFailed: 0,
    jsonChecked: 0,
    jsonFailed: 0,
    importsChecked: 0,
    brokenImports: 0,
    htmlLinksBroken: 0,
  };

  for (const file of textFiles) {
    const ext = getLowerExt(file.path);
    const loader = JS_TS_LOADER_BY_EXT[ext];

    if (loader) {
      summary.filesChecked += 1;
      try {
        await esbuild.transform(file.content, {
          loader,
          sourcefile: file.path,
          target: "es2022",
        });
        summary.syntaxPassed += 1;
      } catch (err) {
        summary.syntaxFailed += 1;
        const failure = err as {
          errors?: { text?: string; location?: { line?: number } | null }[];
          message?: string;
        };
        if (Array.isArray(failure?.errors) && failure.errors.length > 0) {
          for (const item of failure.errors.slice(0, MAX_ERRORS_PER_FILE)) {
            const line =
              typeof item.location?.line === "number" && item.location.line > 0
                ? item.location.line
                : undefined;
            findings.push({
              file: file.path,
              severity: "error",
              rule: "syntax_error",
              line,
              message: `Error de sintaxis (${loader.toUpperCase()}): ${item.text || "código inválido"}.`,
            });
          }
        } else {
          findings.push({
            file: file.path,
            severity: "error",
            rule: "syntax_error",
            message: `Error de sintaxis (${loader.toUpperCase()}): ${
              failure?.message || "no se pudo analizar el archivo."
            }`,
          });
        }
      }

      // Check relative JS/TS imports and named exports
      const specMatches = scanModuleSpecifierRanges(file.content);
      for (const match of specMatches) {
        const spec = match.specifier.trim();
        if (!spec || isExternalOrSpecialRef(spec)) continue;
        if (!spec.startsWith("./") && !spec.startsWith("../")) continue;

        summary.importsChecked += 1;
        const line = getLineFromOffset(file.content, match.start);
        const { file: target, escaped } = resolveCodeTarget(file.path, spec, fileMap);

        if (escaped) {
          summary.brokenImports += 1;
          findings.push({
            file: file.path,
            severity: "error",
            rule: "broken_import",
            line,
            message: `Import relativo fuera de la raíz del proyecto: "${spec}".`,
          });
          continue;
        }
        if (!target) {
          summary.brokenImports += 1;
          findings.push({
            file: file.path,
            severity: "error",
            rule: "broken_import",
            line,
            message: `Import relativo roto: "${spec}" no existe en el proyecto.`,
          });
          continue;
        }

        const targetExt = getLowerExt(target.path);
        if (!JS_TS_LOADER_BY_EXT[targetExt]) continue;

        const namedImports = extractNamedImportsBeforeSpecifier(file.content, match.start);
        if (namedImports.length === 0) continue;

        const exportsInfo = getExports(target);
        if (exportsInfo.hasStarReexport) continue;

        for (const importedName of namedImports) {
          if (!exportsInfo.names.has(importedName)) {
            summary.brokenImports += 1;
            findings.push({
              file: file.path,
              severity: "error",
              rule: "missing_named_export",
              line,
              message: `El import con nombre "${importedName}" no está exportado por "${target.path}".`,
            });
          }
        }
      }
      continue;
    }

    if (ext === ".json") {
      summary.filesChecked += 1;
      summary.jsonChecked += 1;
      try {
        JSON.parse(file.content);
      } catch (err) {
        summary.jsonFailed += 1;
        const msg = err instanceof Error ? err.message : "JSON no válido.";
        findings.push({
          file: file.path,
          severity: "error",
          rule: "invalid_json",
          line: extractJsonErrorLine(file.content, msg),
          message: `JSON inválido: ${msg}`,
        });
      }
      continue;
    }

    if (ext === ".html" || ext === ".htm") {
      summary.filesChecked += 1;
      const htmlTagRe =
        /(<!--[\s\S]*?-->)|(<script\b(?:"[^"]*"|'[^']*'|[^>"'])*>)|(<link\b(?:"[^"]*"|'[^']*'|[^>"'])*>)/gi;
      let match: RegExpExecArray | null;
      while ((match = htmlTagRe.exec(file.content)) !== null) {
        const [, comment, scriptOpen, linkTag] = match;
        if (comment) continue;

        let rawRef: string | null = null;
        let label = "recurso";

        if (scriptOpen) {
          rawRef = getHtmlAttr(scriptOpen, "src");
          label = "script";
        } else if (linkTag) {
          const rel = (getHtmlAttr(linkTag, "rel") ?? "").toLowerCase();
          if (!rel.split(/\s+/).includes("stylesheet")) continue;
          rawRef = getHtmlAttr(linkTag, "href");
          label = "hoja de estilo";
        }

        if (!rawRef) continue;
        const trimmed = rawRef.trim();
        if (!trimmed || isExternalOrSpecialRef(trimmed)) continue;

        const cleanRef = trimmed.split(/[?#]/)[0];
        if (!cleanRef) continue;

        const line = getLineFromOffset(file.content, match.index);
        const { path: resolved, escaped } = resolveRelativePath(file.path, cleanRef);
        if (escaped || !resolved || !fileMap.has(resolved.toLowerCase())) {
          summary.htmlLinksBroken += 1;
          findings.push({
            file: file.path,
            severity: "error",
            rule: "broken_html_link",
            line,
            message: `Enlace HTML local roto (${label}): "${trimmed}" no existe en el proyecto.`,
          });
        }
      }
    }
  }

  return { findings, summary };
}

/**
 * Merges static audit findings with esbuild/import/HTML verification findings without duplicating
 * identical errors on the same file and line.
 */
export function mergeAuditFindings(
  staticFindings: AuditFinding[],
  verificationFindings: AuditFinding[]
): AuditFinding[] {
  const verifiedJsonFiles = new Set<string>();
  const verifiedImportLocations = new Set<string>();
  const verifiedHtmlLinkLocations = new Set<string>();

  for (const vf of verificationFindings) {
    if (vf.rule === "invalid_json") {
      verifiedJsonFiles.add(vf.file);
    } else if (vf.rule === "broken_import" || vf.rule === "missing_named_export") {
      verifiedImportLocations.add(`${vf.file}:${vf.line ?? 0}`);
    } else if (vf.rule === "broken_html_link") {
      verifiedHtmlLinkLocations.add(`${vf.file}:${vf.line ?? 0}`);
    }
  }

  const filteredStatic = staticFindings.filter((sf) => {
    if (sf.rule === "json_syntax" && verifiedJsonFiles.has(sf.file)) return false;
    if (sf.rule === "broken_import" && verifiedImportLocations.has(`${sf.file}:${sf.line ?? 0}`)) {
      return false;
    }
    if (
      sf.rule === "broken_reference" &&
      verifiedHtmlLinkLocations.has(`${sf.file}:${sf.line ?? 0}`)
    ) {
      return false;
    }
    return true;
  });

  return [...verificationFindings, ...filteredStatic];
}
