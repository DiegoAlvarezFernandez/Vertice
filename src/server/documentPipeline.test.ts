import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActivityEvent, TokenUsage } from "../types";
import { AGENT_ROLES } from "../lib/projectRules";
import { StrictFloorAgentPool } from "./agentPool";
import {
  runDocumentBuildFloors,
  runDocumentFloor1Plan,
  runDocumentFloor6Audit,
  type DocumentPipelineHost,
} from "./documentPipeline";
import { buildDocxBuffer } from "./docxExporter";

function createMockHost(
  activities: Omit<ActivityEvent, "id" | "ts">[],
  usages: TokenUsage[],
  options: { brokenInitialDraft?: boolean } = {}
): DocumentPipelineHost {
  const pool = new StrictFloorAgentPool(AGENT_ROLES);
  let draftCalls = 0;

  return {
    pool,
    handoffMs: 0,
    isCancelled: () => false,
    runLimited: (task) => task(),
    onActivity: (event) => activities.push(event),
    onUsage: (usage) => usages.push(usage),
    onBroadcast: () => {},
    llm: {
      generateJson: async <T,>(_sys: string, _prompt: string) => {
        return {
          title: "Manual de Onboarding Técnico",
          subtitle: "Guía práctica para nuevas incorporaciones",
          audience: "Ingeniería",
          tone: "Claro y cercano",
          targetFormat: "docx",
          targetWordCount: 1000,
          executiveSummaryGoal: "Alinear los primeros 30 días de un desarrollador.",
          glossary: [{ term: "PR", definition: "Pull Request o solicitud de cambio." }],
          sections: [
            {
              id: "objetivos-iniciales",
              title: "Objetivos iniciales",
              objective: "Definir metas de la primera semana.",
              estimatedWords: 200,
              dependsOn: [],
              requiresTable: true,
              requiresVisual: true,
            },
            {
              id: "flujo-de-entrega",
              title: "Flujo de entrega",
              objective: "Explicar revisiones y despliegues.",
              estimatedWords: 220,
              dependsOn: ["objetivos-iniciales"],
            },
          ],
        } as T;
      },
      generateText: async ({ systemInstruction, prompt }) => {
        if (systemInstruction.includes("Planta 2")) {
          return `:root { --doc-accent: #0F4C81; }`;
        }
        if (systemInstruction.includes("Planta 3")) {
          draftCalls += 1;
          if (options.brokenInitialDraft && draftCalls === 1) {
            return `Contenido provisional Lorem ipsum sin terminar.`;
          }
          return `Texto operativo claro para la sección. Fecha exacta de incorporación: [dato pendiente de confirmar].`;
        }
        if (systemInstruction.includes("Planta 4")) {
          return [
            `### Checklist de arranque`,
            ``,
            `- [ ] Acceso al repositorio`,
            ``,
            `<svg viewBox="0 0 300 80" onload="evil()"><script>bad()</script><rect width="280" height="60" fill="#EFF6FF"/></svg>`,
          ].join("\n");
        }
        if (systemInstruction.includes("editor jefe en la Planta 6")) {
          return prompt
            .split("documento.md actual:\n")[1]
            .replace(/Lorem ipsum/gi, "texto revisado");
        }
        return "Documento bien estructurado, claro y sin datos inventados.";
      },
    },
  };
}

test("documentPipeline runs P1->P6 with strict floor specialization, handoffs, auto-repair, and valid DOCX", async () => {
  const activities: Omit<ActivityEvent, "id" | "ts">[] = [];
  const usages: TokenUsage[] = [];
  const host = createMockHost(activities, usages, { brokenInitialDraft: true });

  // Floor 1
  const blueprint = await runDocumentFloor1Plan(
    host,
    "job-doc-1",
    "Crea un manual de onboarding técnico en DOCX",
    ""
  );
  assert.ok(blueprint.document);
  assert.equal(blueprint.document.targetFormat, "docx");

  // Floors 2 -> 3 -> 4 -> 5
  const built = await runDocumentBuildFloors(
    host,
    "job-doc-1",
    "Crea un manual de onboarding técnico en DOCX",
    blueprint.document,
    ""
  );
  const paths = built.files.map((f) => f.path).sort();
  assert.deepEqual(paths, ["documento.html", "documento.md", "styles.css"]);
  assert.equal(built.primaryDeliverable.htmlPath, "documento.html");
  assert.equal(built.primaryDeliverable.mdPath, "documento.md");

  const htmlFile = built.files.find((f) => f.path === "documento.html")!;
  const mdFile = built.files.find((f) => f.path === "documento.md")!;
  assert.equal(/<script/i.test(htmlFile.content), false);
  assert.equal(/onload=/i.test(htmlFile.content), false);

  // Verify real elevator handoffs traversed 1->2->3->4->5->6
  const handoffPairs = activities
    .filter((e) => e.type === "agent_handoff")
    .map((e) => `${e.fromFloor}->${e.toFloor}`);
  assert.deepEqual(handoffPairs, ["1->2", "2->3", "3->4", "4->5", "5->6"]);

  // Floor 6 audit + 1-pass auto-repair removes Lorem ipsum
  const audited = await runDocumentFloor6Audit(
    host,
    "job-doc-1",
    "Crea un manual de onboarding técnico en DOCX",
    blueprint.document,
    mdFile.content,
    htmlFile.content,
    built.files.find((f) => f.path === "styles.css")?.content
  );
  assert.equal(audited.repaired, true);
  assert.equal(/lorem ipsum/i.test(audited.markdown), false);
  assert.equal(
    audited.report.findings.filter((f) => f.severity === "error").length,
    0
  );

  // Verify real binary DOCX output (ZIP header PK\x03\x04)
  const docxBuf = await buildDocxBuffer(blueprint.document, audited.markdown);
  assert.ok(docxBuf.byteLength > 2000);
  assert.equal(docxBuf[0], 0x50); // 'P'
  assert.equal(docxBuf[1], 0x4b); // 'K'
  assert.equal(docxBuf[2], 0x03);
  assert.equal(docxBuf[3], 0x04);
});

test("runDocumentFloor6Audit includes styles.css in static audit and reports accurate checkedFiles", async () => {
  const activities: Omit<ActivityEvent, "id" | "ts">[] = [];
  const usages: TokenUsage[] = [];
  const host = createMockHost(activities, usages);
  const blueprint = await runDocumentFloor1Plan(host, "job-doc-css", "Informe con CSS", "");
  const doc = blueprint.document!;
  const md = `# ${doc.title}\n\n## ${doc.sections[0].title}\n\nTexto válido y claro.\n\n## ${doc.sections[1].title}\n\nMás texto válido.`;
  const html = `<!doctype html><html><body><h1>${doc.title}</h1></body></html>`;

  const withBrokenCss = await runDocumentFloor6Audit(
    host,
    "job-doc-css",
    "Informe con CSS",
    doc,
    md,
    html,
    ":root { --doc-accent: #1D4ED8;"
  );
  assert.equal(withBrokenCss.report.checkedFiles, 3);
  assert.ok(
    withBrokenCss.report.findings.some((f) => f.file === "styles.css"),
    "Debe auditar styles.css cuando existe contenido CSS"
  );

  const withoutCss = await runDocumentFloor6Audit(
    host,
    "job-doc-css",
    "Informe sin CSS",
    doc,
    md,
    html
  );
  assert.equal(withoutCss.report.checkedFiles, 2);
});

test("documentPipeline emits yellow ActivityEvent warnings for sanitized/failed P4 SVGs and streams progress across P1-P6", async () => {
  const activities: Omit<ActivityEvent, "id" | "ts">[] = [];
  const usages: TokenUsage[] = [];
  const progressFloors = new Set<number>();
  const baseHost = createMockHost(activities, usages);
  const host: DocumentPipelineHost = {
    ...baseHost,
    onProgress: (ev) => {
      progressFloors.add(ev.floor);
    },
  };

  const blueprint = await runDocumentFloor1Plan(host, "job-doc-prog", "Informe completo", "");
  const built = await runDocumentBuildFloors(
    host,
    "job-doc-prog",
    "Informe completo",
    blueprint.document!,
    ""
  );
  await runDocumentFloor6Audit(
    host,
    "job-doc-prog",
    "Informe completo",
    blueprint.document!,
    built.files.find((f) => f.path === "documento.md")!.content,
    built.files.find((f) => f.path === "documento.html")!.content,
    built.files.find((f) => f.path === "styles.css")!.content
  );

  // Mock P4 returns <svg onload="evil()"><script>bad()</script>...</svg>, so warning must be recorded
  assert.ok(
    activities.some(
      (ev) =>
        ev.type === "floor_signal" &&
        ev.fromFloor === 4 &&
        ev.signal === "yellow" &&
        /sanitización SVG/i.test(ev.message ?? "")
    ),
    "Debe emitir advertencia ActivityEvent cuando sanitizeInlineSvg limpia un SVG inseguro en P4"
  );

  for (const floor of [1, 2, 3, 4, 6]) {
    assert.ok(progressFloors.has(floor), `Debe emitir eventos onProgress en Planta ${floor}`);
  }
});
