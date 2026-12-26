import type { AuditFinding, FloorDefinition, UploadFilePayload } from "../types";

export const MAX_AGENTS = 12;
export const MAX_FILES = 200;
export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_PROJECT_BYTES = 100 * 1024 * 1024;
export const MAX_EDITABLE_TEXT_BYTES = 100 * 1024;
/** Allows saving edited assembled documents (e.g., documento.html / documento.md) larger than raw upload chunks. */
export const MAX_SAVED_TEXT_BYTES = 400 * 1024;
export const MAX_GOAL_CHARS = 5000;
export const MAX_PART_CHARS = 4500;
export const MAX_REVIEW_ROUNDS = 5;
export const MAX_REVIEW_PREVIEW_CHARS = 8000;
export const MAX_REVIEW_PAGE_SIZE = 20;

export const IGNORED_FOLDER_NAMES = new Set([
  ".git",
  ".hg",
  ".svn",
  ".venv",
  "venv",
  "env",
  "node_modules",
  "__pycache__",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  "dist",
  "build",
  "target",
  ".next",
]);

const WINDOWS_RESERVED = new Set([
  "con",
  "prn",
  "aux",
  "nul",
  ...Array.from({ length: 9 }, (_, i) => `com${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `lpt${i + 1}`),
]);

export const FLOOR_DEFINITIONS: FloorDefinition[] = [
  { id: 6, name: "Calidad y entrega", subtitle: "Auditoría · ZIP", stageId: "quality" },
  { id: 5, name: "Integración", subtitle: "Contratos · módulos · deps" },
  { id: 4, name: "Servicios y APIs", subtitle: "Lógica · datos · rutas" },
  { id: 3, name: "Taller de desarrollo", subtitle: "Implementación paralela", stageId: "development" },
  { id: 2, name: "Diseño de producto", subtitle: "Interfaz · flujos · UX" },
  { id: 1, name: "Planificación", subtitle: "Arquitectura · alcance", stageId: "architecture" },
];

export const AGENT_ROLES: { id: string; name: string; role: string; floor: number }[] = [
  { id: "agent-1", name: "Agente 1", role: "Arquitecto principal", floor: 1 },
  { id: "agent-2", name: "Agente 2", role: "Analista de requisitos", floor: 1 },
  { id: "agent-3", name: "Agente 3", role: "Especialista UX/UI", floor: 2 },
  { id: "agent-4", name: "Agente 4", role: "Maquetador de vistas", floor: 2 },
  { id: "agent-5", name: "Agente 5", role: "Ingeniero de código A", floor: 3 },
  { id: "agent-6", name: "Agente 6", role: "Ingeniero de código B", floor: 3 },
  { id: "agent-7", name: "Agente 7", role: "Arquitecto de APIs", floor: 4 },
  { id: "agent-8", name: "Agente 8", role: "Especialista en datos", floor: 4 },
  { id: "agent-9", name: "Agente 9", role: "Integrador de módulos", floor: 5 },
  { id: "agent-10", name: "Agente 10", role: "Gestor de dependencias", floor: 5 },
  { id: "agent-11", name: "Agente 11", role: "Auditor de calidad", floor: 6 },
  { id: "agent-12", name: "Agente 12", role: "Revisor de seguridad", floor: 6 },
];

export function shouldIgnorePath(rawPath: string): boolean {
  const normalized = rawPath.replace(/\\/g, "/");
  return normalized
    .split("/")
    .some((part) => IGNORED_FOLDER_NAMES.has(part.toLowerCase()));
}

export function validateUploadPath(
  filename: string
): { ok: true; path: string } | { ok: false; error: string } {
  const normalized = filename.replace(/\\/g, "/").trim();
  if (!normalized) {
    return { ok: false, error: "La ruta del archivo está vacía." };
  }
  if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    return { ok: false, error: `No se permiten rutas absolutas: ${filename}` };
  }
  for (let i = 0; i < normalized.length; i++) {
    if (normalized.charCodeAt(i) < 32) {
      return { ok: false, error: `Caracteres de control no permitidos en: ${filename}` };
    }
  }
  const parts = normalized.split("/");
  for (const part of parts) {
    if (part === "" || part === "." || part === "..") {
      return { ok: false, error: `Segmento de ruta no válido: ${filename}` };
    }
    if (/[<>:"|?*]/.test(part)) {
      return { ok: false, error: `Caracteres reservados en ruta: ${filename}` };
    }
    if (part.endsWith(" ") || part.endsWith(".")) {
      return { ok: false, error: `Nombre de archivo termina en espacio o punto: ${filename}` };
    }
    const stem = part.split(".")[0].toLowerCase();
    if (WINDOWS_RESERVED.has(stem)) {
      return { ok: false, error: `Nombre reservado del sistema: ${filename}` };
    }
  }
  const baseName = parts[parts.length - 1].toLowerCase();
  if (
    baseName.startsWith(".env") ||
    baseName === "id_rsa" ||
    baseName === "id_ed25519" ||
    /\.(pem|key|p12|pfx|kdbx)$/.test(baseName)
  ) {
    return { ok: false, error: `No se permite subir archivos de credenciales: ${filename}` };
  }
  return { ok: true, path: parts.join("/") };
}

export function findPathConflicts(paths: string[]): string | null {
  const seen = new Set<string>();
  for (const raw of paths) {
    const key = raw.toLowerCase();
    if (seen.has(key)) {
      return `Archivo duplicado: ${raw}`;
    }
    seen.add(key);
  }
  for (const key of seen) {
    const segments = key.split("/");
    for (let i = 1; i < segments.length; i++) {
      const prefix = segments.slice(0, i).join("/");
      if (seen.has(prefix)) {
        return `Conflicto de rutas: "${prefix}" no puede ser archivo y carpeta a la vez.`;
      }
    }
  }
  return null;
}

export function validateUploadBatch(
  goal: string,
  files: Pick<UploadFilePayload, "path" | "size">[]
): { ok: true } | { ok: false; error: string } {
  const cleanGoal = goal.trim();
  if (!cleanGoal) {
    return { ok: false, error: "Describe el objetivo del proyecto antes de comenzar." };
  }
  if (cleanGoal.length > MAX_GOAL_CHARS) {
    return {
      ok: false,
      error: `El objetivo no puede superar ${MAX_GOAL_CHARS.toLocaleString("es-ES")} caracteres.`,
    };
  }
  if (files.length > MAX_FILES) {
    return { ok: false, error: `El límite es de ${MAX_FILES} archivos por proyecto.` };
  }
  let total = 0;
  const validatedPaths: string[] = [];
  for (const file of files) {
    const check = validateUploadPath(file.path);
    if (!check.ok) return check;
    if (file.size > MAX_FILE_BYTES) {
      return {
        ok: false,
        error: `${check.path} supera el límite de 20 MB por archivo.`,
      };
    }
    total += file.size;
    if (total > MAX_PROJECT_BYTES) {
      return {
        ok: false,
        error: "El tamaño total de los archivos supera el límite de 100 MB.",
      };
    }
    validatedPaths.push(check.path);
  }
  const conflict = findPathConflicts(validatedPaths);
  if (conflict) return { ok: false, error: conflict };
  return { ok: true };
}

export interface TextChunk {
  lineStart: number;
  lineEnd: number;
  charStart: number;
  charEnd: number;
  content: string;
  before: string;
  after: string;
}

const BOUNDARY_PATTERN =
  /^\s*(export\s+)?(async\s+)?(function|class|interface|type|const\s+\w+\s*=\s*(async\s*)?\(|def\s+|class\s+|pub\s+(fn|struct|enum)|fn\s+|package\s+)/;

/**
 * Smart boundary-aware code splitter.
 * Unlike fixed-character slicing, prefers breaking at blank lines or
 * top-level declaration headers so parallel agents edit coherent blocks.
 */
export function splitTextSmart(content: string, maxPartChars = MAX_PART_CHARS): TextChunk[] {
  if (!content) {
    return [
      {
        lineStart: 1,
        lineEnd: 1,
        charStart: 1,
        charEnd: 0,
        content: "",
        before: "",
        after: "",
      },
    ];
  }

  const lines = content.match(/[^\n]*\n|[^\n]+$/g) ?? [content];
  if (content.length <= maxPartChars || lines.length <= 2) {
    return [
      {
        lineStart: 1,
        lineEnd: lines.length,
        charStart: 1,
        charEnd: content.length,
        content,
        before: "",
        after: "",
      },
    ];
  }

  const offsets: number[] = [0];
  for (const line of lines) {
    offsets.push(offsets[offsets.length - 1] + line.length);
  }

  const targetParts = Math.min(
    MAX_AGENTS,
    Math.max(1, Math.ceil(content.length / maxPartChars))
  );
  if (targetParts === 1) {
    return [
      {
        lineStart: 1,
        lineEnd: lines.length,
        charStart: 1,
        charEnd: content.length,
        content,
        before: "",
        after: "",
      },
    ];
  }

  const idealChars = content.length / targetParts;
  const breakIndices: number[] = [0];

  for (let p = 1; p < targetParts; p++) {
    const prevBreak = breakIndices[breakIndices.length - 1];
    const remainingParts = targetParts - p;
    const minLine = prevBreak + 1;
    const maxLine = lines.length - remainingParts;
    if (minLine > maxLine) break;

    const targetChar = p * idealChars;
    let bestLine = minLine;
    let bestScore = Number.POSITIVE_INFINITY;

    for (let i = minLine; i <= maxLine; i++) {
      const dist = Math.abs(offsets[i] - targetChar);
      const isBlank = lines[i - 1].trim() === "";
      const isDecl = BOUNDARY_PATTERN.test(lines[i]);
      const isClosing = /^\s*[}\])];?\s*$/.test(lines[i - 1]);
      const bonus = isDecl ? -600 : isBlank ? -450 : isClosing ? -300 : 0;
      const score = dist + bonus;
      if (score < bestScore) {
        bestScore = score;
        bestLine = i;
      }
    }
    breakIndices.push(bestLine);
  }
  breakIndices.push(lines.length);

  const chunks: TextChunk[] = [];
  for (let i = 0; i < breakIndices.length - 1; i++) {
    const startLine = breakIndices[i];
    const endLine = breakIndices[i + 1];
    const startChar = offsets[startLine];
    const endChar = offsets[endLine];
    chunks.push({
      lineStart: startLine + 1,
      lineEnd: endLine,
      charStart: startChar + 1,
      charEnd: endChar,
      content: content.slice(startChar, endChar),
      before: content.slice(Math.max(0, startChar - 400), startChar),
      after: content.slice(endChar, Math.min(content.length, endChar + 400)),
    });
  }
  return chunks;
}

export function unwrapCodeFence(text: string): string {
  const trimmed = text.trim();
  const match = trimmed.match(/^```[^\r\n]*\r?\n([\s\S]*?)\r?\n```$/);
  return match ? match[1] : text;
}

const REGEX_PRECEDING_KEYWORDS = new Set([
  "return",
  "case",
  "throw",
  "in",
  "of",
  "typeof",
  "void",
  "delete",
  "await",
  "yield",
  "new",
  "instanceof",
  "else",
  "do",
]);

function checkDelimiters(code: string, options: { allowRegex?: boolean } = {}): AuditFinding[] {
  const allowRegex = options.allowRegex ?? true;
  const findings: AuditFinding[] = [];
  const stack: { ch: string; line: number }[] = [];
  const modeStack: ("template" | { braceDepth: number })[] = [];
  const pairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;
  let inRegex = false;
  let inRegexCharClass = false;
  let canStartRegex = true;
  let line = 1;

  const isEscaped = (idx: number): boolean => {
    let count = 0;
    for (let k = idx - 1; k >= 0 && code[k] === "\\"; k--) count++;
    return count % 2 === 1;
  };

  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    const next = code[i + 1];

    if (ch === "\n") {
      line++;
      inLineComment = false;
      if (inRegex && !inRegexCharClass) {
        inRegex = false;
        canStartRegex = true;
      }
      continue;
    }
    if (inLineComment) continue;
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inRegex) {
      if (isEscaped(i)) continue;
      if (ch === "[") {
        inRegexCharClass = true;
      } else if (ch === "]") {
        inRegexCharClass = false;
      } else if (ch === "/" && !inRegexCharClass) {
        inRegex = false;
        canStartRegex = false;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "'" && !isEscaped(i)) {
        inSingle = false;
        canStartRegex = false;
      }
      continue;
    }
    if (inDouble) {
      if (ch === '"' && !isEscaped(i)) {
        inDouble = false;
        canStartRegex = false;
      }
      continue;
    }

    const inTemplate = modeStack[modeStack.length - 1] === "template";
    if (inTemplate) {
      if (ch === "`" && !isEscaped(i)) {
        modeStack.pop();
        canStartRegex = false;
      } else if (ch === "$" && next === "{" && !isEscaped(i)) {
        modeStack.push({ braceDepth: stack.length });
        stack.push({ ch: "{", line });
        canStartRegex = true;
        i++;
      }
      continue;
    }

    if (ch === "/" && next === "/") {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === "/" && allowRegex && canStartRegex) {
      inRegex = true;
      inRegexCharClass = false;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === "`") {
      modeStack.push("template");
      continue;
    }

    if (/[A-Za-z_$]/.test(ch)) {
      let end = i + 1;
      while (end < code.length && /[A-Za-z0-9_$]/.test(code[end])) end++;
      const word = code.slice(i, end);
      canStartRegex = REGEX_PRECEDING_KEYWORDS.has(word);
      i = end - 1;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      let end = i + 1;
      while (end < code.length && /[0-9._a-fA-FxXoObBn]/.test(code[end])) end++;
      canStartRegex = false;
      i = end - 1;
      continue;
    }
    if (ch === "(" || ch === "[" || ch === "{") {
      stack.push({ ch, line });
      canStartRegex = true;
    } else if (ch === ")" || ch === "]" || ch === "}") {
      const expected = pairs[ch];
      const top = stack.pop();
      if (!top || top.ch !== expected) {
        findings.push({
          file: "",
          severity: "error",
          rule: "balance",
          message: `Delimitador "${ch}" sin apertura coincidente.`,
          line,
        });
        return findings;
      }
      const topMode = modeStack[modeStack.length - 1];
      if (ch === "}" && topMode && topMode !== "template" && topMode.braceDepth === stack.length) {
        modeStack.pop();
        canStartRegex = true;
      } else {
        canStartRegex = false;
      }
    } else if (/[=,;:!?&|~+\-*%^<>]/.test(ch)) {
      canStartRegex = true;
    }
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    findings.push({
      file: "",
      severity: "error",
      rule: "balance",
      message: `Delimitador "${unclosed.ch}" sin cerrar.`,
      line: unclosed.line,
    });
  }
  return findings;
}

const VOID_HTML_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const CHECKED_HTML_TAGS = new Set([
  "html",
  "head",
  "body",
  "title",
  "script",
  "style",
  "div",
  "section",
  "article",
  "main",
  "header",
  "footer",
  "nav",
  "aside",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "td",
  "th",
  "ul",
  "ol",
  "li",
  "form",
  "fieldset",
  "select",
  "button",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "pre",
  "blockquote",
  "figure",
  "figcaption",
  "dialog",
]);

function countLineAt(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function checkHtmlTags(html: string, filePath: string): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const stack: { tag: string; line: number }[] = [];
  let i = 0;

  while (i < html.length) {
    if (html.startsWith("<!--", i)) {
      const endComment = html.indexOf("-->", i + 4);
      if (endComment === -1) break;
      i = endComment + 3;
      continue;
    }

    const lt = html.indexOf("<", i);
    if (lt === -1) break;
    if (html.startsWith("<!--", lt)) {
      const endComment = html.indexOf("-->", lt + 4);
      if (endComment === -1) break;
      i = endComment + 3;
      continue;
    }
    if (html.startsWith("<!", lt) || html.startsWith("<?", lt)) {
      const gt = html.indexOf(">", lt + 2);
      i = gt === -1 ? html.length : gt + 1;
      continue;
    }

    // Parse tag end respecting quoted attributes
    let gt = lt + 1;
    let quote: string | null = null;
    while (gt < html.length) {
      const c = html[gt];
      if (quote) {
        if (c === quote) quote = null;
      } else if (c === '"' || c === "'") {
        quote = c;
      } else if (c === ">") {
        break;
      }
      gt++;
    }
    if (gt >= html.length) break;

    const rawTag = html.slice(lt + 1, gt).trim();
    const isClosing = rawTag.startsWith("/");
    const nameMatch = rawTag.match(/^\/?\s*([A-Za-z][A-Za-z0-9-]*)/);
    if (!nameMatch) {
      i = gt + 1;
      continue;
    }
    const tagName = nameMatch[1].toLowerCase();
    const selfClosing = !isClosing && rawTag.endsWith("/");
    const line = countLineAt(html, lt);

    // Raw text tags (<script> / <style>) skip inner markup until matching closing tag
    if (!isClosing && !selfClosing && (tagName === "script" || tagName === "style")) {
      const closeRe = new RegExp(`</${tagName}\\s*>`, "ig");
      closeRe.lastIndex = gt + 1;
      const closeMatch = closeRe.exec(html);
      if (!closeMatch) {
        findings.push({
          file: filePath,
          severity: "error",
          rule: "html_tag_balance",
          message: `Etiqueta <${tagName}> sin cerrar.`,
          line,
        });
        return findings;
      }
      i = closeMatch.index + closeMatch[0].length;
      continue;
    }

    if (CHECKED_HTML_TAGS.has(tagName) && !VOID_HTML_TAGS.has(tagName) && !selfClosing) {
      if (!isClosing) {
        stack.push({ tag: tagName, line });
      } else {
        const lastIdx = stack.length - 1;
        if (lastIdx < 0 || stack[lastIdx].tag !== tagName) {
          findings.push({
            file: filePath,
            severity: "error",
            rule: "html_tag_balance",
            message: `Etiqueta de cierre </${tagName}> sin apertura coincidente.`,
            line,
          });
          return findings;
        }
        stack.pop();
      }
    }

    i = gt + 1;
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    findings.push({
      file: filePath,
      severity: "error",
      rule: "html_tag_balance",
      message: `Etiqueta <${unclosed.tag}> sin cerrar.`,
      line: unclosed.line,
    });
  }
  return findings;
}

function slugifyForAnchor(raw: string): string {
  const cleaned = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[*`]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
  return cleaned || "seccion";
}

function resolveProjectRelativePath(fromPath: string, rawRef: string): string | null {
  const cleanRef = rawRef.trim().split(/[?#]/)[0].replace(/\\/g, "/");
  if (!cleanRef || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(cleanRef)) return null;
  if (cleanRef.startsWith("/") || /^[A-Za-z]:/.test(cleanRef)) return null;
  const fromNorm = fromPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const dirParts = fromNorm.includes("/") ? fromNorm.split("/").slice(0, -1) : [];
  const resolved: string[] = [...dirParts];
  for (const seg of cleanRef.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (resolved.length === 0) return null;
      resolved.pop();
    } else {
      resolved.push(seg);
    }
  }
  return resolved.length > 0 ? resolved.join("/") : null;
}

function hasResolvedImportTarget(target: string, fileKeys: Set<string>): boolean {
  const lower = target.toLowerCase();
  if (fileKeys.has(lower)) return true;
  const extensions = [".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".css"];
  for (const ext of extensions) {
    if (fileKeys.has(`${lower}${ext}`)) return true;
    if (fileKeys.has(`${lower}/index${ext}`)) return true;
  }
  // Support TypeScript ESM imports written with .js/.jsx pointing to .ts/.tsx
  if (lower.endsWith(".js")) {
    const stem = lower.slice(0, -3);
    if (fileKeys.has(`${stem}.ts`) || fileKeys.has(`${stem}.tsx`)) return true;
  }
  if (lower.endsWith(".jsx")) {
    const stem = lower.slice(0, -4);
    if (fileKeys.has(`${stem}.tsx`) || fileKeys.has(`${stem}.ts`)) return true;
  }
  return false;
}

function stripJsComments(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");
}

function checkCrossFileReferences(
  files: { path: string; content: string; isText: boolean }[]
): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const fileKeys = new Set(files.map((f) => f.path.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase()));

  for (const file of files) {
    if (!file.isText) continue;
    const lower = file.path.toLowerCase();

    if (/\.html?$/.test(lower)) {
      const noComments = file.content.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));
      const ids = new Set<string>();
      for (const m of noComments.matchAll(/\b(?:id|name)\s*=\s*(?:"([^"]+)"|'([^']+)')/gi)) {
        const val = (m[1] ?? m[2] ?? "").trim();
        if (val) ids.add(val);
      }

      // Local <link rel="stylesheet" href="...">
      for (const m of noComments.matchAll(/<link\b[^>]*>/gi)) {
        const tag = m[0];
        const relMatch = tag.match(/\brel\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const rel = (relMatch?.[1] ?? relMatch?.[2] ?? relMatch?.[3] ?? "").toLowerCase();
        if (!rel.split(/\s+/).includes("stylesheet")) continue;
        const hrefMatch = tag.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? "").trim();
        if (!href || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href)) continue;
        const resolved = resolveProjectRelativePath(file.path, href);
        if (!resolved || !fileKeys.has(resolved.toLowerCase())) {
          findings.push({
            file: file.path,
            severity: "error",
            rule: "broken_reference",
            message: `Hoja de estilo referenciada no encontrada: "${href}".`,
            line: countLineAt(noComments, m.index ?? 0),
          });
        }
      }

      // Local <script src="...">
      for (const m of noComments.matchAll(/<script\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
        const src = (m[1] ?? m[2] ?? m[3] ?? "").trim();
        if (!src || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(src)) continue;
        const resolved = resolveProjectRelativePath(file.path, src);
        if (!resolved || !fileKeys.has(resolved.toLowerCase())) {
          findings.push({
            file: file.path,
            severity: "error",
            rule: "broken_reference",
            message: `Script referenciado no encontrado: "${src}".`,
            line: countLineAt(noComments, m.index ?? 0),
          });
        }
      }

      // Internal #anchor links in HTML
      for (const m of noComments.matchAll(/\bhref\s*=\s*(?:"#([^"]+)"|'#([^']+)')/gi)) {
        const target = (m[1] ?? m[2] ?? "").trim();
        if (target && !ids.has(target)) {
          findings.push({
            file: file.path,
            severity: "error",
            rule: "broken_anchor",
            message: `Ancla interna sin destino: "#${target}".`,
            line: countLineAt(noComments, m.index ?? 0),
          });
        }
      }
    }

    if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(lower)) {
      const cleaned = stripJsComments(file.content);
      const importPatterns = [
        /\b(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["'](\.[^"']+)["']/g,
        /\bimport\s*\(\s*["'](\.[^"']+)["']\s*\)/g,
      ];
      const seenImports = new Set<string>();
      for (const re of importPatterns) {
        for (const m of cleaned.matchAll(re)) {
          const spec = m[1];
          const key = `${spec}:${m.index ?? 0}`;
          if (seenImports.has(key)) continue;
          seenImports.add(key);
          const resolved = resolveProjectRelativePath(file.path, spec);
          if (!resolved || !hasResolvedImportTarget(resolved, fileKeys)) {
            findings.push({
              file: file.path,
              severity: "error",
              rule: "broken_import",
              message: `Import relativo no encontrado: "${spec}".`,
              line: countLineAt(cleaned, m.index ?? 0),
            });
          }
        }
      }
    }

    if (lower.endsWith(".md")) {
      const lines = file.content.replace(/\r\n/g, "\n").split("\n");
      const slugs = new Set<string>();
      const used = new Map<string, number>();
      let inFence = false;
      for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (/^```/.test(trimmed)) {
          inFence = !inFence;
          continue;
        }
        if (inFence) continue;
        const h = trimmed.match(/^#{1,6}\s+(.+)$/);
        if (h) {
          const base = slugifyForAnchor(h[1]);
          const count = used.get(base) ?? 0;
          used.set(base, count + 1);
          slugs.add(count === 0 ? base : `${base}-${count + 1}`);
        }
      }
      inFence = false;
      lines.forEach((rawLine, idx) => {
        const trimmed = rawLine.trim();
        if (/^```/.test(trimmed)) {
          inFence = !inFence;
          return;
        }
        if (inFence) return;
        for (const m of rawLine.matchAll(/\[[^\]]+\]\(#([^)\s]+)\)/g)) {
          const target = m[1].trim();
          if (target && !slugs.has(target) && !slugs.has(slugifyForAnchor(target))) {
            findings.push({
              file: file.path,
              severity: "error",
              rule: "broken_anchor",
              message: `Enlace interno roto en Markdown: "#${target}".`,
              line: idx + 1,
            });
          }
        }
      });
    }
  }

  return findings;
}

const SECRET_PATTERNS: { label: string; regex: RegExp }[] = [
  { label: "Clave Google API expuesta", regex: /AIza[0-9A-Za-z_-]{20,}/ },
  { label: "Token API privado expuesto", regex: /\b(sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,})\b/ },
  { label: "Clave privada incrustada", regex: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

export function runStaticAudit(files: { path: string; content: string; isText: boolean }[]): AuditFinding[] {
  const findings: AuditFinding[] = [];

  for (const file of files) {
    if (!file.isText) continue;
    const lower = file.path.toLowerCase();

    if (!file.content.trim()) {
      findings.push({
        file: file.path,
        severity: "error",
        rule: "empty_file",
        message: "El archivo generado está vacío.",
      });
      continue;
    }

    if (lower.endsWith(".json")) {
      try {
        JSON.parse(file.content);
      } catch (err) {
        findings.push({
          file: file.path,
          severity: "error",
          rule: "json_syntax",
          message: `JSON no válido: ${err instanceof Error ? err.message : "error de sintaxis"}`,
        });
      }
    }

    if (/\.(ts|tsx|js|jsx|mjs|cjs|css|scss|java|go|rs)$/.test(lower)) {
      const delimErrors = checkDelimiters(file.content, {
        allowRegex: !/\.(css|scss)$/.test(lower),
      });
      for (const d of delimErrors) {
        findings.push({ ...d, file: file.path });
      }
    }

    if (/\.html?$/.test(lower)) {
      findings.push(...checkHtmlTags(file.content, file.path));
    }

    const isDocFile = /\.(md|html?|txt)$/.test(lower);
    const lines = file.content.split(/\r?\n/);
    let inFence = false;
    lines.forEach((text, index) => {
      if (lower.endsWith(".md") && /^```/.test(text.trim())) {
        inFence = !inFence;
        return;
      }
      for (const pattern of SECRET_PATTERNS) {
        if (pattern.regex.test(text)) {
          findings.push({
            file: file.path,
            severity: "error",
            rule: "secret_leak",
            message: pattern.label,
            line: index + 1,
          });
        }
      }
      if (isDocFile && !inFence) {
        if (/\blorem ipsum\b/i.test(text) || /\bXXX\b/.test(text)) {
          findings.push({
            file: file.path,
            severity: "error",
            rule: "editorial_placeholder",
            message: "Contiene texto residual sin redactar (Lorem ipsum / XXX).",
            line: index + 1,
          });
        }
        if (/\[dato pendiente(?:\s+de\s+confirmar)?\]/i.test(text)) {
          findings.push({
            file: file.path,
            severity: "info",
            rule: "pending_fact",
            message: "Contiene marca informativa [dato pendiente] para revisión del usuario.",
            line: index + 1,
          });
        }
      } else if (/\b(TODO|FIXME|PLACEHOLDER)\b/.test(text) && !lower.endsWith(".md")) {
        findings.push({
          file: file.path,
          severity: "info",
          rule: "pending_marker",
          message: "Contiene marcador pendiente (TODO/FIXME/PLACEHOLDER).",
          line: index + 1,
        });
      }
    });
  }

  findings.push(...checkCrossFileReferences(files));

  return findings;
}

export function sanitizeArchiveEntries<T extends { path: string }>(
  entries: T[]
): { valid: { entry: T; path: string }[]; skipped: string[] } {
  const valid: { entry: T; path: string }[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();

  for (const entry of entries) {
    const check = validateUploadPath(entry.path);
    if (!check.ok) {
      skipped.push(entry.path);
      continue;
    }
    const key = check.path.toLowerCase();
    if (seen.has(key)) {
      skipped.push(entry.path);
      continue;
    }
    seen.add(key);
    valid.push({ entry, path: check.path });
  }

  return { valid, skipped };
}

export interface DiffLine {
  type: "context" | "added" | "removed";
  oldLine: number | null;
  newLine: number | null;
  text: string;
}

export function computeLineDiff(before: string, after: string): DiffLine[] {
  const a = before === "" ? [] : before.split(/\r?\n/);
  const b = after === "" ? [] : after.split(/\r?\n/);

  if (a.length > 500 || b.length > 500) {
    // Fast bounded fallback for very large files
    return [
      ...a.slice(0, 60).map((text, idx) => ({ type: "removed" as const, oldLine: idx + 1, newLine: null, text })),
      ...b.slice(0, 60).map((text, idx) => ({ type: "added" as const, oldLine: null, newLine: idx + 1, text })),
    ];
  }

  const m = a.length;
  const n = b.length;
  const dp: Uint16Array[] = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ type: "context", oldLine: i + 1, newLine: j + 1, text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      out.push({ type: "removed", oldLine: i + 1, newLine: null, text: a[i] });
      i++;
    } else {
      out.push({ type: "added", oldLine: null, newLine: j + 1, text: b[j] });
      j++;
    }
  }
  while (i < m) {
    out.push({ type: "removed", oldLine: i + 1, newLine: null, text: a[i] });
    i++;
  }
  while (j < n) {
    out.push({ type: "added", oldLine: null, newLine: j + 1, text: b[j] });
    j++;
  }
  return out;
}

export function formatBytes(bytes = 0): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getFileLanguage(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    ts: "TypeScript",
    tsx: "TypeScript JSX",
    js: "JavaScript",
    jsx: "JavaScript JSX",
    py: "Python",
    json: "JSON",
    md: "Markdown",
    html: "HTML",
    css: "CSS",
    scss: "SCSS",
    sql: "SQL",
    yml: "YAML",
    yaml: "YAML",
    sh: "Shell",
    go: "Go",
    rs: "Rust",
    java: "Java",
    xml: "XML",
    txt: "Texto",
  };
  return map[ext] ?? (ext ? ext.toUpperCase() : "Texto");
}

export function isProbablyTextFile(name: string, mimeType = ""): boolean {
  const lowerMime = mimeType.toLowerCase();
  if (
    lowerMime.startsWith("image/") ||
    lowerMime.startsWith("audio/") ||
    lowerMime.startsWith("video/") ||
    lowerMime === "application/pdf" ||
    lowerMime === "application/zip" ||
    lowerMime === "application/x-zip-compressed"
  ) {
    return false;
  }
  const lower = name.toLowerCase();
  if (
    /\.(png|jpe?g|gif|webp|ico|bmp|mp3|mp4|wav|mov|pdf|zip|gz|tar|7z|woff2?|ttf|otf|eot|exe|dll|so|dylib|bin)$/.test(
      lower
    )
  ) {
    return false;
  }
  return true;
}

/**
 * Safely extracts a JSON array even if wrapped in prose or Markdown fences.
 */
export function extractJsonArray(raw: string): unknown[] | null {
  const unwrapped = unwrapCodeFence(raw).trim();
  try {
    const parsed = JSON.parse(unwrapped);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // Fallback to bracket extraction
  }
  const start = unwrapped.indexOf("[");
  const end = unwrapped.lastIndexOf("]");
  if (start === -1 || end <= start) return null;
  try {
    const slice = JSON.parse(unwrapped.slice(start, end + 1));
    return Array.isArray(slice) ? slice : null;
  } catch {
    return null;
  }
}

/**
 * Safely extracts a JSON object even if wrapped in prose or Markdown fences.
 */
export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const unwrapped = unwrapCodeFence(raw).trim();
  try {
    const parsed = JSON.parse(unwrapped);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fallback to brace extraction
  }
  const start = unwrapped.indexOf("{");
  const end = unwrapped.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const slice = JSON.parse(unwrapped.slice(start, end + 1));
    if (slice && typeof slice === "object" && !Array.isArray(slice)) {
      return slice as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

export function getRepairableErrors(findings: AuditFinding[]): AuditFinding[] {
  return findings.filter((f) => f.severity === "error");
}

/**
 * Returns 1-indexed line numbers where adjacent fragments meet when concatenated.
 */
export function getPartSeamLines(partContents: string[]): number[] {
  if (partContents.length <= 1) return [];
  const seams: number[] = [];
  let lineCursor = 1;
  for (let i = 0; i < partContents.length - 1; i++) {
    const breaks = partContents[i].match(/\r?\n/g);
    lineCursor += breaks ? breaks.length : 0;
    if (seams[seams.length - 1] !== lineCursor) {
      seams.push(lineCursor);
    }
  }
  return seams;
}

export function isStructuralSeamRule(rule: string): boolean {
  return rule === "balance" || rule === "html_tag_balance";
}

/**
 * Identifies structural delimiter/brace/HTML-tag errors potentially caused by joining fragments.
 */
export function findSeamAuditErrors(
  findings: AuditFinding[],
  seamLines: number[],
  tolerance = 6
): AuditFinding[] {
  if (seamLines.length === 0) return [];
  const firstSeam = seamLines[0];
  return findings.filter((f) => {
    if (f.severity !== "error" || !isStructuralSeamRule(f.rule)) return false;
    if (typeof f.line !== "number") return true;
    return (
      f.line >= firstSeam ||
      seamLines.some((seam) => Math.abs(f.line! - seam) <= tolerance)
    );
  });
}

const ENTRY_POINT_RE =
  /(?:^|\/)(index|main|app|server|cli|mod|entry)\.(ts|tsx|js|jsx|mjs|cjs|py|go|rs)$/i;
const ROUTE_OR_API_RE =
  /(?:^|\/|[_-])(routes?|api|controllers?|services?|endpoints?|handlers?|schema|models?|sql)(?:[./_-]|$)|\.sql$/i;
const ROUTE_CONTENT_RE =
  /\b(?:app|router)\.(?:get|post|put|patch|delete)\s*\(|fetch\s*\(\s*["'`]\/api\//i;

/**
 * Builds a prioritized audit digest capped at maxChars (default 14000),
 * favoring files with errors/warnings, index.html, entry points, and routes/APIs.
 */
export function buildQualityAuditDigest(
  files: { path: string; content: string; isText: boolean }[],
  findings: AuditFinding[],
  maxChars = 14000
): string {
  const errorCountByPath = new Map<string, number>();
  const warnCountByPath = new Map<string, number>();
  for (const f of findings) {
    if (f.severity === "error") {
      errorCountByPath.set(f.file, (errorCountByPath.get(f.file) ?? 0) + 1);
    } else {
      warnCountByPath.set(f.file, (warnCountByPath.get(f.file) ?? 0) + 1);
    }
  }

  const ranked = files
    .filter((f) => f.isText)
    .map((file, idx) => {
      const errors = errorCountByPath.get(file.path) ?? 0;
      const warnings = warnCountByPath.get(file.path) ?? 0;
      const lower = file.path.toLowerCase();
      const base = lower.split("/").pop() ?? lower;

      let tier = 5;
      let tag = "archivo";
      if (errors > 0) {
        tier = 0;
        tag = `${errors} error(es)`;
      } else if (warnings > 0) {
        tier = 1;
        tag = `${warnings} aviso(s)`;
      } else if (base === "index.html") {
        tier = 2;
        tag = "entrada HTML";
      } else if (ENTRY_POINT_RE.test(lower)) {
        tier = 3;
        tag = "punto de entrada";
      } else if (ROUTE_OR_API_RE.test(lower) || ROUTE_CONTENT_RE.test(file.content)) {
        tier = 4;
        tag = "ruta/API";
      }

      return { file, idx, tier, errors, warnings, tag };
    })
    .sort((a, b) => {
      if (a.tier !== b.tier) return a.tier - b.tier;
      if (a.errors !== b.errors) return b.errors - a.errors;
      if (a.warnings !== b.warnings) return b.warnings - a.warnings;
      return a.idx - b.idx;
    });

  const sections: string[] = [];
  let usedChars = 0;
  const separator = "\n\n";
  const truncationNote = "\n...[recortado]";

  for (const item of ranked) {
    const sepCost = sections.length > 0 ? separator.length : 0;
    const remaining = maxChars - usedChars - sepCost;
    if (remaining < 80) break;

    const header = `### ${item.file.path} [${item.tag}]\n`;
    if (remaining <= header.length + 24) break;

    const tierCap =
      item.tier === 0
        ? 4000
        : item.tier === 1
          ? 2800
          : item.tier <= 4
            ? 2600
            : 1600;
    const budgetForBody = Math.min(tierCap, remaining - header.length);
    let body = item.file.content;
    if (body.length > budgetForBody) {
      const sliceLen = Math.max(0, budgetForBody - truncationNote.length);
      body = body.slice(0, sliceLen) + (sliceLen > 0 ? truncationNote : "");
    }

    const section = header + body;
    if (usedChars + sepCost + section.length > maxChars) break;
    sections.push(section);
    usedChars += sepCost + section.length;
  }

  return sections.join(separator);
}

export function resolveElevatorFloor(
  activeFloors: number[],
  fallbackStage?: "architecture" | "development" | "quality" | null
): number {
  if (activeFloors.length > 0) {
    return Math.max(1, Math.min(6, Math.max(...activeFloors)));
  }
  if (fallbackStage === "quality") return 6;
  if (fallbackStage === "development") return 3;
  return 1;
}
