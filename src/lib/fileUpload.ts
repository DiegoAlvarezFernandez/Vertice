import type { UploadFilePayload } from "../types";
import { isProbablyTextFile, shouldIgnorePath } from "./projectRules";

export function filterAndDedupeFiles(rawFiles: File[]): {
  accepted: File[];
  ignoredCount: number;
} {
  const seen = new Set<string>();
  const accepted: File[] = [];
  let ignoredCount = 0;

  for (const file of rawFiles) {
    const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    if (shouldIgnorePath(relPath)) {
      ignoredCount++;
      continue;
    }
    const key = relPath.toLowerCase();
    if (seen.has(key)) {
      ignoredCount++;
      continue;
    }
    seen.add(key);
    accepted.push(file);
  }
  return { accepted, ignoredCount };
}

export function getRelativePath(file: File): string {
  return (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
}

export async function readFilesToPayloads(files: File[]): Promise<UploadFilePayload[]> {
  return Promise.all(
    files.map(async (file) => {
      const path = getRelativePath(file);
      const isText = isProbablyTextFile(file.name, file.type);

      if (isText) {
        const text = await file.text();
        if (text.includes("\0")) {
          const buf = await file.arrayBuffer();
          return {
            path,
            mediaType: file.type || "application/octet-stream",
            size: file.size,
            isText: false,
            content: "",
            base64: arrayBufferToBase64(buf),
          };
        }
        return {
          path,
          mediaType: file.type || "text/plain",
          size: file.size,
          isText: true,
          content: text,
        };
      }

      const buf = await file.arrayBuffer();
      return {
        path,
        mediaType: file.type || "application/octet-stream",
        size: file.size,
        isText: false,
        content: "",
        base64: arrayBufferToBase64(buf),
      };
    })
  );
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}
