# Arquitectura Técnica — Vértice

Este documento refleja la arquitectura real actual de **Vértice**.

## 1. Visión general

Vértice es una aplicación full-stack en **TypeScript**, **React 19**, **Tailwind CSS v4**, **Express 4** y **Vite**, servida desde un único proceso (`server.ts`) en el puerto `3000`.

```text
Navegador (React 19 + SSE con reconnect/backoff)
   ├── TowerView (Edificio animado / Lista + Semáforo confirmado + Tokens)
   ├── DirectorGuide (Mateo Serrano · primer inicio y botón Guía)
   ├── FilesView (Entregable principal + Vista previa sandbox CSP + Editor + Diff)
   ├── AgentsView / HistoryView / CommandPalette (Ctrl+K)
   ▼
Express Server (server.ts)
   ├── securityHeadersMiddleware (sin X-Frame-Options: DENY para previews iframe)
   ├── Límites JSON: 2mb global / 30mb únicamente en POST /api/projects
   ├── createOptionalTokenAuth (VERTICE_API_TOKEN: mutaciones; lecturas con VERTICE_PROTECT_READS="true")
   ├── createRateLimiter (10/min proyectos · 20/min reintentos · 15/min refinar; X-Forwarded-For solo con TRUST_PROXY="true")
   ├── API REST (/api/projects, /api/jobs/*, /api/jobs/:id/deliverable/*)
   ├── Stream SSE (/api/events): snapshot inicial + snapshot coalesced + tokens ligero
   └── Cierre elegante (SIGTERM/SIGINT → orchestrator.shutdown() + flushSave())
   ▼
VerticeOrchestrator (src/server/orchestrator.ts — coordinador)
   ├── jobTypes.ts · blueprintPlanner.ts · fileProcessor.ts · qualityRunner.ts
   ├── jobRunner.ts · fileOperations.ts · checkpoints.ts
   ├── StrictFloorAgentPool (2 especialistas fijos por planta, sin robo entre pisos)
   ├── ConcurrencyLimiter(4) + oleadas topológicas (blueprint.ts)
   ├── AbortController y pauseGates por trabajo (cancelación y pausa roja/presupuesto)
   ├── Tubería editorial real (documentPipeline.ts + documentAssembly.ts + docxExporter.ts)
   ├── Auditoría P6 (projectRules.ts + codeVerifier.ts) + auto-reparación en 1 pasada + retrySingleFile
   ├── Persistencia atómica (.vertice-data/state.json) con flushSave() síncrono
   └── logger.ts (JSON estructurado con redacción de secretos/contenido)
   ▼
Gemini Interactions API (src/server/geminiClient.ts)
   └── model: process.env.GEMINI_MODEL || "gemini-helium"
       withTimeoutAndAbort + clasificación estructurada de errores
```

## 2. Especialización por planta (`StrictFloorAgentPool`)

`src/server/agentPool.ts` asigna únicamente especialistas pertenecientes a la planta solicitada (2 por piso) y acepta `AbortSignal` para abortar esperas en cola de inmediato.

| Planta | Especialistas | Software / App | Documento (`documentPipeline.ts`) |
| --- | --- | --- | --- |
| P1 | Arquitecto principal / Analista | Blueprint JSON + dependencias | Índice editorial, audiencia, tono y glosario |
| P2 | Especialista UX/UI / Maquetador | Vistas, HTML y CSS | Estilos editoriales A4 (`styles.css`) |
| P3 | Ingenieros A y B | Lógica y módulos core | Redacción por oleadas con regla anti-alucinación |
| P4 | Arquitecto APIs / Datos | APIs, datos y rutas | Tablas y diagramas SVG sanitizados |
| P5 | Integrador / Dependencias | Configs y documentación | Ensamblaje determinista `documento.md` y `documento.html` |
| P6 | Auditor de calidad / Seguridad | `runStaticAudit` + `verifyProjectCode` (máx. 3 auto-reparaciones) + revisión IA | `runEditorialAudit` + `runStaticAudit` + auto-reparación en 1 pasada |

## 3. Cancelación real, reintentos y recuperación

- **Cancelación con `AbortController`:** cada proyecto activo dispone de un `AbortController` propio. Al ejecutar `cancelJob` o `deleteJob`, se aborta la señal, se rechazan las puertas de revisión (`confirmations`) y `pauseGates`, y `agentPool.acquire` libera la espera inmediatamente.
- **Límite del SDK `@google/genai`:** `interactions.create` en la versión `^2.4.0` no acepta un parámetro `signal?` nativo. `withTimeoutAndAbort` envuelve la promesa del SDK compitiendo contra el temporizador y el `AbortSignal`, rechaza inmediatamente al abortar, impide reintentos posteriores y descarta respuestas o errores tardíos sin generar `unhandledRejection`.
- **Reintentos saneados:** `isRetryableError` inspecciona primero propiedades estructuradas (`status`, `statusCode`, `error.status`, `response.status`, `code`, `cause.code`); nunca reintenta `AbortError` y limita los reintentos por timeout a un máximo de 1 intento corto (`450 ms`).
- **Control semáforo y recuperación:**
  - `yellow` sin nota en una planta en `waiting_confirmation` responde HTTP `422`.
  - `red` en cualquier planta `1..6` pausa el avance (`pausedByFloor`) hasta aprobar con `green` o cancelar.
  - `retrySingleFile` funciona tanto desde `development.status === "error"` como desde `completed_with_errors`, recalcula `job.errors` y dispara automáticamente una re-auditoría P6 cuando se recupera el último archivo fallido.

## 4. Vista previa segura (`src/lib/previewBundler.ts`) y auditoría P6

- **Bundler puro multi-archivo:** `bundleHtmlPreview` inlinea hojas `<link rel="stylesheet">`, `<script src>` e `<img src>` locales relativos (escapando `</script>` y `</style>`), bloquea estrictamente `..`, rutas absolutas y URLs externas en el resolver local, e inyecta:
  - CSP equilibrada en `<meta http-equiv="Content-Security-Policy">`: `default-src 'none'; style-src 'unsafe-inline'; font-src data:; script-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'` (omite `frame-ancestors` para evitar avisos en `<meta>` y añade `data:` en `script-src` solo cuando existen módulos ES locales).
  - Micro-puente `vertice-preview-error` que envía `onerror`, `unhandledrejection` y `console.error` al padre mediante `postMessage`.
- **Aislamiento en `FilesView.tsx`:**
  - Vista previa interactiva (`.html?` y `.md` vía `renderSafeMarkdownToHtml`): `sandbox="allow-scripts"` + `referrerPolicy="no-referrer"` (**sin** `allow-same-origin`) y validación estricta `event.source === previewFrameRef.current?.contentWindow`.
  - Iframe oculto de impresión A4: `sandbox="allow-same-origin allow-modals"` (**sin** `allow-scripts`).
- **Auditoría estática P6 (`src/lib/projectRules.ts`):**
  - `checkDelimiters` con soporte léxico de regex literales JS/TS y template literals anidados (`${...}`).
  - Balance de etiquetas HTML básicas (ignorando void tags y raw-text `<script>`/`<style>`).
  - Verificación cruzada de referencias CSS/JS en HTML, imports relativos `.js`/`.ts` (con mapeo ESM `.js`→`.ts`/`.tsx`) y anclas `#id` en HTML/Markdown.
  - Detección de `Lorem ipsum`/`XXX` como `error` y `[dato pendiente]`/`[dato pendiente de confirmar]` como `info`.
- **Verificación técnica estática P6 (`src/server/codeVerifier.ts`):**
  - Valida sintaxis real de JS/TS/JSX/TSX con `esbuild.transform(..., { target: "es2022" })`, archivos `.json` con `JSON.parse`, imports relativos (incluyendo `.js`→`.ts`/`.tsx` y comprobación de *named exports*, omitiendo falsos positivos con `export * from`) y enlaces locales `<script src>` / `<link rel="stylesheet" href>` en HTML.
  - **Sin ejecución en el host:** el verificador es puramente estático y determinista. `VERTICE_ENABLE_RUNNER` está reservada únicamente en documentación y **no se lee ni está implementada en el código actual**.
- **Empaquetado ZIP seguro:** `buildArchive` re-valida todas las rutas con `sanitizeArchiveEntries`, omite rutas inválidas y duplicados case-insensitive, y devuelve `409` si no quedan archivos válidos.

## 5. Flujo SSE, tokens y persistencia

- **SSE optimizado:**
  - `broadcastSnapshot(immediate = false)` agrupa actualizaciones intermedias en ventanas de `150 ms` y realiza envío inmediato en transiciones críticas (`project_submitted`, `review_requested`, `project_completed`, `project_cancelled`, `deleteJob` y umbrales de presupuesto).
  - `recordTokenUsage` emite el evento ligero `tokens` (`{ jobId, jobTokenUsage, totalTokenUsage }`) sin reenviar el listado completo de hasta 30 proyectos en cada llamada al LLM.
- **Cliente resiliente (`src/App.tsx`):** gestiona los estados `connected`, `reconnecting` y `offline` con backoff exponencial acotado (`1.5 s` → `15 s`), limpieza del `EventSource` al desmontar y reconexión automática ante el evento `online` del navegador.
- **Aislamiento de tokens:** `job.tokenUsage`, `this.tokenUsage` global y `simTokens` del modo `demo` nunca se mezclan. `maxTokensBudget` avisa una sola vez al 80% y pausa al 100% conservando los archivos ya generados.
- **Persistencia y cierre elegante:** guardado atómico en `.vertice-data/state.json` (con lectura retrocompatible única desde `.torremente-data/state.json` y `LEGACY_LAST_JOB_KEY` en cliente). `SIGTERM`/`SIGINT` ejecuta `orchestrator.shutdown()`, marca trabajos activos como `completed_with_errors` recuperables y fuerza `flushSave()` antes de cerrar el servidor HTTP (timeout de seguridad `5 s`).

## 6. Principales endpoints HTTP

| Método | Ruta | Protección adicional | Descripción |
| --- | --- | --- | --- |
| `GET` | `/api/snapshot` | opcional (`VERTICE_PROTECT_READS="true"`) | Estado instantáneo (agentes, trabajos, métricas y tokens). |
| `GET` | `/api/events` | opcional (`VERTICE_PROTECT_READS="true"`) | Flujo SSE (`snapshot` coalesced + evento ligero `tokens`). |
| `POST` | `/api/projects` | `30mb` JSON · `10/min` · token opcional | Crea e inicia un proyecto (`software`, `document`, `game`, `script`) con `maxTokensBudget` opcional. |
| `GET` | `/api/jobs/:jobId/deliverable/md` | — | Descarga `documento.md`. |
| `GET` | `/api/jobs/:jobId/deliverable/html` | — | Sirve `documento.html` A4 autocontenido (`?download=1` fuerza descarga). |
| `GET` | `/api/jobs/:jobId/deliverable/docx` | — | Genera y descarga `.docx` binario real. |
| `POST` | `/api/jobs/:jobId/floors/:floor/signal` | token opcional | Señal `red` (pausa), `yellow` (nota obligatoria `422` en revisión) o `green` (avanza/reanuda). |
| `POST` | `/api/jobs/:jobId/review/:stage` | token opcional | Aprueba o devuelve una etapa (`architecture`, `development`, `quality`). |
| `POST` | `/api/jobs/:jobId/cancel` | token opcional | Cancela con `AbortController` real. |
| `POST` | `/api/jobs/:jobId/files/retry` | `20/min` · token opcional | Reintenta un archivo y re-ejecuta P6 si recupera el último error. |
| `PUT` | `/api/jobs/:jobId/files` | `2mb` JSON · token opcional | Guarda ediciones (hasta `MAX_SAVED_TEXT_BYTES = 400 KB`) y re-audita. |
| `GET` | `/api/jobs/:jobId/download` | — | Descarga `.zip` validado con `sanitizeArchiveEntries`. |
| `DELETE` | `/api/jobs/:jobId` | token opcional | Aborta (si está activo) y elimina el proyecto. |
| `GET` | `/api/jobs/:jobId/checkpoints` | opcional (`VERTICE_PROTECT_READS="true"`) | Lista de checkpoints por planta y métricas `FloorTraceMetric[]`. |
| `GET` | `/api/jobs/:jobId/checkpoints/:checkpointId/diff` | opcional (`VERTICE_PROTECT_READS="true"`) | Diff unificado acotado por planta y archivo (`?path=...`). |
| `POST` | `/api/jobs/:jobId/checkpoints/:checkpointId/restore` | token opcional | Restaura archivos al checkpoint (409 si está ejecutándose). |
| `GET` | `/api/jobs/:jobId/trace-report` | opcional (`VERTICE_PROTECT_READS="true"`) | Descarga informe de trazabilidad (`?format=json\|md`), fuera del ZIP. |

## 7. Calidad, contenerización y CI

- **TypeScript + ESLint + Prettier:** `typescript: ^7.0.2` realiza el tipado estricto (`tsc --noEmit`). Como `typescript-eslint@8.77.0` aún restringe `peerDependencies` a `typescript <6.1.0`, `eslint.config.js` usa ESLint 10 (`@eslint/js`) con `@babel/eslint-parser` + `@babel/preset-typescript` + `@babel/preset-react` para analizar JS/TS/JSX/TSX sin conflictos de dependencias. Prettier se ejecuta con `npm run format:check`.
- **Docker:** `Dockerfile` multi-stage con `oven/bun:1-alpine` (`bun install --frozen-lockfile`) y `node:22-alpine` (`build` y `runner`) con usuario no-root (`USER node`), puerto `3000` y `HEALTHCHECK` contra `http://127.0.0.1:3000/api/health`.
- **CI:** `.github/workflows/ci.yml` ejecuta `bun install --frozen-lockfile` (acorde a `bun.lock`) y `npm run check` en cada `push`/`pull_request`.
- **E2E opcional:** `playwright.config.ts` y `e2e/smoke.spec.ts` (`npm run test:e2e`, fuera de `npm run check`) verifican visibilidad sin scroll vertical de `P1–P6` en `1440×900` y `1366×768`, ausencia de errores de consola, recorrido demo y estado vacío de `Historial`.
