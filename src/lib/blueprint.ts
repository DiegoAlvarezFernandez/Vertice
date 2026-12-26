import type {
  BlueprintFileSpec,
  DocumentBlueprint,
  DocumentSectionSpec,
  DocumentTargetFormat,
  GlossaryTerm,
  ProjectBlueprint,
  ProjectType,
} from "../types";
import { validateUploadPath } from "./projectRules";

export interface DependencyNode {
  id: string;
  dependsOn: string[];
}

export interface TopologicalWaveResult<T extends DependencyNode> {
  waves: T[][];
  brokenEdges: { from: string; to: string }[];
}

const VALID_DOC_FORMATS = new Set<DocumentTargetFormat>(["pdf", "docx", "html", "md"]);

export function slugifyHeading(raw: string): string {
  const cleaned = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
  return cleaned || "seccion";
}

export function inferPreferredFloor(filePath: string): number {
  const lower = filePath.toLowerCase();
  if (/(test|spec)\./.test(lower) || lower.includes("/tests/")) return 6;
  if (/(\.css|\.scss|\.html|\.tsx|\.jsx|ui|component)/.test(lower)) return 2;
  if (/(api|server|route|controller|service|db|schema|model|sql|datos|visual)/.test(lower)) return 4;
  if (/(package\.json|tsconfig|config|readme|docker|documento\.md)/.test(lower)) return 5;
  return 3;
}

export function detectTargetFormatFromGoal(goal: string): DocumentTargetFormat {
  const lower = goal.toLowerCase();
  if (/\b(docx|word)\b/.test(lower)) return "docx";
  if (/\b(markdown|\.md\b)\b/.test(lower)) return "md";
  if (/\b(html|web|p[áa]gina)\b/.test(lower)) return "html";
  return "pdf";
}

export function detectDependencyCycles<T extends DependencyNode>(items: T[]): string[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const state = new Map<string, 0 | 1 | 2>(); // 0 unvisited, 1 visiting, 2 done
  const stack: string[] = [];
  const cycles: string[] = [];

  const dfs = (id: string) => {
    state.set(id, 1);
    stack.push(id);
    const node = byId.get(id);
    if (node) {
      for (const dep of node.dependsOn) {
        if (!byId.has(dep)) continue;
        const depState = state.get(dep) ?? 0;
        if (depState === 1) {
          const idx = stack.indexOf(dep);
          const loop = [...stack.slice(idx), dep].join(" -> ");
          if (!cycles.includes(loop)) cycles.push(loop);
        } else if (depState === 0) {
          dfs(dep);
        }
      }
    }
    stack.pop();
    state.set(id, 2);
  };

  for (const item of items) {
    if ((state.get(item.id) ?? 0) === 0) dfs(item.id);
  }
  return cycles;
}

/**
 * Groups nodes into parallel-safe topological waves using Kahn's algorithm.
 * Unknown or self-referential dependencies are ignored. When a cycle exists:
 * - mode "throw": throws an Error listing the detected cycles
 * - mode "break": deterministically breaks remaining cycle edges and records them
 */
export function orderIntoTopologicalWaves<T extends DependencyNode>(
  items: T[],
  options: { onCycle?: "throw" | "break" } = {}
): TopologicalWaveResult<T> {
  const onCycle = options.onCycle ?? "break";
  if (items.length === 0) return { waves: [], brokenEdges: [] };

  const idSet = new Set(items.map((i) => i.id));
  const byId = new Map(items.map((i) => [i.id, i]));
  const brokenEdges: { from: string; to: string }[] = [];

  // Deduplicate and drop unknown / self dependencies
  const depsMap = new Map<string, Set<string>>();
  for (const item of items) {
    const clean = new Set<string>();
    for (const dep of item.dependsOn) {
      if (dep !== item.id && idSet.has(dep)) clean.add(dep);
    }
    depsMap.set(item.id, clean);
  }

  if (onCycle === "throw") {
    const normalized = items.map((item) => ({
      id: item.id,
      dependsOn: Array.from(depsMap.get(item.id) ?? []),
    }));
    const cycles = detectDependencyCycles(normalized);
    if (cycles.length > 0) {
      throw new Error(`Dependencias circulares detectadas: ${cycles.join("; ")}`);
    }
  }

  const remaining = new Set(items.map((i) => i.id));
  const waves: T[][] = [];

  while (remaining.size > 0) {
    const ready: T[] = [];
    for (const id of remaining) {
      const deps = depsMap.get(id)!;
      let blocked = false;
      for (const dep of deps) {
        if (remaining.has(dep)) {
          blocked = true;
          break;
        }
      }
      if (!blocked) ready.push(byId.get(id)!);
    }

    if (ready.length === 0) {
      // Deterministic cycle break: release the remaining node with fewest unsatisfied deps
      let pickId = "";
      let minDeps = Number.POSITIVE_INFINITY;
      for (const id of remaining) {
        const count = Array.from(depsMap.get(id)!).filter((d) => remaining.has(d)).length;
        if (count < minDeps) {
          minDeps = count;
          pickId = id;
        }
      }
      const deps = depsMap.get(pickId)!;
      for (const dep of Array.from(deps)) {
        if (remaining.has(dep)) {
          brokenEdges.push({ from: pickId, to: dep });
          deps.delete(dep);
        }
      }
      ready.push(byId.get(pickId)!);
    }

    waves.push(ready);
    for (const item of ready) remaining.delete(item.id);
  }

  return { waves, brokenEdges };
}

function normalizeGlossary(raw: unknown): GlossaryTerm[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: GlossaryTerm[] = [];
  for (const entry of raw.slice(0, 20)) {
    if (!entry || typeof entry !== "object") continue;
    const term = typeof (entry as { term?: unknown }).term === "string"
      ? (entry as { term: string }).term.trim().slice(0, 80)
      : "";
    const definition = typeof (entry as { definition?: unknown }).definition === "string"
      ? (entry as { definition: string }).definition.trim().slice(0, 240)
      : "";
    if (!term || !definition) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ term, definition });
  }
  return out;
}

export function normalizeDocumentBlueprint(
  raw: unknown,
  fallbackGoal: string
): DocumentBlueprint {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const title =
    typeof obj.title === "string" && obj.title.trim()
      ? obj.title.trim().slice(0, 140)
      : fallbackGoal.trim().slice(0, 100) || "Documento Ejecutivo";
  const subtitle =
    typeof obj.subtitle === "string" && obj.subtitle.trim()
      ? obj.subtitle.trim().slice(0, 200)
      : undefined;
  const audience =
    typeof obj.audience === "string" && obj.audience.trim()
      ? obj.audience.trim().slice(0, 160)
      : "Dirección y equipo interesado";
  const tone =
    typeof obj.tone === "string" && obj.tone.trim()
      ? obj.tone.trim().slice(0, 120)
      : "Profesional, claro y directo";
  const rawFormat = typeof obj.targetFormat === "string" ? obj.targetFormat.toLowerCase() : "";
  const targetFormat: DocumentTargetFormat = VALID_DOC_FORMATS.has(rawFormat as DocumentTargetFormat)
    ? (rawFormat as DocumentTargetFormat)
    : detectTargetFormatFromGoal(fallbackGoal);
  const rawWordCount = Number(obj.targetWordCount);
  const targetWordCount = Number.isFinite(rawWordCount) && rawWordCount >= 300
    ? Math.min(12000, Math.round(rawWordCount))
    : 1800;
  const executiveSummaryGoal =
    typeof obj.executiveSummaryGoal === "string" && obj.executiveSummaryGoal.trim()
      ? obj.executiveSummaryGoal.trim().slice(0, 320)
      : "Sintetizar el objetivo, hallazgos clave, decisiones y próximos pasos del documento.";
  const coverNote =
    typeof obj.coverNote === "string" && obj.coverNote.trim()
      ? obj.coverNote.trim().slice(0, 220)
      : undefined;

  const glossary = normalizeGlossary(obj.glossary);

  const rawSections = Array.isArray(obj.sections) ? obj.sections : [];
  const usedIds = new Set<string>();
  const sections: DocumentSectionSpec[] = [];

  for (const item of rawSections.slice(0, 12)) {
    if (!item || typeof item !== "object") continue;
    const s = item as Record<string, unknown>;
    const secTitle = typeof s.title === "string" ? s.title.trim().slice(0, 120) : "";
    if (!secTitle) continue;
    const baseId = slugifyHeading(
      typeof s.id === "string" && s.id.trim() ? s.id : secTitle
    );
    let id = baseId;
    let suffix = 2;
    while (usedIds.has(id)) {
      id = `${baseId}-${suffix++}`;
    }
    usedIds.add(id);

    const rawEst = Number(s.estimatedWords);
    const estimatedWords = Number.isFinite(rawEst) && rawEst >= 60
      ? Math.min(2500, Math.round(rawEst))
      : 280;

    const dependsOn = Array.isArray(s.dependsOn)
      ? s.dependsOn
          .filter((d): d is string => typeof d === "string" && d.trim().length > 0)
          .map((d) => slugifyHeading(d))
      : [];

    sections.push({
      id,
      title: secTitle,
      objective:
        typeof s.objective === "string" && s.objective.trim()
          ? s.objective.trim().slice(0, 300)
          : `Desarrollar "${secTitle}" con claridad y rigor.`,
      estimatedWords,
      dependsOn,
      requiresTable: Boolean(s.requiresTable),
      requiresVisual: Boolean(s.requiresVisual),
    });
  }

  // Ensure at least a solid editorial skeleton if the model returned too few sections
  if (sections.length === 0) {
    sections.push(
      {
        id: "resumen-ejecutivo",
        title: "Resumen ejecutivo",
        objective: executiveSummaryGoal,
        estimatedWords: 220,
        dependsOn: [],
        requiresTable: false,
        requiresVisual: false,
      },
      {
        id: "contexto-y-objetivos",
        title: "Contexto y objetivos",
        objective: "Encuadrar el problema, el alcance y los criterios de éxito.",
        estimatedWords: 320,
        dependsOn: [],
        requiresTable: false,
        requiresVisual: false,
      },
      {
        id: "desarrollo-y-propuesta",
        title: "Desarrollo y propuesta principal",
        objective: "Desarrollar la solución o contenido solicitado por el usuario con estructura clara.",
        estimatedWords: 480,
        dependsOn: ["contexto-y-objetivos"],
        requiresTable: true,
        requiresVisual: true,
      },
      {
        id: "plan-de-accion",
        title: "Plan de acción y próximos pasos",
        objective: "Definir hitos, responsables, riesgos y datos pendientes de confirmar.",
        estimatedWords: 280,
        dependsOn: ["desarrollo-y-propuesta"],
        requiresTable: true,
        requiresVisual: false,
      }
    );
  }

  // Keep only valid section IDs in dependsOn
  const validIds = new Set(sections.map((s) => s.id));
  for (const section of sections) {
    section.dependsOn = Array.from(
      new Set(section.dependsOn.filter((d) => d !== section.id && validIds.has(d)))
    );
  }

  return {
    title,
    subtitle,
    audience,
    tone,
    targetFormat,
    targetWordCount,
    executiveSummaryGoal,
    coverNote,
    glossary,
    sections,
  };
}

/**
 * Validates and normalizes a raw ProjectBlueprint returned by Floor 1.
 * Accepts either a full blueprint object or a legacy PlanEntry[] array.
 */
export function normalizeProjectBlueprint(
  raw: unknown,
  projectType: ProjectType,
  fallbackGoal: string
): ProjectBlueprint {
  const isLegacyArray = Array.isArray(raw);
  const obj = !isLegacyArray && raw && typeof raw === "object"
    ? (raw as Record<string, unknown>)
    : {};

  const rawFiles = isLegacyArray
    ? raw
    : Array.isArray(obj.files)
      ? obj.files
      : [];

  const files: BlueprintFileSpec[] = [];
  const seen = new Set<string>();
  const pathByLower = new Map<string, string>();

  for (const item of rawFiles.slice(0, 12)) {
    if (!item || typeof item !== "object") continue;
    const f = item as Record<string, unknown>;
    if (typeof f.path !== "string" || typeof f.purpose !== "string") continue;
    const checked = validateUploadPath(f.path);
    if (!checked.ok) continue;
    const key = checked.path.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    pathByLower.set(key, checked.path);

    const rawFloor = Number(f.floor);
    const floor = Number.isInteger(rawFloor) && rawFloor >= 1 && rawFloor <= 6
      ? rawFloor
      : inferPreferredFloor(checked.path);

    const dependsOn = Array.isArray(f.dependsOn)
      ? f.dependsOn.filter((d): d is string => typeof d === "string" && d.trim().length > 0)
      : [];

    files.push({
      path: checked.path,
      purpose: f.purpose.trim().slice(0, 320),
      floor,
      dependsOn,
    });
  }

  // Filter dependsOn to valid normalized paths in this blueprint
  for (const file of files) {
    const cleanDeps: string[] = [];
    for (const rawDep of file.dependsOn) {
      const checked = validateUploadPath(rawDep);
      if (!checked.ok) continue;
      const canonical = pathByLower.get(checked.path.toLowerCase());
      if (canonical && canonical !== file.path && !cleanDeps.includes(canonical)) {
        cleanDeps.push(canonical);
      }
    }
    file.dependsOn = cleanDeps;
  }

  const rawConv = obj.conventions && typeof obj.conventions === "object"
    ? (obj.conventions as Record<string, unknown>)
    : {};

  const conventions = {
    naming: typeof rawConv.naming === "string" && rawConv.naming.trim()
      ? rawConv.naming.trim().slice(0, 260)
      : undefined,
    cssTokensOrRoutes:
      typeof rawConv.cssTokensOrRoutes === "string" && rawConv.cssTokensOrRoutes.trim()
        ? rawConv.cssTokensOrRoutes.trim().slice(0, 360)
        : undefined,
    glossary: normalizeGlossary(rawConv.glossary),
  };

  if (projectType === "document") {
    const document = normalizeDocumentBlueprint(obj.document ?? obj, fallbackGoal);
    const docFiles: BlueprintFileSpec[] = files.length > 0
      ? files
      : [
          { path: "styles.css", purpose: "Sistema visual editorial A4 e impresión", floor: 2, dependsOn: [] },
          { path: "documento.md", purpose: "Documento fuente completo en Markdown", floor: 5, dependsOn: ["styles.css"] },
          { path: "documento.html", purpose: "Documento autocontenido para lectura e impresión A4", floor: 5, dependsOn: ["styles.css", "documento.md"] },
        ];
    return {
      files: docFiles,
      conventions: {
        ...conventions,
        glossary: conventions.glossary.length > 0 ? conventions.glossary : document.glossary,
      },
      document,
    };
  }

  return {
    files,
    conventions,
  };
}

/**
 * Extracts a compact structural summary (exported signatures, interfaces/types,
 * classes, HTTP routes, fetch endpoints, SQL tables/fields, CSS tokens, HTML IDs,
 * Markdown headings) from a file for cross-wave contracts and modify-mode coherence.
 */
export function extractFileOutlineSummary(content: string, filePath: string, maxChars = 1400): string {
  if (!content.trim()) return "";
  const lower = filePath.toLowerCase();
  const entries: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (line: string, limit = 36) => {
    const clean = line.replace(/\s+/g, " ").trim();
    if (!clean || entries.length >= limit || seen.has(clean)) return;
    seen.add(clean);
    entries.push(clean);
  };

  if (lower.endsWith(".md")) {
    for (const line of content.split(/\r?\n/)) {
      const m = line.match(/^(#{1,3})\s+(.+)$/);
      if (m) pushUnique(`${m[1]} ${m[2].trim()}`);
    }
  } else if (lower.endsWith(".css") || lower.endsWith(".scss")) {
    const vars = Array.from(new Set(content.match(/--[a-zA-Z0-9_-]+\s*:/g) ?? []))
      .slice(0, 24)
      .map((v) => v.replace(":", "").trim());
    if (vars.length > 0) pushUnique(`Variables CSS: ${vars.join(", ")}`);
    const classes = Array.from(new Set(content.match(/\.[a-zA-Z][a-zA-Z0-9_-]{2,}/g) ?? []))
      .slice(0, 24);
    if (classes.length > 0) pushUnique(`Clases: ${classes.join(", ")}`);
  } else if (lower.endsWith(".html") || lower.endsWith(".htm")) {
    const ids = Array.from(new Set(content.match(/\bid=["']([^"']+)["']/g) ?? []))
      .slice(0, 20)
      .map((s) => s.replace(/^id=["']|["']$/g, ""));
    if (ids.length > 0) pushUnique(`IDs HTML: ${ids.join(", ")}`);
    const title = content.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim();
    if (title) pushUnique(`Título: ${title}`);
    const fetches = Array.from(
      new Set(
        Array.from(content.matchAll(/fetch\(\s*["'`](\/api\/[^"'`]+)["'`]/g)).map((m) => m[1])
      )
    ).slice(0, 12);
    if (fetches.length > 0) pushUnique(`Endpoints consumidos: ${fetches.join(", ")}`);
  } else if (lower.endsWith(".sql")) {
    for (const m of content.matchAll(
      /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`[]?([a-zA-Z0-9_.-]+)["`\]]?\s*\(([\s\S]*?)\)\s*;/gi
    )) {
      const table = m[1];
      const cols = m[2]
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part && !/^(PRIMARY|FOREIGN|UNIQUE|CHECK|CONSTRAINT|INDEX)\b/i.test(part))
        .map((part) => part.split(/\s+/).slice(0, 2).join(" "))
        .slice(0, 16);
      pushUnique(`SQL TABLE ${table}: ${cols.join(", ")}`);
    }
  } else {
    // 1. Exported / top-level function, method, class, and const signatures (supports multi-line headers)
    for (const m of content.matchAll(
      /^[ \t]*(export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|abstract\s+class)\s+[A-Za-z0-9_]+(?:<[^>\n]+>)?(?:\s*\([^)]*\))?(?:\s*:\s*[^{;\n]+)?)/gm
    )) {
      pushUnique(m[1].replace(/\{$/, "").trim().slice(0, 220));
    }
    // 2. Public interface / type contracts (compact single-line body)
    for (const m of content.matchAll(
      /^[ \t]*(export\s+(?:interface|type)\s+[A-Za-z0-9_]+(?:<[^>\n]+>)?(?:\s+extends\s+[^{;\n]+)?(?:\s*\{[^}]{0,220}\}|\s*=\s*[^;\n]{1,180}))/gm
    )) {
      pushUnique(m[1].trim().slice(0, 240));
    }
    // 3. Exported constants & Python defs/classes
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (
        /^(export\s+const\s+[A-Za-z0-9_]+\s*(?::[^=]+)?=|async\s+function\s+[A-Za-z0-9_]+|function\s+[A-Za-z0-9_]+|class\s+[A-Za-z0-9_]+|interface\s+[A-Za-z0-9_]+|type\s+[A-Za-z0-9_]+\s*=|(?:async\s+)?def\s+[A-Za-z0-9_]+\s*\([^)]*\))/.test(
          trimmed
        ) &&
        trimmed.length <= 200
      ) {
        pushUnique(trimmed.replace(/\{$/, "").trim());
      }
    }
    // 4. HTTP routes (Express/Fastify/Hono style)
    const routes = Array.from(
      new Set(
        Array.from(
          content.matchAll(/\b(?:app|router|server)\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]/gi)
        ).map((m) => `${m[1].toUpperCase()} ${m[2]}`)
      )
    ).slice(0, 20);
    if (routes.length > 0) pushUnique(`Rutas HTTP: ${routes.join(", ")}`);

    // 5. Client fetch calls to /api/...
    const fetches = Array.from(
      new Set(
        Array.from(content.matchAll(/\b(?:fetch|apiFetch)\(\s*["'`](\/api\/[^"'`]+)["'`]/g)).map(
          (m) => m[1]
        )
      )
    ).slice(0, 16);
    if (fetches.length > 0) pushUnique(`Fetch API: ${fetches.join(", ")}`);

    // 6. Embedded SQL CREATE TABLE statements inside code
    for (const m of content.matchAll(
      /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`[]?([a-zA-Z0-9_.-]+)["`\]]?\s*\(([\s\S]*?)\)/gi
    )) {
      const table = m[1];
      const cols = m[2]
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part && !/^(PRIMARY|FOREIGN|UNIQUE|CHECK|CONSTRAINT|INDEX)\b/i.test(part))
        .map((part) => part.split(/\s+/)[0])
        .slice(0, 12);
      pushUnique(`Tabla SQL ${table}(${cols.join(", ")})`);
    }
  }

  return entries.join("\n").slice(0, maxChars).trim();
}

export interface WaveContextDigestOptions {
  /** Direct dependsOn file paths for the target file being drafted/modified. */
  priorityPaths?: string[];
  /** Maximum character budget for the returned digest (default 8000). */
  maxChars?: number;
}

export function buildWaveContextDigest(
  completed: { path: string; purpose?: string; content: string }[],
  blueprint?: ProjectBlueprint,
  options: WaveContextDigestOptions = {}
): string {
  const maxChars = options.maxChars ?? 8000;
  const prioritySet = new Set(
    (options.priorityPaths ?? []).map((p) => p.toLowerCase())
  );
  const parts: string[] = [];

  if (blueprint?.conventions.naming) {
    parts.push(`Convenciones de nombres: ${blueprint.conventions.naming}`);
  }
  if (blueprint?.conventions.cssTokensOrRoutes) {
    parts.push(`Tokens CSS / rutas compartidas: ${blueprint.conventions.cssTokensOrRoutes}`);
  }
  const glossary = blueprint?.conventions.glossary ?? blueprint?.document?.glossary ?? [];
  if (glossary.length > 0) {
    parts.push(
      `Glosario:\n${glossary.slice(0, 12).map((g) => `- ${g.term}: ${g.definition}`).join("\n")}`
    );
  }
  if (completed.length > 0) {
    const prioritized = [...completed].sort((a, b) => {
      const aPri = prioritySet.has(a.path.toLowerCase()) ? 0 : 1;
      const bPri = prioritySet.has(b.path.toLowerCase()) ? 0 : 1;
      return aPri - bPri;
    });

    const summaries = prioritized
      .map((item) => {
        const isDirectDep = prioritySet.has(item.path.toLowerCase());
        const outlineLimit = isDirectDep ? 1400 : 520;
        const outline = extractFileOutlineSummary(item.content, item.path, outlineLimit);
        const tag = isDirectDep ? " [dependencia directa]" : "";
        return outline
          ? `### ${item.path}${tag}${item.purpose ? ` (${item.purpose})` : ""}\n${outline}`
          : `### ${item.path}${tag}${item.purpose ? ` — ${item.purpose}` : ""}`;
      })
      .join("\n\n");
    parts.push(`Contratos y salidas de oleadas previas:\n${summaries}`);
  }

  return parts.join("\n\n").slice(0, maxChars);
}
