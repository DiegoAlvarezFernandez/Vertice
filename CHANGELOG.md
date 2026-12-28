# Changelog

Todos los cambios relevantes de **Vértice** se documentan en este archivo.
El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y [Versionado Semántico](https://semver.org/lang/es/).

## [0.1.0] - 2026-12-28

### Añadido
- **Modo demo estático (`VITE_DEMO_ONLY=true`)** en cliente (`src/lib/demoMode.ts`) para probar el recorrido sin backend ni `GEMINI_API_KEY` (#6).
- **Despliegue automático en GitHub Pages** (`.github/workflows/pages.yml`) con soporte de subruta mediante `VITE_BASE_PATH` (#6).
- Enlace directo a la demo pública y `CHANGELOG.md`.

### Cambiado
- Documentación (`README.md`, `docs/ARQUITECTURA.md` y `.env.example`) alineada con el comportamiento real del código: pipeline por oleadas topológicas (`StrictFloorAgentPool`), ambas ramas de auditoría en P6 sin ejecución en host, orientación para `GEMINI_MODEL`, limitación de `Promise.race` en `@google/genai ^2.4.0` y marca de `VERTICE_ENABLE_RUNNER` como reservada/no implementada (#4, #7).
- Rutas de portada resueltas con `BASE_URL` en `IntroSplash.tsx` y sustitución de `__dirname` por `import.meta.dirname` en `vite.config.ts` (#6).

### Corregido
- Conflicto de `peerOptional` entre `esbuild` y `vite` al subir `esbuild` a `^0.28.0` y actualizar `bun.lock` (#3).
- Test intermitente de ticket SSE manipulado en `src/server/security.test.ts` al mutar el primer carácter de la firma base64url en lugar del último (evitando los 2 bits sobrantes de padding).

### Limpieza
- Eliminado `metadata.json` y archivado `docs/INFORME_MEJORAS.md` en `docs/archive/` (#4).