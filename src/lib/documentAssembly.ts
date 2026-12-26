import type {
  AuditFinding,
  DocumentBlueprint,
  GlossaryTerm,
} from "../types";
import { slugifyHeading } from "./blueprint";

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (
    trimmed.startsWith("#") ||
    trimmed.startsWith("/") ||
    /^https?:\/\//i.test(trimmed) ||
    /^mailto:/i.test(trimmed)
  ) {
    return escapeHtml(trimmed);
  }
  return "#";
}

/**
 * Strips potentially dangerous elements and event attributes from inline SVGs
 * produced by Floor 4 so they can be embedded safely into documento.html.
 */
export function sanitizeInlineSvg(rawSvg: string): string {
  const match = rawSvg.match(/<svg[\s\S]*?<\/svg>/i);
  if (!match) return "";
  let svg = match[0];
  svg = svg.replace(/<script[\s\S]*?<\/script>/gi, "");
  svg = svg.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "");
  svg = svg.replace(/<style[\s\S]*?<\/style>/gi, "");
  svg = svg.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  svg = svg.replace(/(?:href|xlink:href)\s*=\s*["']\s*javascript:[^"']*["']/gi, "");
  return svg;
}

function renderInlineMarkdown(text: string): string {
  const tokens: string[] = [];
  const stash = (html: string) => {
    const key = `@@VTTOK${tokens.length}@@`;
    tokens.push(html);
    return key;
  };

  let out = escapeHtml(text);

  // Inline code first so markers inside backticks stay literal
  out = out.replace(/`([^`]+)`/g, (_m, code: string) =>
    stash(`<code class="doc-inline-code">${code}</code>`)
  );

  // Links [label](url)
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label: string, url: string) =>
    stash(`<a href="${sanitizeUrl(url)}">${label}</a>`)
  );

  // Highlight pending confirmation markers cleanly without flagging them as errors
  out = out.replace(/\[dato pendiente de confirmar\]/gi, () =>
    stash(`<span class="doc-pending">dato pendiente de confirmar</span>`)
  );

  // Bold + italic
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(?<!\*)\*([^*]+)\*(?!\*)/g, "<em>$1</em>");

  // Restore stashed tokens
  return out.replace(/@@VTTOK(\d+)@@/g, (_m, idx: string) => tokens[Number(idx)] ?? "");
}

function parseTableCells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

export type DocumentThemeId = "executive" | "editorial" | "technical";

export interface DocumentTheme {
  id: DocumentThemeId;
  label: string;
  ink: string;
  accent: string;
  highlight: string;
  muted: string;
  subtle: string;
  bg: string;
  paper: string;
  surface: string;
  accentSoft: string;
  border: string;
  borderSubtle: string;
  headingFont: string;
  bodyFont: string;
  uiFont: string;
  monoFont: string;
  docxHeadingFont: string;
  docxBodyFont: string;
}

const DOCUMENT_THEMES: Record<DocumentThemeId, DocumentTheme> = {
  executive: {
    id: "executive",
    label: "Ejecutivo",
    ink: "#0F172A",
    accent: "#1E3A8A",
    highlight: "#1E3A8A",
    muted: "#475569",
    subtle: "#64748B",
    bg: "#E8ECF2",
    paper: "#FFFFFF",
    surface: "#F4F6FA",
    accentSoft: "#EFF4FC",
    border: "#CBD5E1",
    borderSubtle: "#E2E8F0",
    headingFont: 'Georgia, Cambria, "Palatino Linotype", "Times New Roman", serif',
    bodyFont: '"Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
    uiFont: '"Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
    monoFont: 'ui-monospace, SFMono-Regular, "Cascadia Mono", Consolas, "Liberation Mono", monospace',
    docxHeadingFont: "Georgia",
    docxBodyFont: "Calibri",
  },
  editorial: {
    id: "editorial",
    label: "Editorial",
    ink: "#18181B",
    accent: "#0F4C5C",
    highlight: "#9A6B2F",
    muted: "#52525B",
    subtle: "#71717A",
    bg: "#EAE7DF",
    paper: "#FAF9F6",
    surface: "#F3F1EB",
    accentSoft: "#EEF4F5",
    border: "#D4CFC3",
    borderSubtle: "#E6E2D9",
    headingFont: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, Cambria, serif',
    bodyFont: 'Georgia, Cambria, "Palatino Linotype", "Times New Roman", serif',
    uiFont: '"Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
    monoFont: 'ui-monospace, SFMono-Regular, "Cascadia Mono", Consolas, "Liberation Mono", monospace',
    docxHeadingFont: "Georgia",
    docxBodyFont: "Georgia",
  },
  technical: {
    id: "technical",
    label: "Técnico",
    ink: "#0F172A",
    accent: "#334155",
    highlight: "#1D4ED8",
    muted: "#475569",
    subtle: "#64748B",
    bg: "#E6EAF0",
    paper: "#FFFFFF",
    surface: "#F4F6FA",
    accentSoft: "#EFF6FF",
    border: "#CBD5E1",
    borderSubtle: "#E2E8F0",
    headingFont: '"Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
    bodyFont: '"Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
    uiFont: '"Segoe UI", system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif',
    monoFont: 'ui-monospace, SFMono-Regular, "Cascadia Mono", Consolas, "Liberation Mono", monospace',
    docxHeadingFont: "Calibri",
    docxBodyFont: "Calibri",
  },
};

function normalizeTone(tone: string): string {
  return (tone || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Pure helper selecting a restrained, print-safe editorial palette and font pairing
 * based on the document tone. Falls back safely to the executive theme.
 */
export function resolveDocumentTheme(tone: string): DocumentTheme {
  const norm = normalizeTone(tone);
  if (!norm) return DOCUMENT_THEMES.executive;

  if (
    /\b(tecnic|ingenier|arquitect|software|api|codigo|developer|desarroll|sistem|cientific|devops|seguridad|spec|rfc|manual|cli|protocolo)\w*/.test(
      norm
    )
  ) {
    return DOCUMENT_THEMES.technical;
  }

  if (
    /\b(editorial|divulgativ|narrativ|ensayo|periodist|magazine|revista|libro|cultural|humanist|didactic|cronica|monograf|investigacion)\w*/.test(
      norm
    )
  ) {
    return DOCUMENT_THEMES.editorial;
  }

  return DOCUMENT_THEMES.executive;
}

function isNumericTableCell(raw: string): boolean {
  const cleaned = raw.replace(/\*\*/g, "").trim();
  if (!cleaned) return false;
  if (/^\[dato pendiente de confirmar\]$/i.test(cleaned)) return false;
  return /^[+\-−~≈<>≤≥€$£¥]?\s?\d[\d.,\s]*(?:%|€|\$|USD|EUR|GBP|ms|s|min|h|d|k|K|M|B|x|pp|pb)?$/.test(
    cleaned
  );
}

function formatEditorialIndex(num: number): string {
  return String(num).padStart(2, "0");
}

function estimateWordCount(markdown: string): number {
  const stripped = markdown
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`|[\]()-]/g, " ")
    .trim();
  if (!stripped) return 0;
  return stripped.split(/\s+/).filter(Boolean).length;
}

function formatExtensionSummary(
  blueprint: DocumentBlueprint,
  markdown: string
): string {
  const words = estimateWordCount(markdown) || blueprint.targetWordCount || 0;
  const secCount = blueprint.sections.length;
  const approxPages = Math.max(1, Math.ceil(words / 360) + 1);
  const wordText =
    words > 0 ? `~${words.toLocaleString("es-ES")} palabras` : `${secCount} secciones`;
  return `${wordText} · ${approxPages} págs. aprox.`;
}

function buildVerticeInlineLogoSvg(color: string): string {
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3L4 20h3.6L12 10.2 16.4 20H20L12 3Z" fill="${color}"/><path d="M12 12.6L9.4 18.5h5.2L12 12.6Z" fill="${color}" fill-opacity="0.45"/></svg>`;
}

/**
 * Zero-dependency safe Markdown-to-HTML renderer for Vértice documents.
 * Escapes all raw HTML except explicitly sanitized inline SVG blocks.
 */
export function renderSafeMarkdownToHtml(
  markdown: string,
  options: { allowInlineSvg?: boolean } = {}
): string {
  const allowSvg = options.allowInlineSvg ?? true;
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const html: string[] = [];
  const usedIds = new Set<string>();

  const nextHeadingId = (text: string): string => {
    const base = slugifyHeading(text.replace(/[*`]/g, ""));
    let id = base;
    let count = 2;
    while (usedIds.has(id)) id = `${base}-${count++}`;
    usedIds.add(id);
    return id;
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Inline sanitized SVG block (used by Floor 4 diagrams)
    if (allowSvg && /^<svg[\s>]/i.test(trimmed)) {
      const svgLines: string[] = [];
      while (i < lines.length) {
        svgLines.push(lines[i]);
        if (/<\/svg>/i.test(lines[i])) {
          i++;
          break;
        }
        i++;
      }
      const cleanSvg = sanitizeInlineSvg(svgLines.join("\n"));
      if (cleanSvg) {
        html.push(`<figure class="doc-visual">${cleanSvg}</figure>`);
      }
      continue;
    }

    // Fenced code block
    const fence = trimmed.match(/^```(\w*)$/);
    if (fence) {
      const lang = fence[1] ? ` class="language-${escapeHtml(fence[1])}"` : "";
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(escapeHtml(lines[i]));
        i++;
      }
      i++;
      html.push(`<pre class="doc-code-block"><code${lang}>${codeLines.join("\n")}</code></pre>`);
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      html.push(`<hr class="doc-hr" />`);
      i++;
      continue;
    }

    // Headings
    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const rawTitle = heading[2].trim();
      const id = nextHeadingId(rawTitle);
      html.push(`<h${level} id="${id}">${renderInlineMarkdown(rawTitle)}</h${level}>`);
      i++;
      continue;
    }

    // Markdown table with numeric column detection for tabular alignment
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])
    ) {
      const headers = parseTableCells(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|") && !lines[i].trim().startsWith("#")) {
        rows.push(parseTableCells(lines[i]));
        i++;
      }
      const numericCols = headers.map((_h, colIdx) => {
        const nonEmpty = rows.map((r) => (r[colIdx] ?? "").trim()).filter(Boolean);
        return nonEmpty.length > 0 && nonEmpty.every(isNumericTableCell);
      });
      const thead = `<thead><tr>${headers
        .map((h, idx) => `<th${numericCols[idx] ? ' class="doc-num"' : ""}>${renderInlineMarkdown(h)}</th>`)
        .join("")}</tr></thead>`;
      const tbody = rows.length
        ? `<tbody>${rows
            .map(
              (r) =>
                `<tr>${headers
                  .map(
                    (_h, idx) =>
                      `<td${numericCols[idx] ? ' class="doc-num"' : ""}>${renderInlineMarkdown(r[idx] ?? "")}</td>`
                  )
                  .join("")}</tr>`
            )
            .join("")}</tbody>`
        : "";
      html.push(`<div class="doc-table-wrap"><table class="doc-table">${thead}${tbody}</table></div>`);
      continue;
    }

    // Blockquote / callout
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      html.push(
        `<blockquote class="doc-callout">${quoteLines.map((q) => renderInlineMarkdown(q)).join("<br />")}</blockquote>`
      );
      continue;
    }

    // Unordered list / checklist
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^[-*+]\s+/, "");
        const check = itemText.match(/^\[([ xX])\]\s+(.*)$/);
        if (check) {
          const checked = check[1].toLowerCase() === "x";
          items.push(
            `<li class="doc-check-item"><span class="doc-check-box${checked ? " is-checked" : ""}" aria-hidden="true">${checked ? "✓" : ""}</span><span>${renderInlineMarkdown(check[2])}</span></li>`
          );
        } else {
          items.push(`<li>${renderInlineMarkdown(itemText)}</li>`);
        }
        i++;
      }
      html.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, ""))}</li>`);
        i++;
      }
      html.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Paragraph (gather contiguous text lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !/^(#{1,6}\s|```|[-*+]\s|\d+\.\s|>|(-{3,}|\*{3,})$|<svg[\s>])/i.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i++;
    }
    if (paraLines.length > 0) {
      html.push(`<p>${renderInlineMarkdown(paraLines.join(" "))}</p>`);
    }
  }

  return html.join("\n");
}

export function buildDefaultEditorialCss(
  theme: DocumentTheme = DOCUMENT_THEMES.executive
): string {
  return `
:root {
  --doc-bg: ${theme.bg};
  --doc-paper: ${theme.paper};
  --doc-ink: ${theme.ink};
  --doc-muted: ${theme.muted};
  --doc-subtle: ${theme.subtle};
  --doc-surface: ${theme.surface};
  --doc-border: ${theme.border};
  --doc-border-subtle: ${theme.borderSubtle};
  --doc-accent: ${theme.accent};
  --doc-highlight: ${theme.highlight};
  --doc-accent-soft: ${theme.accentSoft};
  --doc-font-heading: ${theme.headingFont};
  --doc-font-body: ${theme.bodyFont};
  --doc-font-ui: ${theme.uiFont};
  --doc-font-mono: ${theme.monoFont};
}
* { box-sizing: border-box; }
html { scroll-behavior: smooth; }
body {
  margin: 0;
  font-family: var(--doc-font-body);
  background: var(--doc-bg);
  color: var(--doc-ink);
  line-height: 1.68;
  font-size: 10.25pt;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
.doc-toolbar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 16px;
  padding: 10px 24px;
  background: rgba(255, 255, 255, 0.88);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid rgba(15, 23, 42, 0.08);
  color: var(--doc-ink);
  font-family: var(--doc-font-ui);
  font-size: 8.75pt;
}
.doc-toolbar-title {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.doc-toolbar-brand {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 700;
  font-size: 8pt;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--doc-accent);
  white-space: nowrap;
}
.doc-toolbar-sep {
  color: var(--doc-border);
}
.doc-toolbar-name {
  color: var(--doc-muted);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.doc-toolbar button {
  appearance: none;
  border: 1px solid var(--doc-ink);
  background: var(--doc-ink);
  color: #FFFFFF;
  font-family: var(--doc-font-ui);
  font-weight: 600;
  font-size: 8.5pt;
  letter-spacing: 0.01em;
  border-radius: 6px;
  padding: 7px 14px;
  cursor: pointer;
  white-space: nowrap;
  transition: opacity 150ms ease, transform 150ms ease;
}
.doc-toolbar button:hover { opacity: 0.88; }
.doc-toolbar button:focus-visible {
  outline: 2px solid var(--doc-highlight);
  outline-offset: 2px;
}
.doc-sheet {
  max-width: 210mm;
  margin: 28px auto 48px;
  background: var(--doc-paper);
  padding: 20mm 19mm 18mm;
  box-shadow:
    0 1px 2px rgba(15, 23, 42, 0.05),
    0 18px 46px -12px rgba(15, 23, 42, 0.14);
  border-radius: 3px;
}
/* Editorial Cover (Page 1 in A4 Print) */
.doc-cover {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  min-height: 210mm;
  padding: 14mm 0 6mm 18px;
  border-left: 3px solid var(--doc-accent);
  border-bottom: 1px solid var(--doc-border);
  margin-bottom: 26px;
  break-inside: avoid;
  page-break-after: always;
  break-after: page;
}
.doc-cover::before {
  content: "";
  position: absolute;
  top: 0;
  left: -3px;
  width: 56px;
  height: 4px;
  background: var(--doc-highlight);
}
.doc-cover-brand {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-family: var(--doc-font-ui);
  font-size: 8.5pt;
  font-weight: 700;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: var(--doc-ink);
  margin-bottom: 26px;
}
.doc-cover-hero {
  margin: auto 0;
  padding: 12mm 0 18mm;
  max-width: 92%;
}
.doc-kicker {
  font-family: var(--doc-font-ui);
  font-size: 8pt;
  font-weight: 700;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--doc-highlight);
  margin: 0 0 14px;
}
.doc-cover h1 {
  font-family: var(--doc-font-heading);
  font-size: 29pt;
  line-height: 1.12;
  font-weight: 700;
  margin: 0 0 16px;
  color: var(--doc-ink);
  letter-spacing: -0.02em;
}
.doc-subtitle {
  font-family: var(--doc-font-body);
  font-size: 12.5pt;
  line-height: 1.5;
  color: var(--doc-muted);
  margin: 0 0 18px;
  max-width: 60ch;
}
.doc-cover-note {
  margin: 22px 0 0;
  padding: 10px 14px;
  border-left: 2px solid var(--doc-border);
  font-family: var(--doc-font-body);
  font-size: 9.5pt;
  font-style: italic;
  color: var(--doc-muted);
  background: var(--doc-surface);
  max-width: 58ch;
}
.doc-meta-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  margin-top: 24px;
  padding-top: 14px;
  border-top: 1.5px solid var(--doc-ink);
  font-family: var(--doc-font-ui);
  font-size: 8.5pt;
  color: var(--doc-ink);
  line-height: 1.4;
}
.doc-meta-grid strong {
  display: block;
  font-size: 7pt;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--doc-subtle);
  margin-bottom: 3px;
}
/* Editorial Table of Contents */
.doc-toc {
  background: var(--doc-surface);
  border-top: 2px solid var(--doc-accent);
  border-bottom: 1px solid var(--doc-border);
  padding: 18px 22px 20px;
  margin: 6px 0 30px;
  break-inside: avoid;
}
.doc-toc-title {
  font-family: var(--doc-font-ui);
  font-size: 8pt;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.16em;
  color: var(--doc-accent);
  margin: 0 0 12px;
}
.doc-toc ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
.doc-toc li {
  margin: 0;
  padding: 5px 0;
  font-family: var(--doc-font-ui);
  font-size: 9.5pt;
}
.doc-toc a {
  display: flex;
  align-items: baseline;
  gap: 10px;
  color: var(--doc-ink);
  text-decoration: none;
}
.doc-toc-num {
  font-family: var(--doc-font-mono);
  font-size: 8.5pt;
  font-weight: 700;
  color: var(--doc-highlight);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.doc-toc-label {
  font-weight: 500;
  flex-shrink: 1;
}
.doc-toc-leader {
  flex: 1 1 auto;
  min-width: 18px;
  border-bottom: 1px dotted var(--doc-border);
  transform: translateY(-2px);
}
.doc-toc a:hover .doc-toc-label {
  color: var(--doc-accent);
  text-decoration: underline;
  text-underline-offset: 3px;
}
/* Numbered editorial headings via pure CSS counters */
.doc-body {
  counter-reset: doc-sec;
}
.doc-body > h2 {
  counter-increment: doc-sec;
  display: flex;
  align-items: baseline;
  gap: 12px;
  font-family: var(--doc-font-heading);
  font-size: 14.5pt;
  line-height: 1.25;
  font-weight: 700;
  color: var(--doc-ink);
  margin: 30px 0 12px;
  padding-bottom: 7px;
  border-bottom: 1.5px solid var(--doc-border);
  break-after: avoid;
  page-break-after: avoid;
}
.doc-body > h2::before {
  content: counter(doc-sec, decimal-leading-zero);
  font-family: var(--doc-font-mono);
  font-size: 10pt;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--doc-highlight);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
h3 {
  font-family: var(--doc-font-heading);
  font-size: 11.5pt;
  font-weight: 700;
  color: var(--doc-accent);
  margin: 20px 0 7px;
  break-after: avoid;
  page-break-after: avoid;
}
h4 {
  font-family: var(--doc-font-ui);
  font-size: 9.5pt;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  margin: 15px 0 5px;
  color: var(--doc-muted);
  break-after: avoid;
  page-break-after: avoid;
}
p {
  margin: 0 0 11px;
  orphans: 3;
  widows: 3;
}
ul, ol {
  margin: 0 0 13px;
  padding-left: 22px;
}
li {
  margin: 4px 0;
  orphans: 2;
  widows: 2;
}
a {
  color: var(--doc-accent);
  text-decoration-thickness: 1px;
  text-underline-offset: 2px;
}
.doc-check-item {
  list-style: none;
  margin-left: -20px;
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.doc-check-box {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 13px;
  height: 13px;
  margin-top: 4px;
  border: 1.5px solid var(--doc-accent);
  border-radius: 2px;
  font-family: var(--doc-font-ui);
  font-size: 8.5pt;
  font-weight: 700;
  line-height: 1;
  color: #FFFFFF;
  flex-shrink: 0;
}
.doc-check-box.is-checked {
  background: var(--doc-accent);
}
.doc-callout {
  margin: 16px 0;
  padding: 13px 18px;
  border-left: 3px solid var(--doc-accent);
  border-top: 1px solid var(--doc-border-subtle);
  border-right: 1px solid var(--doc-border-subtle);
  border-bottom: 1px solid var(--doc-border-subtle);
  background: var(--doc-accent-soft);
  color: var(--doc-ink);
  font-size: 9.8pt;
  line-height: 1.6;
  border-radius: 0 4px 4px 0;
  break-inside: avoid;
  page-break-inside: avoid;
}
.doc-pending {
  display: inline-block;
  padding: 0 6px;
  border: 1px dashed #B45309;
  border-radius: 3px;
  background: #FEF3C7;
  color: #78350F;
  font-family: var(--doc-font-ui);
  font-weight: 600;
  font-size: 8.2pt;
  line-height: 1.5;
}
/* Consulting-grade horizontal-rule tables */
.doc-table-wrap {
  overflow-x: auto;
  margin: 16px 0;
  break-inside: avoid;
  page-break-inside: avoid;
}
.doc-table {
  width: 100%;
  border-collapse: collapse;
  font-family: var(--doc-font-ui);
  font-size: 8.9pt;
  line-height: 1.45;
}
.doc-table thead th {
  background: transparent;
  color: var(--doc-ink);
  font-size: 7.8pt;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  text-align: left;
  padding: 9px 10px 8px;
  border-top: 1.5px solid var(--doc-ink);
  border-bottom: 1.5px solid var(--doc-accent);
  border-left: 0;
  border-right: 0;
}
.doc-table tbody td {
  padding: 8px 10px;
  border-top: 0;
  border-left: 0;
  border-right: 0;
  border-bottom: 1px solid var(--doc-border-subtle);
  vertical-align: top;
}
.doc-table tbody tr:last-child td {
  border-bottom: 1px solid var(--doc-border);
}
.doc-table tbody tr:nth-child(even) td {
  background: var(--doc-surface);
}
.doc-table .doc-num {
  text-align: right;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.doc-table tr {
  break-inside: avoid;
  page-break-inside: avoid;
}
.doc-visual {
  margin: 18px 0;
  padding: 14px;
  border: 1px solid var(--doc-border-subtle);
  border-top: 2px solid var(--doc-border);
  border-radius: 3px;
  background: #FFFFFF;
  text-align: center;
  break-inside: avoid;
  page-break-inside: avoid;
}
.doc-visual svg { max-width: 100%; height: auto; }
.doc-code-block {
  background: #0F172A;
  color: #E2E8F0;
  padding: 13px 16px;
  border-radius: 4px;
  border-left: 3px solid var(--doc-highlight);
  font-family: var(--doc-font-mono);
  font-size: 8.3pt;
  line-height: 1.55;
  overflow-x: auto;
  break-inside: avoid;
  page-break-inside: avoid;
}
.doc-inline-code {
  font-family: var(--doc-font-mono);
  font-size: 8.7pt;
  background: var(--doc-surface);
  border: 1px solid var(--doc-border-subtle);
  padding: 1px 4px;
  border-radius: 3px;
}
.doc-hr {
  border: 0;
  border-top: 1px solid var(--doc-border-subtle);
  margin: 24px 0;
}
.doc-footer {
  margin-top: 32px;
  padding-top: 12px;
  border-top: 1px solid var(--doc-border);
  font-family: var(--doc-font-ui);
  font-size: 7.8pt;
  color: var(--doc-subtle);
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
@media (max-width: 680px) {
  .doc-sheet { margin: 12px; padding: 20px 18px; }
  .doc-cover { min-height: auto; padding: 14px 0 14px 14px; }
  .doc-cover-hero { padding: 18px 0; }
  .doc-cover h1 { font-size: 21pt; }
  .doc-meta-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .doc-toolbar { padding: 8px 14px; }
  .doc-toolbar-name, .doc-toolbar-sep { display: none; }
}
@page {
  size: A4;
  margin: 18mm 16mm 18mm 16mm;
}
@media print {
  * {
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  body {
    background: #FFFFFF !important;
    color: #000000;
  }
  .doc-toolbar { display: none !important; }
  .doc-sheet {
    max-width: none;
    margin: 0;
    padding: 0;
    background: #FFFFFF !important;
    box-shadow: none;
    border-radius: 0;
  }
  .doc-cover {
    min-height: 256mm;
    padding: 18mm 0 10mm 16px;
    margin-bottom: 0;
    page-break-after: always;
    break-after: page;
  }
  .doc-toc {
    background: #F8F8F8;
    border-top-color: #111827;
  }
  .doc-code-block {
    background: #F4F6FA !important;
    color: #0F172A !important;
    border: 1px solid #CBD5E1;
    border-left: 3px solid #334155;
  }
  .doc-callout {
    background: #F8FAFC !important;
    border-color: #CBD5E1;
    border-left: 3px solid #1E293B;
  }
  .doc-pending {
    background: #FFFFFF !important;
    color: #111827 !important;
    border: 1px dashed #374151 !important;
  }
  .doc-body > h2, h3, h4 {
    break-after: avoid;
    page-break-after: avoid;
  }
  .doc-callout, .doc-table-wrap, .doc-visual, .doc-toc, .doc-code-block, .doc-table tr {
    break-inside: avoid;
    page-break-inside: avoid;
  }
}
`.trim();
}

function stripLeadingSectionHeading(markdown: string, expectedTitle: string): string {
  const lines = markdown.trim().split(/\r?\n/);
  if (lines.length === 0) return "";
  const first = lines[0].trim();
  const match = first.match(/^#{1,3}\s+(.+)$/);
  if (!match) return markdown.trim();
  if (slugifyHeading(match[1]) === slugifyHeading(expectedTitle)) {
    return lines.slice(1).join("\n").trim();
  }
  return markdown.trim();
}

function buildGlossaryMarkdown(glossary: GlossaryTerm[]): string {
  if (glossary.length === 0) return "";
  return [
    `## Glosario`,
    ``,
    `| Término | Definición |`,
    `| :--- | :--- |`,
    ...glossary.map((g) => `| **${g.term}** | ${g.definition} |`),
  ].join("\n");
}

/**
 * Deterministically assembles the single clean source document (documento.md)
 * from the blueprint, drafted sections, optional P4 tables/SVG visuals, and glossary.
 */
export function assembleDocumentMarkdown(
  blueprint: DocumentBlueprint,
  sectionsById: Record<string, string>,
  visualsMarkdown?: string
): string {
  const tocLines = blueprint.sections.map(
    (sec, idx) => `${idx + 1}. [${sec.title}](#${sec.id})`
  );
  if (visualsMarkdown?.trim()) {
    tocLines.push(`${blueprint.sections.length + 1}. [Tablas y visuales de apoyo](#tablas-y-visuales-de-apoyo)`);
  }
  if (blueprint.glossary.length > 0) {
    tocLines.push(`${tocLines.length + 1}. [Glosario](#glosario)`);
  }

  const parts: string[] = [
    `# ${blueprint.title}`,
    ``,
    blueprint.subtitle ? `> ${blueprint.subtitle}` : `> ${blueprint.executiveSummaryGoal}`,
    ``,
    `- **Audiencia:** ${blueprint.audience}`,
    `- **Tono:** ${blueprint.tone}`,
    `- **Formato principal:** ${blueprint.targetFormat.toUpperCase()}`,
    ``,
    `## Índice de contenidos`,
    ``,
    ...tocLines,
    ``,
    `---`,
  ];

  const seenHeadingSlugs = new Set<string>();
  for (const sec of blueprint.sections) {
    const slug = slugifyHeading(sec.title);
    if (seenHeadingSlugs.has(slug)) continue;
    seenHeadingSlugs.add(slug);

    const rawBody = sectionsById[sec.id] ?? "";
    const cleanedBody = stripLeadingSectionHeading(rawBody, sec.title)
      .replace(/^#\s+/gm, "### ");

    parts.push(
      ``,
      `## ${sec.title}`,
      ``,
      cleanedBody || `*[dato pendiente de confirmar] — Contenido pendiente para "${sec.title}".*`
    );
  }

  if (visualsMarkdown?.trim()) {
    parts.push(
      ``,
      `---`,
      ``,
      `## Tablas y visuales de apoyo`,
      ``,
      visualsMarkdown.trim().replace(/^#\s+/gm, "### ")
    );
  }

  const glossaryMd = buildGlossaryMarkdown(blueprint.glossary);
  if (glossaryMd) {
    parts.push(``, `---`, ``, glossaryMd);
  }

  return `${parts.join("\n").trim()}\n`;
}

function extractCustomOverrides(customCss: string | undefined, theme: DocumentTheme): string {
  if (!customCss?.trim()) return "";
  const trimmed = customCss.trim();
  const defaultExecCss = buildDefaultEditorialCss(DOCUMENT_THEMES.executive);
  const currentThemeCss = buildDefaultEditorialCss(theme);
  if (trimmed === defaultExecCss || trimmed === currentThemeCss) return "";
  if (trimmed.startsWith(defaultExecCss)) {
    return trimmed.slice(defaultExecCss.length).trim();
  }
  if (trimmed.startsWith(currentThemeCss)) {
    return trimmed.slice(currentThemeCss.length).trim();
  }
  return trimmed;
}

/**
 * Builds the self-contained, printable A4 documento.html with tone-matched editorial
 * theme, dedicated page-1 cover, numbered #anchor table of contents, safe rendered
 * Markdown, consulting tables, and inline SVGs. Zero external resources.
 */
export function assembleDocumentHtml(
  blueprint: DocumentBlueprint,
  documentMarkdown: string,
  customCss?: string,
  generatedAtLabel?: string
): string {
  const theme = resolveDocumentTheme(blueprint.tone);
  const baseCss = buildDefaultEditorialCss(theme);
  const overrides = extractCustomOverrides(customCss, theme);
  const safeCss = (overrides ? `${baseCss}\n\n${overrides}` : baseCss).replace(/<\/style>/gi, "");

  // Strip the top H1 / subtitle / manual TOC from markdown body because HTML renders dedicated cover & TOC
  const bodyWithoutCover = documentMarkdown
    .replace(/^#\s+[^\n]*\n+(?:>[^\n]*\n+)?(?:- \*\*[^\n]*\n)+\s*/i, "")
    .replace(/##\s+Índice de contenidos[\s\S]*?(?:^---\s*$)/im, "")
    .trim();

  const bodyHtml = renderSafeMarkdownToHtml(bodyWithoutCover, { allowInlineSvg: true });

  const tocItems: { title: string; id: string }[] = blueprint.sections.map((s) => ({
    title: s.title,
    id: s.id,
  }));
  if (/##\s+Tablas y visuales de apoyo/i.test(bodyWithoutCover)) {
    tocItems.push({ title: "Tablas y visuales de apoyo", id: "tablas-y-visuales-de-apoyo" });
  }
  if (/##\s+Glosario/i.test(bodyWithoutCover)) {
    tocItems.push({ title: "Glosario", id: "glosario" });
  }

  const dateLabel =
    generatedAtLabel ??
    new Date().toLocaleDateString("es-ES", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });

  const extensionLabel = formatExtensionSummary(blueprint, bodyWithoutCover);
  const logoSvg = buildVerticeInlineLogoSvg(theme.accent);

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(blueprint.title)}</title>
  <style>${safeCss}</style>
</head>
<body data-doc-theme="${escapeHtml(theme.id)}">
  <div class="doc-toolbar">
    <div class="doc-toolbar-title">
      <span class="doc-toolbar-brand">${logoSvg}<span>VÉRTICE</span></span>
      <span class="doc-toolbar-sep" aria-hidden="true">/</span>
      <span class="doc-toolbar-name">${escapeHtml(blueprint.title)} · A4 (${escapeHtml(theme.label)})</span>
    </div>
    <button type="button" onclick="window.print()">Imprimir / Guardar como PDF</button>
  </div>
  <main class="doc-sheet">
    <header class="doc-cover">
      <div class="doc-cover-brand">${logoSvg}<span>VÉRTICE</span></div>
      <div class="doc-cover-hero">
        <p class="doc-kicker">${escapeHtml(theme.id === "editorial" ? "Publicación editorial" : `Documento · ${theme.label}`)}</p>
        <h1>${escapeHtml(blueprint.title)}</h1>
        ${blueprint.subtitle ? `<p class="doc-subtitle">${escapeHtml(blueprint.subtitle)}</p>` : `<p class="doc-subtitle">${escapeHtml(blueprint.executiveSummaryGoal)}</p>`}
        ${blueprint.coverNote ? `<p class="doc-cover-note">${escapeHtml(blueprint.coverNote)}</p>` : ""}
      </div>
      <div class="doc-meta-grid">
        <div><strong>Audiencia</strong>${escapeHtml(blueprint.audience)}</div>
        <div><strong>Tono</strong>${escapeHtml(blueprint.tone)}</div>
        <div><strong>Extensión</strong>${escapeHtml(extensionLabel)}</div>
        <div><strong>Fecha</strong>${escapeHtml(dateLabel)}</div>
      </div>
    </header>

    <nav class="doc-toc" aria-label="Índice de contenidos">
      <p class="doc-toc-title">Índice de contenidos</p>
      <ol>
        ${tocItems
          .map(
            (item, idx) =>
              `<li><a href="#${escapeHtml(item.id)}"><span class="doc-toc-num">${formatEditorialIndex(idx + 1)}</span><span class="doc-toc-label">${escapeHtml(item.title)}</span><span class="doc-toc-leader" aria-hidden="true"></span></a></li>`
          )
          .join("\n        ")}
      </ol>
    </nav>

    <article class="doc-body">
      ${bodyHtml}
    </article>

    <footer class="doc-footer">
      <span>${escapeHtml(blueprint.title)}</span>
      <span>Preparado con Vértice · ${escapeHtml(dateLabel)}</span>
    </footer>
  </main>
</body>
</html>`;
}

export interface EditorialAuditInput {
  blueprint: DocumentBlueprint;
  markdown: string;
  html: string;
  goal: string;
}

const PLACEHOLDER_PATTERNS: { regex: RegExp; label: string }[] = [
  { regex: /\blorem ipsum\b/i, label: "Texto de relleno 'Lorem ipsum'" },
  { regex: /\b(XXX|TODO|FIXME|TBD|PLACEHOLDER)\b/, label: "Marcador placeholder sin completar" },
  { regex: /\[insertar\b[^\]]*\]/i, label: "Instrucción '[insertar ...]' sin redactar" },
];

/**
 * Pure P6 editorial auditor checking section coverage, unique H1, heading skips,
 * duplicate sections, broken internal anchors, placeholder leaks, and print CSS rules.
 */
export function runEditorialAudit(input: EditorialAuditInput): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const { blueprint, markdown, html } = input;
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");

  const headings: { level: number; text: string; line: number; slug: string }[] = [];
  let inFence = false;
  lines.forEach((rawLine, idx) => {
    const trimmed = rawLine.trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;

    const h = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (h) {
      headings.push({
        level: h[1].length,
        text: h[2].trim(),
        line: idx + 1,
        slug: slugifyHeading(h[2]),
      });
    }

    for (const pat of PLACEHOLDER_PATTERNS) {
      if (pat.regex.test(trimmed)) {
        findings.push({
          file: "documento.md",
          severity: "error",
          rule: "editorial_placeholder",
          message: pat.label,
          line: idx + 1,
        });
      }
    }

    if (/\[dato pendiente de confirmar\]/i.test(trimmed)) {
      findings.push({
        file: "documento.md",
        severity: "info",
        rule: "pending_fact",
        message: "Marca transparente de dato pendiente de confirmar por el usuario.",
        line: idx + 1,
      });
    }
  });

  // H1 uniqueness check
  const h1s = headings.filter((h) => h.level === 1);
  if (h1s.length === 0) {
    findings.push({
      file: "documento.md",
      severity: "error",
      rule: "heading_h1",
      message: "Falta el título principal (H1) del documento.",
    });
  } else if (h1s.length > 1) {
    findings.push({
      file: "documento.md",
      severity: "warning",
      rule: "heading_h1",
      message: `Se encontraron ${h1s.length} encabezados H1; conviene mantener solo uno.`,
      line: h1s[1].line,
    });
  }

  // Heading hierarchy skip check (e.g., H1 -> H3 or H2 -> H4)
  for (let i = 1; i < headings.length; i++) {
    const prev = headings[i - 1];
    const curr = headings[i];
    if (curr.level > prev.level + 1) {
      findings.push({
        file: "documento.md",
        severity: "warning",
        rule: "heading_hierarchy",
        message: `Salto de jerarquía de encabezado de H${prev.level} a H${curr.level} en "${curr.text}".`,
        line: curr.line,
      });
    }
  }

  // Duplicate H2 sections check
  const seenH2 = new Map<string, number>();
  for (const h of headings.filter((x) => x.level === 2)) {
    if (seenH2.has(h.slug)) {
      findings.push({
        file: "documento.md",
        severity: "error",
        rule: "duplicate_section",
        message: `Sección duplicada: "${h.text}".`,
        line: h.line,
      });
    } else {
      seenH2.set(h.slug, h.line);
    }
  }

  // Required blueprint sections coverage check
  const presentSlugs = new Set(headings.map((h) => h.slug));
  for (const section of blueprint.sections) {
    const expectedSlug = slugifyHeading(section.title);
    if (!presentSlugs.has(section.id) && !presentSlugs.has(expectedSlug)) {
      findings.push({
        file: "documento.md",
        severity: "error",
        rule: "missing_section",
        message: `Falta la sección planificada "${section.title}".`,
      });
    }
  }

  // Broken internal anchor links inside documento.html
  const idMatches = Array.from(html.matchAll(/\bid="([^"]+)"/g)).map((m) => m[1]);
  const htmlIds = new Set(idMatches);
  const hrefMatches = Array.from(html.matchAll(/\bhref="#([^"]+)"/g));
  for (const match of hrefMatches) {
    const target = match[1];
    if (target && !htmlIds.has(target)) {
      findings.push({
        file: "documento.html",
        severity: "error",
        rule: "broken_anchor",
        message: `Enlace interno roto: #${target}`,
      });
    }
  }

  // Print / A4 layout check
  if (!/@media\s+print/i.test(html)) {
    findings.push({
      file: "documento.html",
      severity: "warning",
      rule: "print_layout",
      message: "Faltan reglas @media print para exportación A4 limpia.",
    });
  }
  if (!/break-inside\s*:\s*avoid/i.test(html)) {
    findings.push({
      file: "documento.html",
      severity: "warning",
      rule: "print_layout",
      message: "Faltan reglas break-inside: avoid para evitar cortes en tablas/bloques.",
    });
  }

  return findings;
}
