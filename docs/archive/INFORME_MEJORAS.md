# Informe de Mejoras, Auditoría y Evolución — Vértice

Este informe documenta el estado real de **Vértice** tras completar las **Fases 0 a 8**, las correcciones de seguridad y contraste nocturno, las mejoras de productividad y la pasada de mantenimiento estructural.

## 1. Completado en Fases 0–5

### Fase 0 — Higiene del repositorio, marca y optimización de assets
- [x] Unificación completa de marca a **Vértice** (conservando únicamente claves retrocompatibles de lectura para migración transparente desde instalaciones antiguas: `LEGACY_DATA_FILE` y `LEGACY_LAST_JOB_KEY`).
- [x] Exclusión de `.aistudio/` en `.gitignore` y eliminación de assets duplicados heredados en `dist/` (`public/assets/aistudio/`, `floor1..6_*.jpg`).

### Fase 1 — Tubería editorial real `P1 → P6` orientada al entregable
- [x] `StrictFloorAgentPool` (`src/server/agentPool.ts`): especialización estricta por planta sin robo de agentes entre pisos.
- [x] Tubería real de documentos (`src/server/documentPipeline.ts`, `src/lib/blueprint.ts`, `src/lib/documentAssembly.ts`): índice, estilos A4, redacción por oleadas con regla `[dato pendiente de confirmar]`, visuales SVG sanitizados, ensamblaje de `documento.md` / `documento.html` y auditoría P6 con auto-reparación en 1 pasada.
- [x] Exportación binaria real `.docx` (`src/server/docxExporter.ts`) y separación clara entre **Entregable principal** e **Informe de ejecución**.
- [x] Aislamiento estricto entre `tokenUsage` por proyecto, acumulado global y modo `demo`.

### Fase 2 — Cancelación real, semáforo fiable y recuperación
- [x] Cancelación real con `AbortController` en `orchestrator.ts`, `agentPool.ts`, `documentPipeline.ts` y `withTimeoutAndAbort` en `geminiClient.ts`.
- [x] Modelo configurable vía `GEMINI_MODEL`, `User-Agent: "vertice-studio"`, clasificación estructurada de errores y tope de 1 reintento corto (`450 ms`) ante timeouts.
- [x] Presupuesto opcional `maxTokensBudget` por proyecto (aviso al 80% y pausa limpia al 100%).
- [x] Semáforo honesto en `TowerView.tsx`, validación `422` de amarillo sin nota en puertas de revisión, pausa/reanudación rojo/verde en plantas `1..6`, alertas visibles de fallo en `App.tsx` y recuperación `retrySingleFile` con re-auditoría automática P6.

### Fase 3 — Vista previa segura multi-archivo y auditoría P6 real
- [x] `src/lib/previewBundler.ts`: inline seguro de CSS/JS/SVG relativos con escape de `</script>`/`</style>`, bloqueo de `..` y URLs externas, `<meta http-equiv="Content-Security-Policy">` y puente `vertice-preview-error`.
- [x] `FilesView.tsx`: vista previa segura de `.html?` y `.md` (`sandbox="allow-scripts"`, `referrerPolicy="no-referrer"`, sin `allow-same-origin`), franja discreta de errores de runtime con validación `event.source`, botón **Imprimir / Guardar PDF** e iframe oculto de impresión sin `allow-scripts`.
- [x] Auditoría estática P6 endurecida (`src/lib/projectRules.ts`) y `sanitizeArchiveEntries` en la exportación ZIP.

### Fase 4 — Seguridad básica, SSE ligero y cierre elegante
- [x] `server.ts`: `app.disable("x-powered-by")`, cabeceras compatibles con iframes (sin `X-Frame-Options: DENY`), parser JSON `2mb` global / `30mb` únicamente en `POST /api/projects`, rate limiting en memoria (`10/min` proyectos, `20/min` reintentos) y auth opcional por `VERTICE_API_TOKEN`.
- [x] `src/server/logger.ts`: logging estructurado JSON con redacción automática de claves sensibles.
- [x] SSE eficiente: coalescing de `snapshot` (`150 ms`) con flush inmediato en eventos críticos y evento ligero `tokens`.
- [x] `src/App.tsx`: estado honesto de conexión (`connected` / `reconnecting` / `offline`) con backoff acotado y reconexión ante evento `online`.
- [x] Cierre elegante (`SIGTERM`/`SIGINT`) con `orchestrator.shutdown()` y `flushSave()` síncrono.

### Fase 5 — Verificación E2E y documentación base
- [x] Auditoría de higiene (`dist/` sin archivos heredados ni `TODO`/`FIXME`/`console.log` olvidados).
- [x] Prueba de integración E2E `P1 → P6` en `src/server/orchestrator.test.ts`.
- [x] Verificación real en navegador con `playwright-cli` en escritorio (`1440×900`) y móvil (`390×844`).

## 2. Completado en Fases 6–8 y lotes posteriores

### Fase 6 — Rediseño arquitectónico del edificio, 12 oficinas y vista Lista
- [x] Eliminación de subtítulos duplicados en `TowerView.tsx`.
- [x] Integración visual del contrapeso del ascensor dentro del hueco acristalado.
- [x] Paisaje arquitectónico refinado (horizonte urbano, nubes suaves, plaza y farolas nocturnas) y 12 espacios diferenciados (dos especialistas por planta con paridad real en móvil).
- [x] Vista **Lista** pulida manteniendo intactos el reloj real, el ascensor físico, la guía de Mateo Serrano, el semáforo, `Ctrl+K` y el modo `demo`.

### Fase 7 — Pulido de UI global
- [x] `IntroSplash.tsx`: contenedor del monograma aligerado con halo radial azul discreto y flag `vertice_splash_seen` en `sessionStorage` para no repetir la intro automática en cada recarga de sesión.
- [x] Refinamiento visual en `TopBar`, `NewProjectModal`, `Studio`, `AgentsView` y `HistoryView` preservando el sistema claro/arquitectónico de Vértice.

### Fase 8 — Acabado editorial de entregables (`documento.html` y `.docx`)
- [x] Función pura `resolveDocumentTheme(tone)` en `src/lib/documentAssembly.ts` con paletas sobrias por tono y fallback seguro.
- [x] Estética editorial A4 en `documento.html` y `.docx` sin fuentes externas CDN ni `<script>`/`<link>` externos en `documento.html`, preservando anclas `#...` y compatibilidad con la CSP estricta.

### Seguridad, bugs funcionales y contraste nocturno
- [x] Cabecera `Content-Security-Policy` estricta en `GET /api/jobs/:jobId/deliverable/html` cuando se sirve inline (sin `?download=1`): `sandbox allow-downloads; default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data: blob:; media-src data: blob:; form-action 'none'; base-uri 'none'; object-src 'none'`, manteniendo `X-Content-Type-Options: nosniff` y descargas `?download=1` intactas.
- [x] Endurecimiento de proxy y lecturas protegidas (`VERTICE_PROTECT_READS="true"`): `TRUST_PROXY="true"` controla cuándo se confía en `X-Forwarded-For` (`getClientIp`), `GET /api/health` queda público antes de auth para healthchecks, `POST /api/auth/sse-ticket` emite tickets efímeros HMAC-SHA256 (TTL `60 s`, ámbito `"sse"`, `timingSafeEqual`) para `/api/events` sin exponer `VERTICE_API_TOKEN` en la URL, y la interfaz usa `apiFetch(..., { promptOnUnauthorized: true })` y `authorizedDownload` en todas las descargas protegidas.
- [x] Opción `{ includeErrorBridge?: boolean }` en `src/lib/previewBundler.ts` (activa por defecto para vista previa HTML interactiva y desactivada en `bundleMarkdownPreview` e impresión); asignación de `frame.onload` antes de `frame.srcdoc = html` en `FilesView.tsx`.
- [x] Protección de cambios sin guardar en `FilesView.tsx` y ajustes de contraste nocturno en el edificio.

### Herramientas de productividad
- [x] `FilesView.tsx`: selector de ancho de vista previa (**Escritorio 100%**, **Tablet 768px**, **Móvil 390px**), vista a pantalla completa con tecla `Escape` y resaltado de sintaxis ligero y seguro en `src/lib/syntaxHighlight.ts` (sin `dangerouslySetInnerHTML`) para HTML, CSS, JS/TS, JSON, Markdown, Python y SQL.
- [x] `CommandPalette.tsx` (`Ctrl+K` / `⌘+K`): búsqueda real sobre acciones, plantas **P1–P6** (abriendo `StageInspector`), proyectos del **Historial** y archivos del proyecto activo (abriendo `FilesView`).
- [x] **UI de `maxTokensBudget` completada:** campo opcional **Límite de tokens (presupuesto)** en `NewProjectModal.tsx` y barra compacta de consumo/porcentaje en `StageInspector.tsx` (aviso ámbar ≥ 80% y rojo al 100%).
- [x] `TowerView.tsx`: cielo automático según la hora local real del dispositivo con interpolación continua de color (sin selector manual de tema) y conmutador de 2 especialistas por planta en móvil.

### Mantenimiento estructural (*code-splitting* y modularización segura)
- [x] *Code-splitting* en `src/App.tsx` con `React.lazy` + `Suspense` para `AgentsView`, `FilesView`, `HistoryView` y `NewProjectModal`.
- [x] Extracción de `src/components/OfficeIllustrations.tsx` hacia `src/components/tower/ScenicLandscapeBackdrop.tsx`, `src/components/tower/ElevatorShaft.tsx` y `src/components/tower/workerStyles.tsx`, manteniendo re-exports compatibles.
- [x] Extracción de `src/server/orchestrator.ts` hacia `src/server/stateStore.ts` (serialización y persistencia atómica) y `src/server/deliverableExport.ts` (ZIP, resolución de entregables y exportación `.docx`), preservando todas las firmas públicas y tests.

### Coordinación real entre oleadas, streaming universal y plan de impacto en modo `modify`
- [x] `src/lib/blueprint.ts`: `extractFileOutlineSummary` extrae firmas completas exportadas, `interface`/`type` públicos, rutas HTTP (`app`/`router`), llamadas `fetch("/api/...")` y tablas/campos SQL; `buildWaveContextDigest` amplía el presupuesto a `8000` caracteres y prioriza primero las dependencias directas (`dependsOn`).
- [x] **Streaming `onProgress` universal (SSE `progress`):** conectado con *throttle* de `250 ms` tanto en `orchestrator.ts` (`processPart`, `createProjectBlueprint`, `analyzeModifyPlan`, `attemptSelfRepair`, `runQualityStage`) como en `documentPipeline.ts` (**P1, P2, P3, P4 y P6**), mostrando avance real en **Progreso en vivo** de `StageInspector.tsx` para software, juegos, scripts y documentos.
- [x] Advertencias visibles en P4 (`ActivityEvent` amarillo) cuando `sanitizeInlineSvg` descarta o limpia un `<svg>` inválido/inseguro o cuando falla la generación de visuales.
- [x] Plan de impacto real en modo `modify` (`analyzeModifyPlan` en P1): analiza resúmenes de los archivos adjuntos, determina cuáles modificar, cuáles conservar sin cambios y su orden de dependencias antes de la puerta de revisión de **Arquitectura**.
- [x] Desbloqueo de `pausedByBudget` (`resumeBudgetJob` + `POST /api/jobs/:jobId/resume` + controles en `StageInspector.tsx`) y sincronización automática `documento.md` → `documento.html` con auditoría de `styles.css`.

## 3. Mejoras futuras opcionales (v2)

1. **Base de datos en la nube y persistencia multi-instancia:** migrar `.vertice-data/state.json` y el rate limiter en memoria a almacenamiento compartido si se despliega en múltiples réplicas.
2. **Cuentas y autenticación multiusuario:** login real e historial aislado por usuario (`VERTICE_API_TOKEN` y `VERTICE_PROTECT_READS="true"` ya están integrados de extremo a extremo con `ApiTokenModal.tsx`, `apiClient.ts`, `authorizedDownload` y tickets efímeros para `/api/events`).
3. **Runner aislado para proyectos de software generados:** ejecutar compilación/lint/tests reales en un contenedor efímero durante la auditoría P6 antes de aprobar entregas de código.
4. **Exportación PDF binaria en servidor:** añadir generación PDF headless opcional (hoy se exporta con **Imprimir / Guardar como PDF** `@media print` y `.docx` binario). La resolución segura de `import ... from "./mod.js"` en `<script type="module">` ya está implementada en `previewBundler`.
5. **Streaming progresivo de generación:** *(completado)* ya emite eventos SSE `progress` en tiempo real en P1–P6 para documentos, software, juegos, scripts y modo `modify`.
6. **Modularización adicional de ilustraciones de interior:** dividir `DepartmentPropDetailed` por planta dentro de `src/components/tower/` si se añaden nuevas escenas animadas.
