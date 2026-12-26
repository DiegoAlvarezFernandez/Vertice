# Vértice

[![CI](https://github.com/DiegoAlvarezFernandez/Vertice/actions/workflows/ci.yml/badge.svg)](https://github.com/DiegoAlvarezFernandez/Vertice/actions/workflows/ci.yml)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-light.svg" />
    <source media="(prefers-color-scheme: light)" srcset="docs/assets/logo-dark.svg" />
    <img src="docs/assets/logo-dark.svg" alt="Vértice" width="88" height="88" />
  </picture>
</p>

<h1 align="center">Vértice</h1>

<p align="center">
  <a href="https://github.com/DiegoAlvarezFernandez/Vertice/actions/workflows/ci.yml">
    <img src="https://github.com/DiegoAlvarezFernandez/Vertice/actions/workflows/ci.yml/badge.svg" alt="CI" />
  </a>
</p>

**Estudio multi-agente de 6 plantas** para planificar, diseñar, redactar, programar, auditar y entregar software, documentos profesionales, juegos 2D y scripts con control humano en cada planta.

## ¿Por qué se llama Vértice?

El nombre **Vértice** resume la arquitectura del estudio: **seis plantas especializadas que trabajan de abajo arriba y convergen en un único punto en la cima** — tu proyecto o documento terminado, revisado y listo para usar.

## Características principales

- **Portada e introducción en primer inicio:** Al abrir la app por primera vez en la sesión (`vertice_splash_seen`) aparece el emblema animado de **Vértice** con halo radial sutil, seguido de la guía interactiva de **Mateo Serrano · Director Técnico**. Después permanece accesible desde el botón **Guía** (o tecla `?`).
- **Edificio arquitectónico con 12 oficinas y cielo automático continuo:** Torre moderna con horizonte urbano refinado, vegetación arquitectónica, plaza, farolas y 12 espacios diferenciados (2 por planta, con selector de especialista en móvil). El cielo, el arco solar/lunar, las estrellas y las farolas evolucionan siempre de forma automática según la hora local real (**Amanecer → Día → Atardecer → Noche**) con interpolación suave de colores y sin selector manual de tema.
- **12 especialistas en 6 plantas (`StrictFloorAgentPool`):** 2 agentes por planta que **no se roban entre plantas**, preservando la especialización real en cada fase (`P1 → P6`) y mostrando desplazamientos reales por el ascensor central acristalado con contrapeso integrado.
- **Tubería editorial real y acabado de estudio (`P1 → P6`):**
  - **P1 (Planificación):** blueprint editorial con índice, audiencia, tono, glosario y dependencias.
  - **P2 (Diseño):** sistema editorial puro `resolveDocumentTheme(tone)` con paleta sobria y estilos A4 (`styles.css`), sin fuentes CDN ni `<script>`/`<link>` externos en `documento.html`.
  - **P3 (Redacción):** secciones por oleadas topológicas con regla anti-alucinación (`[dato pendiente de confirmar]` como aviso informativo).
  - **P4 (Visuales y tablas):** tablas Markdown e ilustraciones SVG sanitizadas.
  - **P5 (Integración):** ensamblaje determinista de `documento.md` y `documento.html` autocontenido con anclas e índice intactos.
  - **P6 (Calidad y entrega):** auditoría editorial + auto-reparación en 1 pasada y entrega final.
- **Entregable principal y exportación real:**
  - **`documento.md`**: fuente Markdown única (`/api/jobs/:jobId/deliverable/md`).
  - **`documento.html`**: HTML A4 autocontenido (`/api/jobs/:jobId/deliverable/html`), con botón **Imprimir / Guardar como PDF** mediante reglas `@media print` del navegador (sin generador PDF binario en servidor). Cuando se sirve inline (sin `?download=1`), el servidor añade una cabecera `Content-Security-Policy` estricta: `sandbox allow-downloads; default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src data: blob:; form-action 'none'; base-uri 'none'; object-src 'none'`.
  - **`.docx`**: exportación binaria real generada en servidor con `docx` (`/api/jobs/:jobId/deliverable/docx`).
  - **`.zip`**: descarga completa de archivos re-validados con `sanitizeArchiveEntries` (`/api/jobs/:jobId/download`).
  - **Informe de ejecución**: descarga separada (`informe-ejecucion-vertice-<id>.md`) con el índice de preparación 0–100 y la trazabilidad del proceso (no sustituye al entregable solicitado).
- **Vista previa segura avanzada y resaltado de sintaxis ligero:** `previewBundler` inlinea CSS/JS/SVG relativos con bloqueo estricto de `..` y URLs externas, `<meta http-equiv="Content-Security-Policy">`, `sandbox="allow-scripts"` + `referrerPolicy="no-referrer"` (sin `allow-same-origin`) y opción `includeErrorBridge` (activa en vista previa interactiva y desactivada en Markdown e impresión). Incluye selector de ancho (**Escritorio 100%**, **Tablet 768px**, **Móvil 390px**), vista a pantalla completa (`Esc`), guarda ante cambios sin guardar y resaltado de sintaxis propio sin `dangerouslySetInnerHTML` (`src/lib/syntaxHighlight.ts`).
- **Control semáforo fiable y cancelación real:**
  - **Rojo (`Error`):** abre confirmación con nota opcional y pausa el avance entre oleadas/plantas hasta pulsar **Verde** o cancelar.
  - **Amarillo (`Revisar`):** abre confirmación con nota obligatoria (el servidor responde `422` si llega vacía en puertas `waiting_confirmation`).
  - **Verde (`Avanzar` / `Finalizar`):** envía de inmediato, reanuda pausas rojas y aprueba la etapa.
  - **Cancelación real (`AbortController`):** detiene reintentos y oleadas siguientes al instante.
- **Tokens reales vs. `demo` y presupuesto visible en UI:** Desglose en vivo actualizado mediante evento SSE ligero `tokens`. El límite opcional `maxTokensBudget` ya cuenta con interfaz en `NewProjectModal` (campo **Límite de tokens (presupuesto)**) y en `StageInspector` (barra compacta con aviso ámbar al 80% y rojo al 100% cuando la ejecución se pausa sin perder archivos). El modo **Probar recorrido** se mantiene aislado en cliente (`tok · demo`).
- **Paleta de comandos (`Ctrl+K` / `⌘+K`) con búsqueda real y vista dual Edificio / Lista:** Filtra y salta directamente a acciones rápidas, plantas **P1–P6** (abriendo `StageInspector`), proyectos del **Historial** y archivos del proyecto activo (abriendo `FilesView` en ese archivo).
- **Carga bajo demanda (*code-splitting*) y arquitectura modular:** `AgentsView`, `FilesView`, `HistoryView` y `NewProjectModal` se cargan con `React.lazy` + `Suspense` para reducir el bundle inicial.

## Atajos de teclado

| Tecla | Acción |
| --- | --- |
| `Ctrl+K` / `⌘+K` | Abrir la **Paleta de comandos** rápida |
| `?` | Abrir o cerrar la guía del Director Técnico |
| `B` | Cambiar a vista **Edificio** |
| `L` | Cambiar a vista **Lista** |
| `←` / `→` / `Esc` | Navegar o cerrar la guía, modales, pantalla completa o paleta |

## Variables de entorno

Configura las variables en `.env` o en el panel de secretos del entorno (ver `.env.example`):

| Variable | Obligatoria | Valor por defecto | Descripción |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Sí (para encargos reales) | — | Clave de API de Gemini en servidor. Sin ella funciona la interfaz, la guía y el recorrido `demo`. |
| `GEMINI_MODEL` | No | `gemini-helium` | Sobrescribe el identificador de modelo usado por `src/server/geminiClient.ts`. |
| `VERTICE_API_TOKEN` | No | — | Si se define, protege **solo las rutas mutantes** `/api/*` (`POST`/`PUT`/`PATCH`/`DELETE`) mediante `Authorization: Bearer <token>` o `X-Vertice-Token`, salvo que `VERTICE_PROTECT_READS="true"`. Vacía mantiene el uso local/preview abierto. |
| `VERTICE_PROTECT_READS` | No | `false` | Si vale `"true"` junto con `VERTICE_API_TOKEN`, exige el token también en las lecturas `GET /api/*` (incluyendo `/api/snapshot`, `/api/events` y descargas). |
| `TRUST_PROXY` | No | `false` | Si vale `"true"` (solo detrás de un proxy inverso de confianza), permite que el limitador de tasa use `X-Forwarded-For` y activa `trust proxy` en Express. Sin ella usa `req.socket.remoteAddress`. |
| `VERTICE_ENABLE_RUNNER` | No | `false` | Gancho futuro *opt-in* para ejecución aislada en sandbox. Desactivado por defecto: P6 valida sintaxis (`esbuild`), JSON, imports relativos y enlaces HTML sin ejecutar código generado en el host. |
| `APP_URL` | No | — | URL pública del servicio (inyectada automáticamente en AI Studio / Cloud Run). |
| `PORT` | No | `3000` | Puerto HTTP del servidor Express. |

## Comandos

```bash
npm install        # Instalar dependencias (o bun install --frozen-lockfile)
npm run dev        # Desarrollo (Express + Vite middlewares en puerto 3000)
npm run lint       # Verificación de tipos TypeScript (tsc --noEmit)
npm run lint:eslint # Linter ESLint 10 (parser @babel/eslint-parser compatible con TS 7)
npm run format:check # Comprobación de formato Prettier
npm test           # Todas las suites node:test (src/lib/*.test.ts y src/server/*.test.ts)
npm run test:e2e   # Smoke tests Playwright opcionales (requiere npx playwright install chromium)
npm run build      # Compilación de producción (dist/)
npm run check      # Ejecuta tsc --noEmit && lint:eslint && test && build
npm start          # Servidor de producción (node --import tsx server.ts)
```

## Docker y CI

- **Docker (`Dockerfile` + `.dockerignore`):** build multi-stage sobre `node:22-alpine`, ejecución con usuario no-root (`USER node`), puerto `3000` y `HEALTHCHECK` contra `/api/health`.
- **CI (`.github/workflows/ci.yml`):** ejecuta `bun install --frozen-lockfile` (coherente con `bun.lock`) y `npm run check` en cada `push` y `pull_request`.

## Higiene de empaquetado

- `.gitignore` excluye explícitamente `.aistudio/`, de modo que los metadatos y cachés locales del entorno no entran al repositorio ni al empaquetado.

## Estructura principal

- `server.ts`: servidor Express con cabeceras ligeras compatibles con iframes, CSP estricta en `/api/jobs/:jobId/deliverable/html` inline, límite JSON `2mb` (`30mb` solo en `POST /api/projects`), rate limiting en memoria, auth opcional por token, SSE (`/api/events`) y cierre elegante (`SIGTERM`/`SIGINT`).
- `src/server/orchestrator.ts`: coordinador principal (estado, suscripciones SSE, semáforo, presupuestos, checkpoints y exportación; re-exporta `HttpError` y `VerticeOrchestratorOptions`).
- `src/server/jobTypes.ts`: tipos internos compartidos (`InternalJob`, `InternalSourceFile`, `OrchestratorRuntimeHost`), `HttpError` y helpers `buildFileRecord` / `pickPreferredFloor`.
- `src/server/blueprintPlanner.ts`: planificación P1 (`createProjectBlueprint`, `analyzeModifyPlan`).
- `src/server/fileProcessor.ts`: ejecución por oleadas topológicas y fragmentos (`processAllFiles`, `processSingleFile`, `processPart`).
- `src/server/qualityRunner.ts`: auditoría estática/técnica P6 y auto-reparación (`runQualityStage`, `attemptSelfRepair`).
- `src/server/jobRunner.ts`: ciclo de vida completo `P1 → P6` y auditoría editorial documental (`executeJobPipeline`, `runJobDocumentAudit`).
- `src/server/fileOperations.ts`: edición manual, reintento individual, restauración de checkpoints y mejora de encargo (`applyFileContentUpdate`, `runSingleFileRetry`, `applyCheckpointRestore`, `runRefineGoal`).
- `src/server/checkpoints.ts`: snapshots acotados por planta (SHA-256), diff unificado acotado e informe de trazabilidad (`.md`/`.json`).
- `src/server/codeVerifier.ts`: verificador técnico estático P6 (`esbuild.transform`, `JSON.parse`, resolución de imports relativos/exportaciones con nombre y enlaces HTML locales) sin ejecutar código generado.
- `src/server/stateStore.ts`: persistencia atómica `.vertice-data/state.json` (con migración retrocompatible desde `.torremente-data/state.json`) y `StatePersistenceScheduler`.
- `src/server/deliverableExport.ts`: generación de archivos ZIP validados, resolución de `documento.md`/`documento.html` y exportación `.docx`.
- `src/server/agentPool.ts`: `StrictFloorAgentPool` con asignación estricta por planta y soporte de `AbortSignal`.
- `src/server/documentPipeline.ts` y `src/server/docxExporter.ts`: tubería editorial `P1 → P6` y exportador binario `.docx`.
- `src/server/geminiClient.ts`: cliente `@google/genai` con `GEMINI_MODEL`, clasificación estructurada de errores, timeout con `AbortSignal` y máximo 1 reintento corto por timeout.
- `src/server/logger.ts` y `src/server/security.ts`: logger estructurado con redacción de claves sensibles, rate limiter, auth opcional constante y cabeceras HTTP seguras.
- `src/components/tower/`: módulos extraídos del edificio — `ScenicLandscapeBackdrop.tsx`, `ElevatorShaft.tsx` (`CenteredElevatorShaft`, `ElevatorPulleyHouse`, `StandingCourierSvg`) y `workerStyles.tsx` (`getWorkerStyle`, `WorkerHair`).
- `src/lib/previewBundler.ts`: bundler puro de vista previa HTML/Markdown con CSP y opción `includeErrorBridge` para el puente de errores `vertice-preview-error`.
- `src/lib/syntaxHighlight.ts`: tokenizador propio ligero y seguro (sin `dangerouslySetInnerHTML`) para HTML, CSS, JS/TS, JSON, Markdown, Python y SQL.
- `src/lib/projectRules.ts`: validación de rutas, auditoría estática P6 (regex literales, template literals anidados, balance HTML, referencias cruzadas/imports/anclas y marcadores editoriales) y `sanitizeArchiveEntries`.
- `src/lib/blueprint.ts`, `src/lib/documentAssembly.ts` (`resolveDocumentTheme`), `src/lib/readinessScore.ts`, `src/lib/tokenMetrics.ts`, `src/lib/buildingPhysics.ts`, `src/lib/buildingSimulation.ts`: lógica pura compartida y probada con `node:test`.
- `docs/ARQUITECTURA.md` y `docs/INFORME_MEJORAS.md`: arquitectura técnica detallada y estado de evolución tras Fases 0–8 y mejoras posteriores.
