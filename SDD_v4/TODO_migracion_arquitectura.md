# TODO · Migración de arquitectura SDD v4

## Baseline y gobierno

- Entrada de auditoría: `/tmp/1798137154054-copilot-tool-output-8aa0079f8a864d4cbce15731d2fa2943.txt`.
- Fecha de actualización: 2026-12-24 (auditoría, implementación domain-first y cierre AM-21).
- Contingencia: no existen registries `.atl`; no se crean ni se atribuyen decisiones a registries inexistentes.
- Restricción: `SDD_v4` es untracked dentro del Git root padre; no se realizan operaciones Git.
- Plan compatible: migración incremental; no se borran documentos históricos hasta indexarlos.

## Estado

| ID | Prioridad | Tarea | Dependencias | Archivos principales | Criterio verificable | Estado |
|---|---:|---|---|---|---|---|
| AM-01 | P0 | Registrar plan, ownership y contingencias | — | este archivo, `ARCHITECTURE.md` | Los cuatro dominios y configuración tienen propietario explícito | HECHO |
| AM-02 | P0 | Convertir SPEC y task plan en borradores con aprobación independiente | AM-01 | `flow_sdd`, `mcp-traceability.ts`, `workflow-graph.ts`, `server.ts` | Ningún artefacto pasa a `approved` en las funciones `create*`; existen gates separados y trazables | HECHO |
| AM-03 | P0 | Sacar runtime de refinamiento de `tests/` y `.data` | AM-01 | `agents/adapters`, `refinement-bridge.ts`, scripts/requirements | El backend no referencia `tests/copilot-turns` ni `.data/two-turn`; hay bootstrap reproducible | HECHO |
| AM-04 | P1 | Centralizar configuración en `factory_software/configuration` | AM-01 | `factory_software/configuration`, composition root | Configuración host/app/agente se interpreta en un único objeto validado | HECHO |
| AM-05 | P1 | Puertos de `flow_sdd` para agentes, skills y trazabilidad | AM-04 | `flow_sdd/ports`, `workflow-graph.ts` | `workflow-graph.ts` no importa la clase concreta `AgentRuntime` | HECHO |
| AM-06 | P1 | Frontera pública de `agents` | AM-04 | `agents/definitions`, `profiles`, `sessions-traces`, `runtime` | El composition root consume contratos/exports de `agents` | HECHO |
| AM-07 | P1 | Frontera pública de `skill_registry` | AM-04 | `skill_registry/ports` y consumidores | Agentes consumen resolver/documentos mediante DTOs acotados | HECHO |
| AM-08 | P1 | Persistencia lógica separada por ownership | AM-05/06 | SQLite/fachadas/repositorios | Sesiones de agente no son accedidas directamente como estado SDD | HECHO |
| AM-09 | P2 | Índice documental y superseded-by sin borrar histórico | AM-01 | `ARCHITECTURE.md`, docs históricos | Existe fuente canónica y cada documento histórico queda clasificado | HECHO |
| AM-10 | P0 | Validación focalizada y suite completa | AM-02..08 | tests/build | Preflight, typecheck, tests y build con evidencia real | HECHO_CON_BASE |
| AM-11 | P0 | Rechazo y versionado explícito de SPEC/task plan | AM-02 | `flow_sdd`, `mcp-traceability.ts`, `workflow-graph.ts`, UI | El rechazo exige feedback, vuelve al generador, crea una versión nueva y conserva historia local | HECHO |
| AM-12 | P1 | Fragmentar UI por feature | AM-01 | `packages/frontend/src/features` | Canvas, sesiones, agentes, auditoría y grafo no viven en `main.tsx` | HECHO |
| AM-13 | P1 | Matriz de quality/health | AM-04/10 | `factory_software/quality-health.ts`, `/api/quality/health` | Señales requeridas y opcionales con estado, comando y detalle verificable | HECHO |
| AM-14 | P1 | Sandbox operativo de agentes | AM-06/13 | `factory_software/sandbox.ts`, `agent-runtime.ts` | bubblewrap monta `/` en solo lectura, concede escritura al worktree y conserva timeout/output limit | HECHO_CON_RIESGO |
| AM-15 | P2 | Fixtures versionadas de dominio | AM-07 | `tests/skill-registry/fixtures/skill-harness-v1.json` | Fixture con `schema_version`, identificador y consumidores migrados | HECHO |
| AM-16 | P0 | E2E, registry y PostgreSQL | AM-10..15 | Playwright + registry/Postgres | Suites ejecutadas con prerrequisitos locales reales | HECHO |
| AM-17 | P2 | Limpieza de artefactos con reemplazo | AM-11..16 | fixture anterior, fachadas/wrappers históricos | Solo se borran artefactos sin consumidores; se escanean referencias restantes | HECHO_PARCIAL |
| AM-18 | P0 | Dependencias runtime a test/fixtures/artefactos | AM-03/17 | `packages/backend/src`, `packages/frontend/src` | Escaneo estricto devuelve cero rutas a pruebas, examples, fixtures, `.data` y `.playwright` | HECHO |
| AM-19 | P0 | Extraer módulos monolíticos | AM-18 | server, MCP, workflow, SQLite, Git, UI flow | Rutas, transporte, políticas, proyección, seed y feature UI tienen responsabilidades cohesionadas | HECHO |
| AM-20 | P1 | Retirar wrappers huérfanos | AM-06 | `agents`, composition root | No quedan consumidores de wrappers raíz de runtime/usage/context/trace | HECHO |
| AM-21 | P1 | Reducir remanentes grandes | AM-19 | server, MCP adapter, workflow, IncrementPanel | Ningún TS/TSX de producción supera 500 líneas y cada extracción tiene una responsabilidad cohesionada | HECHO |

## Evidencia del lote 1

- Implementación preparada dentro de `packages/backend/src` sin operaciones Git.
- `createSpecification` y `createTaskPlan` conservan estado `draft`; los métodos
  `approveSpecification` y `approveTaskPlan` son invocados únicamente tras gates
  de LangGraph y no por las fases de generación.
- `workflow-graph.ts` usa `SddAgentRuntimePort` y ya no importa `AgentRuntime`.
- El runtime Python se movió a `agents/adapters/refinement`; `tests/copilot-turns`
  conserva únicamente loaders de compatibilidad, y no existe referencia
  productiva a `.data/two-turn`.
- Se añadió `refinement:setup`, que instala dependencias fuera del repositorio.
- Se añadieron pruebas focalizadas en `architecture-boundaries.test.ts` y se
  actualizaron las expectativas de topología/reanudación.
- Evidencia estática: `rg` confirma cero referencias a `tests/copilot-turns` o
  `.data/two-turn` bajo `packages/backend/src`; `workflow-graph.ts` importa el
  puerto `SddAgentRuntimePort`.
- El gate MCP-SDD externo no permite registrar progreso gobernado: `runtime_schema_mismatch`.
- Se mantiene compatibilidad por fachadas/barrels y cambios incrementales.

## Evidencia del lote final

- `npm run preflight`: PASS (`node v22.24.0`, host Linux y loopback).
- `npm run typecheck`: PASS en `domain`, `backend` y `frontend`.
- Backend: 80/80.
- Domain: 11/11.
- `npm run build`: PASS en `domain`, `backend` y `frontend`.
- `agent-runtime.ts`, `context-agent.ts`, `mcp-traceability.ts`,
  `validation-nodes.ts` y `studio-graph.ts` ya no leen `process.env` de forma
  directa; reciben entorno y rutas desde `factory_software/configuration`.
- Los hijos MCP y agentes reciben únicamente HOME/LANG/PATH/CI y el `PYTHONPATH`
  construido por configuración. `DATABASE_URL` y
  `MCP_SDD_HOST_DATABASE_URL` no se heredan. La URL host solo se añade al canal
  explícito y autorizado de decisiones host.
- Las copias técnicas genéricas de `process.env` en `git-adapter.ts` permanecen
  intactas porque no forman parte de la configuración de aplicación/runtime.
- E2E: 15/15. Registry/Postgres: 5/5.

## Evidencia del lote 2

- Los gates `specification_approval` y `task_plan_approval` tienen rutas
  independientes de aprobación y rechazo. Rechazar exige feedback, registra
  el estado en `artifactHistory` y vuelve a generación. La revisión siguiente
  incrementa `specificationVersion`; para task plan, que no ofrece herramienta
  canónica de actualización, crea un artefacto nuevo y conserva
  `taskPlanVersion` como versión optimistic-lock del artefacto actual y
  `taskPlanRevision` como revisión lógica. Ambas son visibles en el historial.
- `LocalMcpTraceability`, las pruebas de topología y Playwright ejercitan el
  rechazo de ambas artes y verifican las versiones 2.
- `main.tsx` queda como composition root de la aplicación; Canvas, sesiones,
  agentes, auditoría y LangGraph se movieron a `packages/frontend/src/features/`.
- `GET /api/quality/health` expone runtime, preflight, typecheck, tests, build,
  E2E, registry/Postgres, MCP y sandbox con estado/comando/detalle.
- El runtime real de Copilot usa bubblewrap por defecto: `/` es de solo lectura,
  el worktree activo es la única escritura concedida por montaje, hay sesión de
  proceso propia, timeout y límite de salida configurables. La red sigue
  compartida porque el CLI necesita acceder al servicio del modelo.
- Se sustituyó `calculadora-cientifica-web.json` por
  `skill-harness-v1.json` (`schema_version: 1`) y se migraron sus consumidores.
- Prerrequisitos encontrados: bubblewrap, navegador Chromium/Chrome, `psql`,
  `pg_config` y `initdb` en su bin directory. E2E y registry/Postgres se ejecutaron.

## Lote de auditoría domain-first

### Extraído

- Rutas HTTP de observabilidad, catálogo, proyectos, incrementos y revisión de
  requisitos, fuera de `server.ts`.
- Adaptador real MCP y transporte MCP separados bajo `flow_sdd/adapters`; el
  adaptador local en memoria queda aislado y no importa fixtures.
- Orquestación LangGraph bajo `factory_software/orchestration`; políticas e
  inicialización SDD bajo `flow_sdd/application`.
- Proyección de canvas fuera de `SqliteStore`.
- Semilla local de implementación fuera de `git-adapter.ts`.
- Feature de flujo extraída de `main.tsx` a `features/flow/FlowView.tsx`.
- Pruebas de frontera para rutas productivas a pruebas/fixtures/artefactos,
  imports backend desde frontend e imports de infraestructura desde dominio.

### Eliminado

- `packages/backend/src/agent-runtime.ts`
- `packages/backend/src/agent-usage.ts`
- `packages/backend/src/context-builder.ts`
- `packages/backend/src/tool-trace.ts`

Sus consumidores usan ahora las APIs públicas de `agents`.

### Validación del lote actual

- `npm run preflight`: PASS.
- `npm run typecheck`: PASS.
- Backend: 80/80; domain: 11/11.
- Build: PASS.
- Playwright: 15/15.
- Registry/Postgres: 5/5.
- Escaneo productivo: 0 referencias de ruta a `test/`, `tests/`,
  `__tests__`, `fixture/`, `fixtures/`, `examples/`, `.data/` o `.playwright`.
- Frontend: 0 imports de `packages/backend` o `backend/src`.
- Dominio: 0 imports de infraestructura Node, React, Fastify o PostgreSQL.

## Limpieza de este lote

### Eliminado

- `tests/skill-registry/fixtures/calculadora-cientifica-web.json`.
  Justificación: no quedan referencias tras el escaneo; existe reemplazo
  versionado `skill-harness-v1.json`; tests del registry/Postgres pasan.

### Conservado deliberadamente

- Loaders heredados de `tests/copilot-turns` permanecen únicamente como
  superficie histórica/operativa de pruebas; no los importa runtime productivo.
- Planes `TODO-refinamiento.csv`, `TODO_next_stpes.csv` y documentos `AUDIT-*`:
  aportan trazabilidad histórica o son consumidos por README/planes.
- `evidencia/*` e imágenes: conservadas por su valor histórico; no existe
  todavía un índice que las sustituya con propósito confirmado.
- `.data`, `node_modules`, `dist` y `.playwright-artifacts`: son artefactos
  generados excluidos expresamente del objetivo.

## Pendientes honestos y riesgos

1. **P1 · Aislamiento de red:** bubblewrap protege filesystem/procesos, pero
   comparte red (`--share-net`) con el CLI. Bloquearla requeriría un proxy local
   permitido por el proveedor o ejecución offline. No afirmar aislamiento OS
   completo.
2. **P2 · Matriz de health:** la matriz identifica disponibilidad y comandos;
   no persiste por sí sola la evidencia de cada ejecución. La evidencia de este
   lote está documentada aquí.

## Corrección de cierre MCP real

- Validación final de regresión: preflight, typecheck, backend 83/83, domain
  11/11 y build: PASS.
- El conflicto del proyecto no era estado previo de la base efímera: la
  configuración central eliminaba `DATABASE_URL` del proceso MCP-SDD, que
  reutilizaba otra configuración persistente del repositorio externo.
- `McpSddTransport` serializa herramientas MCP/decisiones host sobre stdio.
- `DATABASE_URL` se entrega únicamente al proceso MCP/host autorizado; no se
  entrega a agentes ni al entorno de Copilot.
- El canal host recibe simultáneamente el rol runtime y el rol host para que
  `verify_execution_access` compruebe la separación de privilegios.
- El replay no depende de variables de entorno host y soporta
  `documentation-agent`.
- El runner privilegiado carga pruebas de proyecto con `importlib` en modo
  aislado y excluye `.sdd-worktrees` y `tests/sdd`.
- El caso negativo termina localmente en `terminal/blocked` antes de abrir una
  ejecución host; por tanto MCP conserva la tarea `ready` y no crea receipts.
- Evidencia real: `npm run test:closure` terminó con `API OK` y
  `Playwright OK` contra PostgreSQL temporal y MCP-SDD real.

## Cierre de AM-21 · Remanentes grandes

### Líneas resultantes

- `server.ts`: 132; conserva únicamente wiring, bootstrap y registro de
  capacidades.
- `flow_sdd/adapters/mcp-traceability.ts`: 183; conserva la fachada pública y
  delega en módulo de proyecto, ciclo de artefactos, canvas y verificación.
- `factory_software/orchestration/workflow-graph.ts`: 95; conserva la
  composición y topología LangGraph.
- `IncrementPanel.tsx`: 83; conserva la composición visual y API pública.
- Mayor TS/TSX productivo restante: `SystemCredentials.tsx`, 454 líneas. No
  necesita división técnica en este lote porque mantiene una única
  responsabilidad de feature; el gate objetivo es `< 500`.

### Módulos creados

- `flow_sdd/adapters/`: `mcp-project.ts`, `mcp-artifact-lifecycle.ts`,
  `mcp-canvas-projection.ts`, `mcp-verification.ts`, `mcp-envelope.ts`.
- `flow_sdd/application/`: `artifact-lifecycle-policy.ts` y
  `requirement-registration.ts`.
- `flow_sdd/http/`: `requirement-routes.ts` y `workflow-event-routes.ts`.
- `factory_software/orchestration/nodes/`: fábricas independientes de
  preflight, SPEC, planificación, ejecución, verificación, aprobación y
  commit.
- `factory_software/http/`: hooks de mutación, rutas runtime y lifecycle.
- `frontend/src/features/increments/`: tipos, servicio, reducer, hooks de panel
  y revisión, formularios, item y vista de revisión.

### Eliminado o consolidado

- Se retiró la implementación monolítica interna de los cuatro módulos, no su
  API pública.
- No se introdujeron wrappers de compatibilidad nuevos. Tras el escaneo,
  tampoco quedan consumidores productivos a retirar de una fachada anterior.

### Validación del lote AM-21

- `npm run preflight`: PASS.
- `npm run typecheck`: PASS.
- Backend: 81/81; domain: 11/11.
- `npm run build`: PASS.
- Playwright: 15/15.
- Registry/Postgres: 5/5.
- Escaneo de dependencias productivas por paths/imports: 0 referencias a
  `test/`, `tests/`, `__tests__/`, `fixture/`, `fixtures/`, `examples/`,
  `.data/` o `.playwright`; 0 imports backend en frontend; 0 imports de
  infraestructura en dominio.
- Test estructural nuevo: ningún TS/TSX productivo supera 500 líneas.
- `npm run test:closure`: FAIL en la decisión host MCP-SDD (`ValueError`,
  HTTP 500). No se reintentó ni simuló; permanece evidencia de riesgo MCP real.

Por MCP real y la red compartida del sandbox, la migración de arquitectura **no
se declara finalizada**. AM-21 queda verificada de forma local y compatible;
los riesgos externos permanecen explícitos.

## Backlog de auditoría de escalabilidad · 2026-12-26

Los puntos siguientes se registran desde la auditoría estática del 26-12-2026.
Se resolverán en orden de riesgo, actualizando estado y evidencia tras cada lote.

| ID | Prioridad | Tarea | Archivos principales | Criterio de cierre | Estado |
|---|---:|---|---|---|---|
| AUD-01 | P0 | Serializar todas las operaciones LangGraph por `thread_id` (start, approve, reject y reanudaciones), sosteniendo el lock hasta completar ejecuciones en segundo plano | `flow_sdd/http/requirement-routes.ts`, `sqlite-store.ts` | Como máximo una invocación mutante por thread; lock transaccional compartido, conflicto explícito y recuperación al morir el proceso | HECHO · prueba HTTP concurrente y prueba entre conexiones SQLite |
| AUD-02 | P1 | Persistir AgentSession antes de preparar skills/contexto y registrar fallos de preparación | `agents/runtimes/agent-runtime.ts`, sesiones | Cada intento recibe sesión persistida con estado terminal y causa saneada aunque falle el preflight | HECHO · prueba de fallo y redacción de secretos |
| AUD-03 | P1 | Normalizar runtime Python de refinamiento con el ciclo de vida/contrato de sesiones de agentes | `orchestration/nodes/implement.ts`, adapter de refinement, ports | Errores conservan causa; sesiones usan una única fachada de persistencia y trazabilidad | HECHO · facade compartida, causa conservada y test de ciclo externo |
| AUD-04 | P1 | Separar aplicación de ciclo de vida de requisitos de handlers HTTP | `flow_sdd/http/requirement-routes.ts`, `flow_sdd/application/requirement-workflow-service.ts` | Rutas traducen HTTP y delegan validación, start/approve/reject, sincronización y política de error | HECHO · servicio de aplicación y prueba HTTP concurrente |
| AUD-05 | P1 | Corregir dirección de dependencias entre Flow SDD, factory, agentes y skill registry | `flow_sdd/ports`, `flow_sdd/application`, rutas y adaptadores | Puertos consumen contratos neutrales; Flow SDD no importa infraestructura concreta ni clases internas de otros dominios | HECHO · test estructural de fronteras |
| AUD-06 | P1 | Mover `checkClosure` fuera del módulo de nodo `verify` | `orchestration/nodes/commit.ts`, `verify.ts`, módulo de política | Ningún nodo importa otro nodo para reutilizar política | HECHO |
| AUD-07 | P1 | Mantener GraphState como contrato de dominio y comprobar exhaustivamente el schema LangGraph | `domain/src`, `orchestration/workflow-graph.ts` | TypeScript falla si falta o sobra una clave de GraphState en el schema LangGraph | HECHO · `satisfies Record<keyof GraphState, unknown>` |
| AUD-08 | P1 | Preservar error y traza parcial del grafo especialista al fallar selección/contexto | `skill-registry/observer.ts`, `specialist-graph.ts` | Fallos guardan fase/nodo y detalle saneado sin descartar trazas emitidas | HECHO · prueba de fallo de catálogo |
| AUD-09 | P1 | Hacer contextual el prompt de documentación | `orchestration/nodes/create-documentation.ts` | Ningún dominio de producto está hardcodeado; prompt deriva de requisito/artefactos | HECHO |
| AUD-10 | P2 | Renombrar/separar el cursor `refinementIndex` compartido por ejecución normal y refinamiento | dominio y nodos de workflow | El cursor nuevo representa tareas de ejecución; checkpoint antiguo migra por alias compatible | HECHO · `executionTaskIndex`, fallback legacy cubierto por topología |
| AUD-11 | P2 | Extraer observer en catálogo/query, resolución y validación/observabilidad | `skill-registry/observer.ts`, `postgres-catalog.ts`, `skill-resolver.ts`, `skill-document-delivery.ts` | Cada módulo tiene una responsabilidad y contratos explícitos; el facade conserva API pública | HECHO · observer reducido a configuración y fachada |

### Evidencia inicial

- El auditor estático encontró 117 módulos TS y 286 imports relativos, sin ciclos directos.
- `registerMutationLocks` libera bloqueos en `onResponse`, pero `/approve` mantiene `graph.invoke` en segundo plano; `/reject` y `/start` pueden operar sobre el mismo hilo. AUD-01 corrige primero este riesgo.
- No se ejecutaron pruebas durante la auditoría inicial; el cierre de cada cambio registrará validación propia.

### Lote de resolución 1 · 2026-12-26

- `requirement-routes.ts` bloquea start/approve/reject por requisito mientras
  el handler opera sobre el hilo. La aprobación transfiere el lock a su tarea
  de fondo y lo libera al finalizar; aprobaciones repetidas conservan el 202.
- `AgentRuntime` persiste `preparing` antes de crear `.sdd-agent` y resolver
  contexto/skills. Los fallos pasan por el lifecycle común y quedan como
  sesión `error`; una regresión fuerza un fallo de filesystem y lo comprueba.
- El runtime Python ya propaga el error real de `refineTask` y escribe sesiones
  mediante `store.agents.sessions.save`. Aún tiene un ciclo de ejecución propio.
- `Operation`/`SkillNode` pasan al contrato de dominio. Las rutas de incrementos
  y revisión dependen de `SddAgentRuntimePort`, no de `AgentRuntime`.
- `checkClosure` vive en `orchestration/release-closure.ts`; `commit` ya no
  importa otro módulo de nodo.
- El resolver conserva nodo fallido y traza parcial del subgrafo especialista;
  test de catálogo fallido confirma el resultado sin persistir el mensaje
  sensible de origen.
- El prompt del agente de documentación se construye desde proyecto, requisito,
  SPEC y plan; se retiró la referencia fija a una calculadora.
- Validación ejecutada tras el lote: `npm run typecheck` de los tres workspaces
  PASS; backend `npm test` PASS, 90/90; `npm run build` de los tres workspaces
  PASS. En ese momento quedaba pendiente la prueba directa de concurrencia,
  que se añadió en el lote siguiente.

### Lote de resolución 2 · 2026-12-26

- El lock LangGraph pasó a la tabla `workflow_run_locks` de SQLite. La
  adquisición usa `BEGIN IMMEDIATE`, token único por request y PID/token de
  proceso. Los handlers start/approve/reject liberan el lock al responder;
  approve lo conserva hasta cerrar la tarea de fondo. Al tomar un lock dejado
  por proceso muerto, el siguiente proceso puede recuperarlo.
- Pruebas: un test HTTP suspende el `invoke` de approve y confirma que reject
  devuelve `GRAPH_RUN_ALREADY_ACTIVE`; luego libera el run y confirma que la
  ruta ya llega a validar el checkpoint. Otro test abre dos conexiones SQLite,
  verifica exclusión, propietario de liberación y readquisición.
- Validación y sincronización se movieron a
  `RequirementWorkflowService`. Las rutas de inicio, aprobación y rechazo
  traducen resultado de aplicación a HTTP. La persistencia se inyecta por un
  puerto y la publicación de increments usa `store.transaction`.
- `SddWorkflowGraphPort` reemplaza imports concretos al grafo en Flow SDD;
  `Operation`/`SkillNode` viven en dominio y los consumidores usan el barrel
  público de Skill Registry. MCP-SDD recibe configuración desde el composition
  root, y ya no importa `factory_software/configuration`.
- `GraphState` conserva una verificación exhaustiva de claves contra el schema
  manual de LangGraph. El cursor se renombró a `executionTaskIndex`; el alias
  `refinementIndex` queda solo para cargar checkpoints históricos.
- `observer.ts` se dividió en `postgres-catalog.ts`, `skill-resolver.ts` y
  `skill-document-delivery.ts`; conserva exports compatibles. Se añadió una
  prueba estructural que bloquea dependencias directas de Flow SDD hacia
  factory, runtime, almacenamiento SQLite concreto y puertos internos.
- El lifecycle Python ahora registra sesiones externas por el facade de
  agentes y publica outcomes; los errores no se convierten en pausa genérica.
  Las sesiones de fallo almacenan un resumen redactado de credenciales, URLs y
  rutas.
- E2E detectó una expectativa vieja de 32 edges, mientras backend/domain ya
  fijaban 33. Se alineó la expectativa y la suite Playwright terminó 15/15.

## Hallazgos del piloto Copilot real · 2026-12-26

La ejecución real del flujo `test_harness_4` expuso fallos que las pruebas de
fixture no detectaban. Se registran y cierran aquí antes de escalar el piloto.

| ID | Prioridad | Hallazgo y resolución | Evidencia | Estado |
|---|---:|---|---|---|
| AUD-12 | P0 | La política shell evaluaba el comando compuesto como una sola cadena y rechazaba `git status && ls` porque `ls` no estaba permitido. Se evalúan todos los `commandSegments` individualmente, cualquier deny prevalece, y execution/testing permiten `ls`, `pwd` y `find` acotados. | Regresiones para inspección compuesta y denegación de `git push`/`rm -rf`; prueba real de permisos pasó las tareas. | HECHO |
| AUD-13 | P1 | El selector LLM copiaba UUID largos y a veces omitía caracteres. El protocolo ahora devuelve índices de candidatos; el host convierte índices a IDs exactos y valida rango, duplicados y cardinalidad. | Prueba del parser para índices válidos, fuera de rango y duplicados; cinco fases reales seleccionaron y entregaron la versión fijada. | HECHO |
| AUD-14 | P1 | El fixture real dejaba sin definir catálogo de funciones, gramática y runner, por lo que el agente de requisitos pidió aclaración en una ejecución desatendida. Se precisó el requerimiento de prueba con criterios ejecutables y se mantuvo el gate humano posterior a la implementación. | Ejecución Copilot real avanzó por requisitos, planificación, ejecución, pruebas, documentación, verificación e integridad hasta `human_approval`. | HECHO |
| AUD-15 | P2 | La prueba PostgreSQL comparaba profundamente trazas que incluyen UUID y duración variables. Se compara ahora el contenido estable de decisión y la topología/status de nodos, manteniendo el vínculo del run con la sesión. | `npm run test:registry`: 5/5. | HECHO |
| AUD-16 | P0 | El verificador daba 60 s al script completo aunque ejecutara Playwright, y la rama de error perdía el conteo TAP anterior, reportando falsamente cero pruebas. Playwright usa 180 s y la rama de error conserva conteos TAP y no añade diagnóstico de cero pruebas cuando sí hubo tests. | `verify-runner.test.ts`: 6/6, incluida regresión de Node tests que pasan antes de fallo combinado. | HECHO |
| AUD-17 | P0 | El perfil `execution` rechazaba comandos de inspección de solo lectura que Copilot necesitó (`true`, `command -v`, `rg`, `npx` y `test -f`). Cada rechazo cancelaba la llamada compuesta completa con “The user rejected this tool call”. | `default-profiles.ts` acota esos ejecutables; la prueba política cubre los comandos compuestos observados y mantiene deny de `git push`/`rm -rf`. | HECHO · prueba política 4/4 y piloto real PASS |
| AUD-18 | P1 | El perfil de pruebas tampoco permitía `rg`, `npx`, `test`, `cat`, `head` y `printenv` en inspecciones/ejecuciones reales; testing podía terminar sin `test-results.md` aunque hubiera suites. | Perfil testing actualizado; sus instrucciones exigen guardar evidencia PASS/FAIL en `test-results.md`. | HECHO · piloto real PASS, artefacto presente |
| AUD-19 | P1 | El fixture real dejaba al agente de ejecución sin un contrato suficientemente concreto para los archivos mínimos y el lexer; iteraciones llegaron a generar pruebas/imports sin producto y a colgar con `1e3`. | Skills y requerimiento especifican `package.json`, `src/calculator.js`, `src/index.html`, error de sintaxis para `1e3` y guard de fin de entrada. | HECHO · piloto real PASS con artefactos íntegros |
| AUD-20 | P2 | Playwright falla al consultar un cuerpo HTTP vacío durante un reinicio del backend de desarrollo; editar el código durante una corrida hace fallar el test antes de consultar estado. | La validación se ajusta a corridas limpias sin cambios concurrentes. | HECHO · procedimiento |

### Validación final del piloto y del repositorio

- Flujo SDD_v4 con Copilot real y PostgreSQL aislado: terminó en
  `awaiting_approval` / `human_approval`, con `Integridad local válida: 5
  artefactos comprobados`. Las cinco fases requirieron runtime Copilot y
  registraron selección/entrega confirmada de su versión de skill; todas
  guardaron IDs de las sesiones contexto y skill. El verificador del flujo
  ejecutó 2 pruebas Node: 2 pasadas, 0 fallos.
- `npm test`: PASS (backend 100/100, domain 11/11).
- `npm run typecheck`: PASS en domain, backend y frontend.
- `npm run build`: PASS en los tres workspaces.
- `npm run test:e2e`: PASS (15/15).
- `npm run test:registry`: PASS (5/5), con PostgreSQL local real.
- Las ejecuciones tempranas del Playwright envolvente se interrumpieron o
  fallaron por problemas registrados en AUD-12 a AUD-20. Se corrigieron y se
  completó una corrida envolvente limpia al final de esta continuación.

### Continuación del piloto real

- Los eventos persistidos permitieron localizar las denegaciones efectivas de
  comandos shell; no eran fallos del SDK ni del parser. Se alinearon los
  permisos por perfil con comandos de inspección y verificación concretos.
- Una ejecución posterior creó `package.json`, `src/calculator.js`, la UI y
  pruebas unitarias; el workflow alcanzó integridad y señaló la ausencia de
  `test-results.md`. El agente de pruebas también encontró una inspección `cat`
  rechazada. Se corrigieron ambos puntos.
- Validación final del repositorio después de esos cambios: `npm test` PASS
  (backend 100/100, domain 11/11), `npm run typecheck` PASS y `npm run build`
  PASS en domain, backend y frontend.
- `npm run test:e2e:real-skills`: PASS, Playwright `1 passed` en 7.8 minutos;
  el flujo terminó en `human_approval` con 6 checks y produjo
  `test-results.md`. Las cinco fases ejecutaron Copilot real y conservaron
  selección y entrega confirmada de la skill fijada para su fase, junto con
  los identificadores de los agentes de contexto y selección.
- `test-results.md`, `package.json`, módulo de cálculo, UI y suite quedaron
  presentes al validar integridad. El wrapper ejecutó `npm test` en el
  worktree generado antes de completar la aprobación humana.

## Próximo punto de arquitectura

| ID | Prioridad | Tarea | Motivación | Criterio verificable | Estado |
|---|---:|---|---|---|---|
| AUD-21 | P1 | Integrar MCP-SDD en SDD_v4 como un dominio interno del proyecto, retirando su operación como servicio independiente | MCP-SDD solo lo consume SDD_v4; ejecutarlo y publicarlo como servicio separado añade despliegue, transporte y puntos de fallo sin aportar un consumidor externo actual. La propiedad interna del dominio mejorará la consistencia de versiones, transacciones y ciclo de vida. | El dominio MCP-SDD vive en módulos propios dentro del backend; LangGraph y la aplicación lo consumen mediante puertos/servicios internos explícitos; sus persistencia, contratos, aprobaciones y trazas mantienen las garantías existentes; no hay dependencia de red ni proceso MCP-SDD separado en la ruta de producción; migración de datos/versiones documentada y probada; typecheck, build y suites backend, E2E y registry pasan. | HECHO · suites y cierre PostgreSQL/host/Playwright PASS; verificación de upgrade poblado documentada |

Fases de AUD-21:

1. **Propiedad de código y contratos (HECHO).** Crear `mcp_sdd` dentro del
   backend y trasladar allí la fachada, tipos, política de ciclo de artefactos,
   proyección y adaptadores del dominio. `server.ts` importa la fachada desde
   `mcp_sdd`; `flow_sdd` solo ve sus puertos. Test arquitectónico impide que el
   dominio importe internals de Flow SDD.
2. **Persistencia y reglas internas (HECHO).** Inventariar el subconjunto
   de entidades/tablas que SDD v4 realmente usa y portar sus operaciones al
   dominio con repositorios PostgreSQL propios. Conservar idempotencia,
   versionado, auditoría, transacciones y el rol separado para decisiones del
   host. `PostgresProjectRepository` registra proyectos con transacción,
   bloqueo advisory, validación de identidad y auditoría.
   `PostgresArtifactRepository` crea cambios, requisitos e informes de
   verificación; crea/revisa/aprueba SPEC, crea/aprueba task plans,
   materializa tareas y actualiza fases con transacciones y controles de versión,
   auditoría de cambio y claves de idempotencia compatibles con el hash Python.
   La lectura de contexto/canvas y materialización de tareas también ya
   consultan PostgreSQL directamente. La aprobación de requisitos y archivo de
   proyecto usan el repositorio host PostgreSQL dedicado, que verifica
   `mcp_sdd_host` sobre `mcp_sdd`; health de ambos repositorios es directo.
   El informe de verificación se escribe en PostgreSQL desde el dominio
   interno, con aprobación vigente, versión y replay idempotente. El catálogo
   versionado de tests también es interno; su propuesta conserva revisiones
   inmutables, cobertura, validación de alcance y replay por clave. Un test
   aplica sus reglas Python al catálogo creado por TypeScript y confirma que
   digest de SPEC, contrato de tarea y digest de revisión coinciden. Las
   decisiones host siguen un puente Python interno dedicado. La
   prueba `scripts/test-project-mcp.sh` aplicó las 25 migraciones locales a
   PostgreSQL temporal, verificó registro idempotente, nueve fases
   por cambio, replay y conflicto de requisitos, hash de idempotencia cruzado
   con Python, aprobación vigente, revisión de SPEC, aprobación de SPEC y task
   plan, contexto/canvas, materialización idempotente de tareas, actualización
   de fase, verificación de identidad del host (`mcp_sdd_host`/`mcp_sdd`),
   archivo idempotente, creación/replay de informe de verificación, alta/listado
   y replay de test, y permisos del rol host. Se eliminó el cliente MCP stdio,
   `mcp_sdd.server` y toda referencia de producción al checkout hermano. El
   código Python del dominio y las 25 migraciones ahora viven en
   `packages/backend/python`; el puente host carga esa copia interna. La ruta de
   refinamiento también usa el dominio interno; su conveniencia funcional se
   sigue evaluando en su TODO específico.
3. **Retirar el protocolo MCP de producción (HECHO).** El backend ya no importa
   `@modelcontextprotocol/sdk` desde `mcp_sdd`, no inicia `python -m
   mcp_sdd.server` y no resuelve `MCP_SDD_REPO_PATH`. La única frontera de
   proceso del dominio es `McpSddHostBridge`, que invoca localmente las
   decisiones confiables `check_closure`, `execute_tasks` y `accept_execution`.
4. **Migración y cierre (HECHO).** La migración de código conserva el
   historial Alembic y no cambia tablas ni datos; una base nueva usa las 25
   migraciones internas y una instalación existente no necesita transformar
   datos. `docs/mcp-sdd-internal-migration.md` documenta instalación,
   actualización y rollback. `scripts/test-project-mcp.sh` probó PostgreSQL
   nuevo y volvió a ejecutar Alembic sobre la base poblada comprobando que no
   cambia la cantidad de proyectos, cambios, artefactos ni tareas.
   `scripts/test-task-closure.sh` pasó los escenarios de cierre host PASS y
   bloqueo por test fallido, incluida la auditoría del grafo, aceptación
   idempotente, rechazo de commit modificado y Playwright. La selección de
   agente fixture quedó separada del modo de persistencia PostgreSQL; la
   auditoría valida secuencias LangGraph con eventos de reanudación, sesiones
   por tarea y el envelope real del repositorio PostgreSQL. Las fixtures del
   formulario ya no dependen de `examples/` desde código productivo.

   Verificación final: `npm test`, `npm run typecheck`, `npm run build`,
   `npm run test:e2e` (15/15), `npm run test:registry` (5/5),
   `scripts/test-project-mcp.sh` y `scripts/test-task-closure.sh` pasaron.

AUD-21 queda cerrado con el dominio PostgreSQL interno y la ejecución host
probados. La prueba de migración sobre una base poblada vuelve a ejecutar el
head actual; una restauración histórica previa a 20261216_0025 aún debe
validarse contra una copia representativa del despliegue antes de actualizar
esa instalación.
