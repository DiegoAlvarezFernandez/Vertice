import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assembleDocumentHtml,
  assembleDocumentMarkdown,
  buildDefaultEditorialCss,
  renderSafeMarkdownToHtml,
  resolveDocumentTheme,
  runEditorialAudit,
  sanitizeInlineSvg,
} from "./documentAssembly";
import type { DocumentBlueprint } from "../types";

const SAMPLE_BLUEPRINT: DocumentBlueprint = {
  title: "Plan de Lanzamiento 2026",
  subtitle: "Guía operativa para producto y marketing",
  audience: "Dirección y equipo comercial",
  tone: "Ejecutivo y claro",
  targetFormat: "pdf",
  targetWordCount: 1200,
  executiveSummaryGoal: "Definir prioridades, entregables y riesgos del lanzamiento.",
  glossary: [{ term: "MVP", definition: "Producto mínimo viable." }],
  sections: [
    {
      id: "resumen-ejecutivo",
      title: "Resumen ejecutivo",
      objective: "Sintetizar objetivos y alcance.",
      estimatedWords: 200,
      dependsOn: [],
    },
    {
      id: "hoja-de-ruta",
      title: "Hoja de ruta",
      objective: "Listar hitos y dependencias.",
      estimatedWords: 280,
      dependsOn: ["resumen-ejecutivo"],
      requiresTable: true,
    },
  ],
};

test("sanitizeInlineSvg strips scripts, foreignObject, and event handlers", () => {
  const dirty = `<svg viewBox="0 0 100 40" onload="alert(1)"><script>evil()</script><foreignObject><div>no</div></foreignObject><rect width="80" height="20" onclick="x()" /></svg>`;
  const clean = sanitizeInlineSvg(dirty);
  assert.ok(clean.startsWith("<svg"));
  assert.equal(/<script/i.test(clean), false);
  assert.equal(/foreignObject/i.test(clean), false);
  assert.equal(/onload=/i.test(clean), false);
  assert.equal(/onclick=/i.test(clean), false);
  assert.match(clean, /<rect/);
});

test("renderSafeMarkdownToHtml escapes raw HTML XSS while rendering tables and pending fact badges", () => {
  const md = [
    "## Sección",
    "",
    "Texto con <script>alert(1)</script> y [dato pendiente de confirmar].",
    "",
    "| Métrica | Valor |",
    "| :--- | :--- |",
    "| Coste | [dato pendiente de confirmar] |",
  ].join("\n");

  const html = renderSafeMarkdownToHtml(md);
  assert.equal(html.includes("<script>"), false);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /class="doc-pending"/);
  assert.match(html, /<table class="doc-table">/);
});

test("renderSafeMarkdownToHtml marks numeric table columns with doc-num for tabular alignment", () => {
  const md = [
    "| Trimestre | Ingresos | Crecimiento |",
    "| :--- | ---: | ---: |",
    "| Q1 | 120.000 € | +14% |",
    "| Q2 | 148.500 € | +23,8% |",
  ].join("\n");

  const html = renderSafeMarkdownToHtml(md);
  assert.match(html, /<th class="doc-num">Ingresos<\/th>/);
  assert.match(html, /<th class="doc-num">Crecimiento<\/th>/);
  assert.match(html, /<td class="doc-num">120\.000 €<\/td>/);
  assert.equal(html.includes('<th class="doc-num">Trimestre</th>'), false);
});

test("resolveDocumentTheme selects coherent palettes per tone and falls back to executive", () => {
  const exec = resolveDocumentTheme("Ejecutivo y claro");
  assert.equal(exec.id, "executive");
  assert.equal(exec.ink, "#0F172A");
  assert.equal(exec.accent, "#1E3A8A");

  const editorial = resolveDocumentTheme("Editorial divulgativo y narrativo");
  assert.equal(editorial.id, "editorial");
  assert.equal(editorial.ink, "#18181B");
  assert.equal(editorial.accent, "#0F4C5C");
  assert.equal(editorial.highlight, "#9A6B2F");
  assert.equal(editorial.paper, "#FAF9F6");

  const technical = resolveDocumentTheme("Técnico de ingeniería de software");
  assert.equal(technical.id, "technical");
  assert.equal(technical.accent, "#334155");
  assert.equal(technical.highlight, "#1D4ED8");

  const fallback = resolveDocumentTheme("Cualquier cosa neutral");
  assert.equal(fallback.id, "executive");
  assert.equal(resolveDocumentTheme("").id, "executive");
});

test("assembleDocumentMarkdown and assembleDocumentHtml produce clean linked TOC and A4 print CSS", () => {
  const md = assembleDocumentMarkdown(
    SAMPLE_BLUEPRINT,
    {
      "resumen-ejecutivo": "Este plan cubre el alcance inicial. Presupuesto: [dato pendiente de confirmar].",
      "hoja-de-ruta": "### Fases\n\n- Preparación\n- Validación",
    },
    `<svg viewBox="0 0 200 60"><rect width="180" height="40" fill="#EFF6FF"/></svg>`
  );

  const html = assembleDocumentHtml(SAMPLE_BLUEPRINT, md, buildDefaultEditorialCss());
  assert.match(html, /href="#resumen-ejecutivo"/);
  assert.match(html, /id="resumen-ejecutivo"/);
  assert.match(html, /href="#hoja-de-ruta"/);
  assert.match(html, /id="hoja-de-ruta"/);
  assert.match(html, /@media print/);
  assert.match(html, /break-inside: avoid/);
  assert.match(html, /data-doc-theme="executive"/);
  assert.match(html, /class="doc-toc-num">01</);
  assert.match(html, /class="doc-toc-num">02</);
  assert.match(html, /counter-increment:\s*doc-sec/);
  assert.match(html, /<strong>Audiencia<\/strong>/);
  assert.match(html, /<strong>Tono<\/strong>/);
  assert.match(html, /<strong>Extensión<\/strong>/);
  assert.match(html, /<strong>Fecha<\/strong>/);
  assert.match(html, /VÉRTICE/);
  // Strictly zero external CDN stylesheets or scripts (CSP offline compliance)
  assert.equal(/<link\b[^>]*https?:\/\//i.test(html), false);
  assert.equal(/<script\b[^>]*https?:\/\//i.test(html), false);

  const findings = runEditorialAudit({
    blueprint: SAMPLE_BLUEPRINT,
    markdown: md,
    html,
    goal: "Plan de lanzamiento",
  });
  const errors = findings.filter((f) => f.severity === "error");
  assert.equal(errors.length, 0);
  assert.ok(findings.some((f) => f.rule === "pending_fact" && f.severity === "info"));
});

test("runEditorialAudit flags placeholders, duplicate sections, missing sections, and broken anchors", () => {
  const brokenMd = [
    "# Título",
    "",
    "## Resumen ejecutivo",
    "Texto de relleno Lorem ipsum sin completar. TODO revisar cifras.",
    "",
    "## Resumen ejecutivo",
    "Sección duplicada.",
    "",
    "#### Salto de nivel",
  ].join("\n");

  const brokenHtml = `<html><body><a href="#no-existe">roto</a></body></html>`;
  const findings = runEditorialAudit({
    blueprint: SAMPLE_BLUEPRINT,
    markdown: brokenMd,
    html: brokenHtml,
    goal: "Plan de lanzamiento",
  });

  const rules = new Set(findings.map((f) => f.rule));
  assert.ok(rules.has("editorial_placeholder"));
  assert.ok(rules.has("duplicate_section"));
  assert.ok(rules.has("missing_section"));
  assert.ok(rules.has("broken_anchor"));
  assert.ok(rules.has("heading_hierarchy"));
  assert.ok(rules.has("print_layout"));
});

test("assembleDocumentHtml applies editorial theme even when default CSS is passed", () => {
  const editorialBp: DocumentBlueprint = {
    ...SAMPLE_BLUEPRINT,
    tone: "Editorial divulgativo",
    coverNote: "Edición revisada para lectores generales.",
  };
  const md = assembleDocumentMarkdown(editorialBp, {
    "resumen-ejecutivo": "Introducción editorial clara.",
    "hoja-de-ruta": "Hitos principales.",
  });
  const html = assembleDocumentHtml(editorialBp, md, buildDefaultEditorialCss());
  assert.match(html, /data-doc-theme="editorial"/);
  assert.match(html, /#0F4C5C/i);
  assert.match(html, /#FAF9F6/i);
  assert.match(html, /Edición revisada para lectores generales\./);
  assert.equal((html.match(/--doc-bg:/g) ?? []).length, 1);
});
