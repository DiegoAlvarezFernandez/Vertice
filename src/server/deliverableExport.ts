import JSZip from "jszip";
import type { PrimaryDeliverable, ProjectBlueprint } from "../types";
import { normalizeProjectBlueprint, slugifyHeading } from "../lib/blueprint";
import { sanitizeArchiveEntries } from "../lib/projectRules";
import { buildDocxBuffer } from "./docxExporter";

export interface ArchiveSourceEntry {
  path: string;
  isText: boolean;
  content: string;
  binaryBase64?: string;
}

export class DeliverableExportError extends Error {
  constructor(
    public statusCode: number,
    message: string
  ) {
    super(message);
  }
}

/**
 * Builds a DEFLATE-compressed ZIP archive after filtering out unsafe or duplicate paths.
 */
export async function buildJobArchiveBuffer(
  sourceFiles: ArchiveSourceEntry[],
  fileCount: number
): Promise<{ buffer: Buffer; skipped: string[] }> {
  if (fileCount === 0) {
    throw new DeliverableExportError(409, "Todavía no hay archivos para descargar.");
  }

  const { valid, skipped } = sanitizeArchiveEntries(sourceFiles);
  if (valid.length === 0) {
    throw new DeliverableExportError(
      409,
      "No hay archivos válidos y seguros para empaquetar."
    );
  }

  const zip = new JSZip();
  for (const { entry, path } of valid) {
    if (entry.isText) {
      zip.file(path, entry.content);
    } else if (entry.binaryBase64) {
      zip.file(path, Buffer.from(entry.binaryBase64, "base64"));
    }
  }

  const buffer = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return { buffer, skipped };
}

/**
 * Resolves the assembled Markdown or HTML A4 deliverable file for download or inline preview.
 */
export function resolveDeliverableFile(
  sourceFiles: ArchiveSourceEntry[],
  primary: PrimaryDeliverable | undefined,
  blueprintTitle: string | undefined,
  jobId: string,
  kind: "md" | "html"
): { filename: string; content: string; mediaType: string } {
  const preferredPath =
    kind === "md"
      ? (primary?.mdPath ?? "documento.md")
      : (primary?.htmlPath ?? primary?.path ?? "documento.html");

  const source = sourceFiles.find((f) => f.isText && f.path === preferredPath);
  if (!source || !source.content.trim()) {
    throw new DeliverableExportError(
      404,
      kind === "md"
        ? "Este proyecto no tiene un documento Markdown ensamblado."
        : "Este proyecto no tiene un documento HTML A4 ensamblado."
    );
  }

  const baseSlug = slugifyHeading(primary?.title ?? blueprintTitle ?? jobId).slice(0, 64);
  return {
    filename: `${baseSlug}.${kind}`,
    content: source.content,
    mediaType: kind === "md" ? "text/markdown; charset=utf-8" : "text/html; charset=utf-8",
  };
}

/**
 * Generates a real binary `.docx` deliverable from the assembled Markdown source.
 */
export async function buildJobDocxDeliverable(
  sourceFiles: ArchiveSourceEntry[],
  primary: PrimaryDeliverable | undefined,
  blueprint: ProjectBlueprint | undefined,
  goal: string,
  jobId: string
): Promise<{ filename: string; buffer: Buffer }> {
  const { content: markdown } = resolveDeliverableFile(
    sourceFiles,
    primary,
    blueprint?.document?.title,
    jobId,
    "md"
  );

  const docBlueprint =
    blueprint?.document ??
    normalizeProjectBlueprint(
      {
        title: primary?.title ?? goal.slice(0, 100),
        targetFormat: "docx",
      },
      "document",
      goal
    ).document!;

  const baseSlug = slugifyHeading(docBlueprint.title).slice(0, 64);
  const buffer = await buildDocxBuffer(docBlueprint, markdown);
  return {
    filename: `${baseSlug}.docx`,
    buffer,
  };
}
