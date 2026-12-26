import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import type { DocumentBlueprint } from "../types";
import { resolveDocumentTheme, type DocumentTheme } from "../lib/documentAssembly";

const PENDING_BG_HEX = "FEF3C7";
const PENDING_INK_HEX = "78350F";

interface DocxPalette {
  ink: string;
  accent: string;
  highlight: string;
  muted: string;
  subtle: string;
  surface: string;
  accentSoft: string;
  border: string;
  borderSubtle: string;
  headingFont: string;
  bodyFont: string;
  label: string;
}

function toHex(color: string): string {
  return color.replace(/^#/, "").toUpperCase();
}

function toDocxPalette(theme: DocumentTheme): DocxPalette {
  return {
    ink: toHex(theme.ink),
    accent: toHex(theme.accent),
    highlight: toHex(theme.highlight),
    muted: toHex(theme.muted),
    subtle: toHex(theme.subtle),
    surface: toHex(theme.surface),
    accentSoft: toHex(theme.accentSoft),
    border: toHex(theme.border),
    borderSubtle: toHex(theme.borderSubtle),
    headingFont: theme.docxHeadingFont,
    bodyFont: theme.docxBodyFont,
    label: theme.label,
  };
}

function isNumericCell(raw: string): boolean {
  const cleaned = raw.replace(/\*\*/g, "").trim();
  if (!cleaned || /^\[dato pendiente de confirmar\]$/i.test(cleaned)) return false;
  return /^[+\-−~≈<>≤≥€$£¥]?\s?\d[\d.,\s]*(?:%|€|\$|USD|EUR|GBP|ms|s|min|h|d|k|K|M|B|x|pp|pb)?$/.test(
    cleaned
  );
}

function formatEditorialIndex(index: number): string {
  return String(index).padStart(2, "0");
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

function parseInlineRuns(
  text: string,
  palette: DocxPalette,
  baseSize = 20,
  baseColor = palette.ink,
  forceBold = false
): TextRun[] {
  const runs: TextRun[] = [];
  const pattern =
    /(\[dato pendiente de confirmar\]|\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|\*[^*]+\*)/gi;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      runs.push(
        new TextRun({
          text: text.slice(lastIndex, match.index),
          size: baseSize,
          color: baseColor,
          bold: forceBold || undefined,
          font: palette.bodyFont,
        })
      );
    }

    const token = match[0];
    if (/^\[dato pendiente de confirmar\]$/i.test(token)) {
      runs.push(
        new TextRun({
          text: " dato pendiente de confirmar ",
          bold: true,
          size: Math.max(16, baseSize - 2),
          color: PENDING_INK_HEX,
          shading: { type: ShadingType.CLEAR, color: "auto", fill: PENDING_BG_HEX },
          font: palette.bodyFont,
        })
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      runs.push(
        new TextRun({
          text: token.slice(2, -2),
          bold: true,
          size: baseSize,
          color: baseColor,
          font: palette.bodyFont,
        })
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      runs.push(
        new TextRun({
          text: token.slice(1, -1),
          size: Math.max(16, baseSize - 2),
          color: palette.ink,
          bold: forceBold || undefined,
          font: "Consolas",
          shading: { type: ShadingType.CLEAR, color: "auto", fill: palette.surface },
        })
      );
    } else if (token.startsWith("[") && token.includes("](")) {
      const linkMatch = token.match(/^\[([^\]]+)\]\([^)]+\)$/);
      runs.push(
        new TextRun({
          text: linkMatch ? linkMatch[1] : token,
          color: palette.accent,
          bold: forceBold || undefined,
          underline: {},
          size: baseSize,
          font: palette.bodyFont,
        })
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      runs.push(
        new TextRun({
          text: token.slice(1, -1),
          italics: true,
          bold: forceBold || undefined,
          size: baseSize,
          color: baseColor,
          font: palette.bodyFont,
        })
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    runs.push(
      new TextRun({
        text: text.slice(lastIndex),
        size: baseSize,
        color: baseColor,
        bold: forceBold || undefined,
        font: palette.bodyFont,
      })
    );
  }

  return runs.length > 0
    ? runs
    : [new TextRun({ text: "", size: baseSize, color: baseColor, font: palette.bodyFont })];
}

function parseTableCells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

/**
 * Consulting-grade table with thin horizontal rules only (no vertical gridlines),
 * accented header rule, subtle zebra shading, and right-aligned numeric columns.
 */
function buildDocxTable(
  headers: string[],
  rows: string[][],
  palette: DocxPalette
): Table {
  const colCount = Math.max(1, headers.length);
  const colWidthPct = Math.floor(100 / colCount);
  const noSideBorder = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };

  const numericCols = headers.map((_h, colIdx) => {
    const nonEmpty = rows.map((r) => (r[colIdx] ?? "").trim()).filter(Boolean);
    return nonEmpty.length > 0 && nonEmpty.every(isNumericCell);
  });

  const headerRow = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: headers.map(
      (header, cIdx) =>
        new TableCell({
          width: { size: colWidthPct, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 10, color: palette.ink },
            bottom: { style: BorderStyle.SINGLE, size: 12, color: palette.accent },
            left: noSideBorder,
            right: noSideBorder,
          },
          margins: { top: 90, bottom: 90, left: 100, right: 100 },
          children: [
            new Paragraph({
              alignment: numericCols[cIdx] ? AlignmentType.RIGHT : AlignmentType.LEFT,
              children: parseInlineRuns(header.toUpperCase(), palette, 16, palette.ink, true),
            }),
          ],
        })
    ),
  });

  const dataRows = rows.map(
    (row, rIdx) =>
      new TableRow({
        cantSplit: true,
        children: headers.map(
          (_h, cIdx) =>
            new TableCell({
              width: { size: colWidthPct, type: WidthType.PERCENTAGE },
              shading:
                rIdx % 2 === 1
                  ? { type: ShadingType.CLEAR, color: "auto", fill: palette.surface }
                  : undefined,
              borders: {
                top: noSideBorder,
                bottom: {
                  style: BorderStyle.SINGLE,
                  size: rIdx === rows.length - 1 ? 6 : 4,
                  color: rIdx === rows.length - 1 ? palette.border : palette.borderSubtle,
                },
                left: noSideBorder,
                right: noSideBorder,
              },
              margins: { top: 80, bottom: 80, left: 100, right: 100 },
              children: [
                new Paragraph({
                  alignment: numericCols[cIdx] ? AlignmentType.RIGHT : AlignmentType.LEFT,
                  children: parseInlineRuns(row[cIdx] ?? "", palette, 18, palette.ink),
                }),
              ],
            })
        ),
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      bottom: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      left: noSideBorder,
      right: noSideBorder,
      insideHorizontal: { style: BorderStyle.NONE, size: 0, color: "FFFFFF" },
      insideVertical: noSideBorder,
    },
    rows: [headerRow, ...dataRows],
  });
}

function stripCoverHeaderAndToc(markdown: string): string {
  return markdown
    .replace(/^#\s+[^\n]*\n+(?:>[^\n]*\n+)?(?:- \*\*[^\n]*\n)+\s*/i, "")
    .replace(/##\s+Índice de contenidos[\s\S]*?(?:^---\s*$)/im, "")
    .trim();
}

/**
 * Generates a real binary .docx buffer aligned with the resolved editorial theme
 * from documentAssembly.ts: clean page-1 cover (without running header/footer),
 * 4-cell metadata table, numbered editorial TOC, horizontal-rule tables, callouts,
 * and running header/footer with Page X of Y numbering on body pages.
 */
export async function buildDocxBuffer(
  blueprint: DocumentBlueprint,
  documentMarkdown: string,
  generatedAtLabel?: string
): Promise<Buffer> {
  const theme = resolveDocumentTheme(blueprint.tone);
  const palette = toDocxPalette(theme);
  const dateLabel =
    generatedAtLabel ??
    new Date().toLocaleDateString("es-ES", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });

  const body = stripCoverHeaderAndToc(documentMarkdown);
  const words = estimateWordCount(body) || blueprint.targetWordCount || 0;
  const approxPages = Math.max(1, Math.ceil(words / 360) + 1);
  const extensionLabel =
    words > 0
      ? `~${words.toLocaleString("es-ES")} palabras · ${approxPages} págs.`
      : `${blueprint.sections.length} secciones`;

  const noBorder = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };

  // === SECTION 1: Spotless Editorial Cover Page ===
  const coverChildren: (Paragraph | Table)[] = [
    new Paragraph({
      spacing: { before: 120, after: 40 },
      border: {
        top: { style: BorderStyle.SINGLE, size: 24, color: palette.accent },
      },
      children: [],
    }),
    new Paragraph({
      spacing: { before: 160, after: 2000 },
      children: [
        new TextRun({
          text: "VÉRTICE",
          bold: true,
          size: 18,
          color: palette.ink,
          font: palette.bodyFont,
          characterSpacing: 90,
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 180 },
      children: [
        new TextRun({
          text:
            palette.label.toLowerCase() === "editorial"
              ? "PUBLICACIÓN EDITORIAL"
              : `DOCUMENTO · ${palette.label.toUpperCase()}`,
          bold: true,
          size: 16,
          color: palette.highlight,
          font: palette.bodyFont,
          characterSpacing: 60,
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 240, line: 276 },
      children: [
        new TextRun({
          text: blueprint.title,
          bold: true,
          size: 54,
          color: palette.ink,
          font: palette.headingFont,
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 320, line: 300 },
      children: [
        new TextRun({
          text: blueprint.subtitle || blueprint.executiveSummaryGoal,
          size: 24,
          color: palette.muted,
          font: palette.bodyFont,
        }),
      ],
    }),
  ];

  if (blueprint.coverNote) {
    coverChildren.push(
      new Paragraph({
        spacing: { before: 160, after: 320 },
        shading: { type: ShadingType.CLEAR, color: "auto", fill: palette.surface },
        border: {
          left: { style: BorderStyle.SINGLE, size: 16, color: palette.border },
        },
        indent: { left: 160, right: 200 },
        children: [
          new TextRun({
            text: blueprint.coverNote,
            italics: true,
            size: 19,
            color: palette.muted,
            font: palette.bodyFont,
          }),
        ],
      })
    );
  }

  // Push structured 4-cell metadata sheet toward bottom of cover page
  coverChildren.push(
    new Paragraph({
      spacing: { before: blueprint.coverNote ? 2200 : 2800 },
      children: [],
    }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: { style: BorderStyle.SINGLE, size: 12, color: palette.ink },
        bottom: { style: BorderStyle.SINGLE, size: 6, color: palette.border },
        left: noBorder,
        right: noBorder,
        insideHorizontal: noBorder,
        insideVertical: noBorder,
      },
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            ["AUDIENCIA", blueprint.audience],
            ["TONO", blueprint.tone],
            ["EXTENSIÓN", extensionLabel],
            ["FECHA", dateLabel],
          ].map(
            ([label, value]) =>
              new TableCell({
                width: { size: 25, type: WidthType.PERCENTAGE },
                borders: {
                  top: noBorder,
                  bottom: noBorder,
                  left: noBorder,
                  right: noBorder,
                },
                margins: { top: 140, bottom: 140, left: 80, right: 120 },
                children: [
                  new Paragraph({
                    spacing: { after: 50 },
                    children: [
                      new TextRun({
                        text: label,
                        bold: true,
                        size: 14,
                        color: palette.subtle,
                        font: palette.bodyFont,
                        characterSpacing: 30,
                      }),
                    ],
                  }),
                  new Paragraph({
                    children: [
                      new TextRun({
                        text: value,
                        size: 17,
                        color: palette.ink,
                        font: palette.bodyFont,
                      }),
                    ],
                  }),
                ],
              })
          ),
        }),
      ],
    })
  );

  // === SECTION 2: Editorial TOC + Body with Running Header/Footer ===
  const bodyChildren: (Paragraph | Table)[] = [];

  bodyChildren.push(
    new Paragraph({
      spacing: { before: 80, after: 160 },
      border: {
        top: { style: BorderStyle.SINGLE, size: 12, color: palette.accent },
      },
      children: [
        new TextRun({
          text: "ÍNDICE DE CONTENIDOS",
          bold: true,
          size: 18,
          color: palette.accent,
          font: palette.bodyFont,
          characterSpacing: 50,
        }),
      ],
    })
  );

  const tocEntries: string[] = blueprint.sections.map((s) => s.title);
  if (/##\s+Tablas y visuales de apoyo/i.test(body)) {
    tocEntries.push("Tablas y visuales de apoyo");
  }
  if (/##\s+Glosario/i.test(body) || blueprint.glossary.length > 0) {
    tocEntries.push("Glosario");
  }

  tocEntries.forEach((title, idx) => {
    bodyChildren.push(
      new Paragraph({
        spacing: { before: 40, after: 70 },
        border: {
          bottom: { style: BorderStyle.DOTTED, size: 4, color: palette.borderSubtle },
        },
        children: [
          new TextRun({
            text: `${formatEditorialIndex(idx + 1)}   `,
            bold: true,
            size: 18,
            color: palette.highlight,
            font: "Consolas",
          }),
          new TextRun({
            text: title,
            size: 20,
            color: palette.ink,
            font: palette.bodyFont,
          }),
        ],
      })
    );
  });

  bodyChildren.push(new Paragraph({ children: [new PageBreak()] }));

  // Parse body markdown
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  let i = 0;
  let sectionCounter = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i++;
      continue;
    }

    // Inline SVG blocks cannot render natively inside docx XML: clean restrained note
    if (/^<svg[\s>]/i.test(trimmed)) {
      while (i < lines.length) {
        const hitEnd = /<\/svg>/i.test(lines[i]);
        i++;
        if (hitEnd) break;
      }
      bodyChildren.push(
        new Paragraph({
          spacing: { before: 140, after: 140 },
          shading: { type: ShadingType.CLEAR, color: "auto", fill: palette.surface },
          border: {
            left: { style: BorderStyle.SINGLE, size: 12, color: palette.border },
          },
          indent: { left: 160, right: 160 },
          children: [
            new TextRun({
              text: "Visual vectorial disponible en la versión HTML / Impresión A4 de este documento.",
              italics: true,
              size: 18,
              color: palette.muted,
              font: palette.bodyFont,
            }),
          ],
        })
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      bodyChildren.push(
        new Paragraph({
          spacing: { before: 160, after: 160 },
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 4, color: palette.borderSubtle },
          },
          children: [],
        })
      );
      i++;
      continue;
    }

    // Fenced code block
    if (/^```/.test(trimmed)) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      bodyChildren.push(
        new Paragraph({
          spacing: { before: 120, after: 120 },
          shading: { type: ShadingType.CLEAR, color: "auto", fill: palette.surface },
          border: {
            left: { style: BorderStyle.SINGLE, size: 16, color: palette.highlight },
            top: { style: BorderStyle.SINGLE, size: 4, color: palette.borderSubtle },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: palette.borderSubtle },
            right: { style: BorderStyle.SINGLE, size: 4, color: palette.borderSubtle },
          },
          indent: { left: 160, right: 160 },
          children: codeLines.flatMap((line, idx) => [
            new TextRun({
              text: line,
              font: "Consolas",
              size: 17,
              color: palette.ink,
            }),
            ...(idx < codeLines.length - 1 ? [new TextRun({ break: 1 })] : []),
          ]),
        })
      );
      continue;
    }

    // Headings (with numbered editorial prefix on H2)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2].trim().replace(/\*\*/g, "");
      const headingLevel =
        level === 1
          ? HeadingLevel.HEADING_1
          : level === 2
            ? HeadingLevel.HEADING_2
            : level === 3
              ? HeadingLevel.HEADING_3
              : HeadingLevel.HEADING_4;

      if (level === 2) {
        sectionCounter += 1;
        bodyChildren.push(
          new Paragraph({
            heading: headingLevel,
            keepNext: true,
            spacing: { before: 300, after: 120 },
            border: {
              bottom: { style: BorderStyle.SINGLE, size: 8, color: palette.border },
            },
            children: [
              new TextRun({
                text: `${formatEditorialIndex(sectionCounter)}  `,
                bold: true,
                size: 20,
                color: palette.highlight,
                font: "Consolas",
              }),
              new TextRun({
                text,
                bold: true,
                size: 28,
                color: palette.ink,
                font: palette.headingFont,
              }),
            ],
          })
        );
      } else {
        bodyChildren.push(
          new Paragraph({
            heading: headingLevel,
            keepNext: true,
            spacing: {
              before: level === 1 ? 260 : 200,
              after: level === 1 ? 110 : 75,
            },
            children: [
              new TextRun({
                text: level === 4 ? text.toUpperCase() : text,
                bold: true,
                size: level === 1 ? 34 : level === 3 ? 23 : 18,
                color: level === 3 ? palette.accent : palette.muted,
                font: level === 4 ? palette.bodyFont : palette.headingFont,
                characterSpacing: level === 4 ? 20 : undefined,
              }),
            ],
          })
        );
      }
      i++;
      continue;
    }

    // Markdown table
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])
    ) {
      const headers = parseTableCells(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (
        i < lines.length &&
        lines[i].trim().includes("|") &&
        !lines[i].trim().startsWith("#")
      ) {
        rows.push(parseTableCells(lines[i]));
        i++;
      }
      bodyChildren.push(buildDocxTable(headers, rows, palette));
      bodyChildren.push(new Paragraph({ spacing: { after: 120 }, children: [] }));
      continue;
    }

    // Blockquote / callout
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      bodyChildren.push(
        new Paragraph({
          spacing: { before: 140, after: 140, line: 276 },
          shading: { type: ShadingType.CLEAR, color: "auto", fill: palette.accentSoft },
          border: {
            left: { style: BorderStyle.SINGLE, size: 18, color: palette.accent },
            top: { style: BorderStyle.SINGLE, size: 4, color: palette.borderSubtle },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: palette.borderSubtle },
            right: { style: BorderStyle.SINGLE, size: 4, color: palette.borderSubtle },
          },
          indent: { left: 220, right: 180 },
          children: parseInlineRuns(quoteLines.join(" "), palette, 19, palette.ink),
        })
      );
      continue;
    }

    // Unordered list / checklist
    if (/^[-*+]\s+/.test(trimmed)) {
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^[-*+]\s+/, "");
        const check = itemText.match(/^\[([ xX])\]\s+(.*)$/);
        if (check) {
          const checked = check[1].toLowerCase() === "x";
          bodyChildren.push(
            new Paragraph({
              spacing: { after: 60, line: 268 },
              indent: { left: 300 },
              children: [
                new TextRun({
                  text: checked ? "☑  " : "☐  ",
                  bold: true,
                  size: 19,
                  color: palette.accent,
                  font: palette.bodyFont,
                }),
                ...parseInlineRuns(check[2], palette, 20, palette.ink),
              ],
            })
          );
        } else {
          bodyChildren.push(
            new Paragraph({
              bullet: { level: 0 },
              spacing: { after: 60, line: 268 },
              children: parseInlineRuns(itemText, palette, 20, palette.ink),
            })
          );
        }
        i++;
      }
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      let num = 1;
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^\d+\.\s+/, "");
        bodyChildren.push(
          new Paragraph({
            spacing: { after: 60, line: 268 },
            indent: { left: 300 },
            children: [
              new TextRun({
                text: `${formatEditorialIndex(num++)}  `,
                bold: true,
                size: 18,
                color: palette.highlight,
                font: "Consolas",
              }),
              ...parseInlineRuns(itemText, palette, 20, palette.ink),
            ],
          })
        );
        i++;
      }
      continue;
    }

    // Paragraph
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
      bodyChildren.push(
        new Paragraph({
          alignment: AlignmentType.LEFT,
          spacing: { after: 115, line: 282 },
          widowControl: true,
          children: parseInlineRuns(paraLines.join(" "), palette, 20, palette.ink),
        })
      );
    }
  }

  const runningHeader = new Header({
    children: [
      new Paragraph({
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 4, color: palette.borderSubtle },
        },
        spacing: { after: 100 },
        children: [
          new TextRun({
            text: blueprint.title,
            size: 15,
            color: palette.subtle,
            font: palette.bodyFont,
          }),
          new TextRun({
            text: "   ·   VÉRTICE",
            bold: true,
            size: 14,
            color: palette.accent,
            font: palette.bodyFont,
            characterSpacing: 30,
          }),
        ],
      }),
    ],
  });

  const runningFooter = new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        border: {
          top: { style: BorderStyle.SINGLE, size: 4, color: palette.borderSubtle },
        },
        spacing: { before: 100 },
        children: [
          new TextRun({
            text: `Preparado con Vértice · ${dateLabel}   —   Página `,
            size: 15,
            color: palette.subtle,
            font: palette.bodyFont,
          }),
          new TextRun({
            children: [PageNumber.CURRENT],
            size: 15,
            bold: true,
            color: palette.ink,
            font: palette.bodyFont,
          }),
          new TextRun({
            text: " de ",
            size: 15,
            color: palette.subtle,
            font: palette.bodyFont,
          }),
          new TextRun({
            children: [PageNumber.TOTAL_PAGES],
            size: 15,
            color: palette.ink,
            font: palette.bodyFont,
          }),
        ],
      }),
    ],
  });

  const pageA4 = {
    size: {
      width: 11906, // 210 mm
      height: 16838, // 297 mm
    },
    margin: {
      top: 1020, // ~18 mm
      right: 1020,
      bottom: 1020,
      left: 1020,
      header: 520,
      footer: 520,
    },
  };

  const doc = new Document({
    title: blueprint.title,
    description: blueprint.executiveSummaryGoal,
    creator: "Vértice",
    sections: [
      {
        properties: { page: pageA4 },
        children: coverChildren,
      },
      {
        properties: { page: pageA4 },
        headers: { default: runningHeader },
        footers: { default: runningFooter },
        children: bodyChildren,
      },
    ],
  });

  return Buffer.from(await Packer.toBuffer(doc));
}
