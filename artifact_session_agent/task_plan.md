# Plan técnico secuencial — Aplicación SDD local V4

## Estado y gobernanza

Este es un plan local para una implementación futura. No es un plan aprobado por
MCP-SDD y no contiene IDs canónicos inventados. La secuencia es documental y
dependencia de outputs. El runtime está bloqueado por
`runtime_schema_mismatch`; `.atl` no está presente en `SDD_v4`.

## Salida de T-001

`T-001` queda limitado a materializar:

1. `REQ-001-aplicacion independente.md` normalizado;
2. `spec.md`;
3. `task_plan.md`.

El plan no autoriza ejecución de las secuencias siguientes ni convierte su
estado en `approved`, `ready` o `done`.

## Secuencia de implementación

### Secuencia 1 — Fijar workspace y preflight

- **Dependencia:** ninguna.
- **Trabajo:** crear monorepo TypeScript, workspaces, configuración común y
  comando raíz `npm run dev`; definir versión de Node/npm y preflight host.
- **Output:** `package.json`, `package-lock.json`, `tsconfig.base.json`,
  `packages/scripts/`, backend/frontend esqueleto.
- **Checks:**
  - `npm run typecheck`;
  - `npm run test`;
  - `npm run dev` expone health por loopback.

### Secuencia 2 — Contratos y persistencia local

- **Dependencia:** secuencia 1.
- **Trabajo:** definir proyecto, flujo, run, nodos, recibos, eventos, aprobaciones
  y repositorios SQLite; separar checkpoints de logs.
- **Output:** `packages/domain`, `packages/backend/persistence`.
- **Checks:**
  - serialización determinista;
  - rechazo de secretos;
  - aislamiento por proyecto;
  - restart de repositorio/checkpoint.

### Secuencia 3 — Conectar validaciones locales como nodos LangGraph

- **Dependencia:** secuencia 2.
- **Trabajo:** crear wrappers tipados para runtime preflight, capacidades,
  checks, manifest e integridad; registrar cada wrapper como nodo de decisión
  o validación en LangGraph.js.
- **Output:** cinco nodos con `ScriptNodeResult`, allowlists, timeout y
  clasificación `pass/fail/blocked/inconclusive`.
- **Checks:**
  - cada input válido retorna contrato;
  - cada resultado ambiguo bloquea;
  - script/argumento no allowlisted no se ejecuta;
  - salida acotada y sin credenciales.

### Secuencia 4 — Grafo SDD y checkpoint SqliteSaver

- **Dependencia:** secuencia 3.
- **Trabajo:** implementar `bootstrap_project`, `spec_parser`,
  `validate_requirement`, `worktree_setup`, `agent_implement`,
  `verify_deterministic`, routing, `interrupt()` y commit final.
- **Output:** registry de LangGraph.js, reducers, estados versionados y
  checkpoint SQLite.
- **Checks:**
  - retry finito;
  - gate bloquea avance;
  - resume no repite side effects;
  - identidad de proyecto/run no cambia;
  - todos los nodos devuelven contrato validado.

### Secuencia 5 — Worktree y adaptador mock

- **Dependencia:** secuencia 4.
- **Trabajo:** crear worktree aislado, rama local, snapshot/diff y agente mock
  que modifica fixtures solo dentro del worktree.
- **Output:** `git-adapter`, `workspace-adapter`, `mock-agent`.
- **Checks:**
  - árbol principal inmutable;
  - ruta/symlink fuera de scope bloqueado;
  - mock ejecuta sin API key;
  - aprobación ausente impide commit.

### Secuencia 6 — Checks deterministas y recibos

- **Dependencia:** secuencia 5.
- **Trabajo:** integrar los runners locales, Python/.venv/`uv` cuando
  proceda, TypeScript/Node y tests de UI; persistir recibos con huellas.
- **Output:** broker de checks, catálogo host-owned y repositorio de recibos.
- **Checks:**
  - pass real completo;
  - fail funcional enruta retry;
  - timeout/capacidad ausente = inconclusive/bloqueo;
  - drift de snapshot = bloqueo;
  - agente no puede elegir comandos o mounts.

### Secuencia 7 — API local y SSE

- **Dependencia:** secuencias 4, 5 y 6.
- **Trabajo:** implementar endpoints de salud, proyectos, flujos, tareas,
  arranque, aprobación/rechazo, apertura VS Code y stream SSE.
- **Output:** servicio HTTP en `127.0.0.1`, DTOs seguros, event bus.
- **Checks:**
  - schema de request/response;
  - listener externo rechazado;
  - idempotencia;
  - approve/reject ligados al interrupt activo;
  - SSE sin payload sensible.

### Secuencia 8 — UI de render y onboarding

- **Dependencia:** secuencia 7.
- **Trabajo:** construir panel oscuro React/Vite, vista vacía, formulario de
  proyecto, conexión de salud/SSE y renderer seguro.
- **Output:** `packages/frontend` con Canvas, navegación, formularios y estados.
- **Checks:**
  - render inicial sin datos inventados;
  - responsive/accesibilidad básica;
  - CSP y escape de HTML;
  - `Crear proyecto` conecta con backend.

### Secuencia 9 — UI de flujo, ejecución y HITL

- **Dependencia:** secuencia 8.
- **Trabajo:** añadir lista/diagrama/columnas, spec, diff, logs, tests, botones
  validar/arrancar y panel de aprobación/rechazo.
- **Output:** vistas de pilotaje, detalle y revisión.
- **Checks:**
  - estados SSE en orden;
  - validar no arranca;
  - arrancar solo sobre validado;
  - approve/reject aplica al run correcto;
  - contenido no ejecutable se muestra como texto.

### Secuencia 10 — E2E-01: render

- **Dependencia:** secuencia 9.
- **Trabajo:** implementar prueba Playwright exacta de un comando, health, panel,
  SSE, estado vacío y sanitización.
- **Output:** `tests/e2e/render.spec.ts` y fixture temporal.
- **Checks:** todos los puntos E2E-01 pasan y la consola no contiene errores.

### Secuencia 11 — E2E-02: crear proyecto desde cero

- **Dependencia:** secuencia 10.
- **Trabajo:** probar alta sobre carpeta vacía, inicialización Git, SQLite,
  restart e idempotencia.
- **Output:** `tests/e2e/create-project.spec.ts`.
- **Checks:** todos los puntos E2E-02 pasan con exactamente un registro.

### Secuencia 12 — E2E-03: añadir, validar y arrancar flujo

- **Dependencia:** secuencia 11.
- **Trabajo:** probar petición completa, validación, plan, worktree, mock,
  check, SSE, interrupt, resume, approve/reject y commit.
- **Output:** `tests/e2e/add-validate-start-flow.spec.ts`.
- **Checks:** todos los pasos E2E-03 pasan; no hay commit antes de aprobar.

### Secuencia 13 — Conexión de agentes reales y permisos

- **Dependencia:** secuencias 4, 5, 6 y 12.
- **Trabajo:** añadir adaptadores opt-in para Claude Code SDK, Copilot SDK y
  Gemini CLI detrás de contratos idénticos al mock.
- **Output:** adapters reales, configuración local segura y health checks.
- **Checks:**
  - ausencia de key mantiene mock;
  - tool/MCP allowlist por nodo;
  - timeout;
  - redacción;
  - ningún fallback silencioso.

### Secuencia 14 — Gate final de producto

- **Dependencia:** secuencias 10, 11, 12 y 13.
- **Trabajo:** ejecutar lint/typecheck/unit/integration/E2E, review de listeners,
  scan de secretos, manifest e integridad; redactar README local.
- **Output:** README raíz, evidencia ejecutable local y checklist de release.
- **Checks no destructivos:**
  - `npm run typecheck`;
  - `npm run test`;
  - `npm run test:e2e`;
  - `npm run build`;
  - scan de secretos y de interfaces de red;
  - validación de manifest.

## Outputs mínimos por paquete

| Paquete | Output principal |
|---|---|
| `packages/domain` | contratos y estado tipado |
| `packages/scripts` | nodos locales, sin artefactos generados |
| `packages/backend` | LangGraph.js, SQLite, API, SSE, worktree/agente |
| `packages/frontend` | render, proyecto, flujo, ejecución e HITL |
| `tests` | unit, integración y tres E2E obligatorios |

## Definition of Done del plan

Se considerará completo únicamente con:

- tres E2E exactos verdes;
- un comando de arranque;
- LangGraph.js ejecutando los nodos;
- validaciones representadas por contratos/nodos reales;
- persistencia/restart verificados;
- worktree e HITL verificados;
- listeners local-only;
- cero secretos en evidencia;
- gate humano previo a commit;
- trazabilidad entre REQ-001, spec, plan, checks y outputs.

## Checks prohibidos en T-001

T-001 solo materializa documentación local. No se ejecutan:

- builds o instalaciones;
- cambios en código de control;
- pruebas contra servicios MCP o bases reales;
- limpieza/destrucción;
- commit, push, despliegue o publicación;
- lecturas o escrituras de secretos.
