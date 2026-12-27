# REQ-001 — Aplicación independiente de orquestación SDD local

## Metadatos locales

- **Proyecto:** `plugin_sdd`
- **Cambio local:** `SDD_v4`
- **Tarea de materialización:** `T-001 — artefactos SDD locales`
- **Estado documental:** normalizado; pendiente de aprobación humana externa
- **IDs canónicos / aprobación MCP-SDD:** obligatorios; se resuelven y persisten
  desde el runtime real, sin inventar estados
- **Archivo de origen:** `REQ-001-aplicacion independente.md`

## Contingencia de ejecución

El runtime MCP-SDD se usa como fuente de verdad. Los artefactos locales son
checkpoints/cache de ejecución, nunca una sustitución de los registros MCP.
Las decisiones humanas requieren el rol host dedicado; si no está configurado,
el flujo se bloquea sin registrar una aprobación simulada.

## Petición completa

Construir una aplicación web local e independiente de VS Code que permita crear
proyectos desde cero, añadir y validar un flujo SDD, arrancarlo, orquestar agentes,
supervisar su ejecución y resolver los puntos humanos de aprobación.

La aplicación será estrictamente:

- **local-only y mono-usuario**;
- **independiente de VS Code**;
- **sin servidor remoto, nube, autenticación, RBAC, tenancy ni despliegue**;
- capaz de operar sobre carpetas y repositorios reales;
- recuperable tras reinicios mediante checkpoints persistidos;
- utilizable con un adaptador mock de agente sin API keys.

## Objetivo de producto

Separar:

1. un motor de ejecución en segundo plano basado en LangGraph.js;
2. una interfaz web local React/Vite para mando, inspección y control humano;
3. adaptadores gobernados para agentes, Git, checks y herramientas locales.

El humano intervendrá únicamente en decisiones explícitas: ambigüedades,
aprobación/rechazo y commit final. Ninguna aprobación humana se simulará.

## Alcance obligatorio

### 1. Arquitectura y stack

Se utilizará un monorepo TypeScript con workspaces:

```text
/
├── package.json
├── packages/
│   ├── backend/
│   ├── frontend/
│   ├── domain/
│   └── scripts/
└── tests/
```

Decisiones fijas:

- **Runtime:** Node.js + TypeScript.
- **Control plane:** `@langchain/langgraph` (LangGraph.js), no un motor de flujo
  ad hoc ni un simple scheduler manual.
- **Persistencia de grafo:** `SqliteSaver` y un archivo SQLite local.
- **Backend:** Hono, Fastify o Express, enlazado solo a `127.0.0.1`.
- **Streaming:** SSE; WebSockets solo si se justifica.
- **Frontend:** React + Vite + TypeScript.
- **Arranque:** un único comando desde la raíz, fijado como `npm run dev`,
  que levanta backend y frontend de forma coordinada.
- **Aislamiento:** cada tarea se ejecuta en su propio `git worktree`; el árbol
  principal nunca recibe ediciones del agente.
- **Python:** los proyectos Python se validarán con su `.venv` o `uv run`;
  no se mezclará su entorno con el del orquestador.

### 2. Flujo SDD obligatorio

Cada run seguirá un grafo serializable, auditable y reanudable:

1. `bootstrap_project`: crea o carga el proyecto local y valida su repositorio.
2. `spec_parser`: normaliza requisitos, alcance y criterios de aceptación.
3. `validate_requirement`: ejecuta validaciones deterministas del requisito.
4. `worktree_setup`: prepara rama `sdd-<id-local>` y worktree aislado.
5. `agent_implement`: invoca el adaptador asignado dentro del worktree.
6. `verify_deterministic`: ejecuta checks reales, sin IA.
7. `route_evaluation`: decide retry, revisión humana o bloqueo.
8. `human_approval`: pausa mediante `interrupt()` y persiste el estado.
9. `commit_and_finish`: solo después de aprobación realiza commit y,
   opcionalmente, merge/limpieza.

Si los checks fallan y quedan reintentos, el output verificado vuelve a
`agent_implement`. El límite será finito y configurable. Si el humano rechaza,
su feedback verificado vuelve al agente. No existirán bucles ilimitados.

### 3. Validaciones locales como nodos de decisión

Las responsabilidades de validación de V4 son obligaciones locales,
no artefactos generados reutilizables. Se conectarán al grafo mediante contratos
tipados y adapters allowlisted:

| Fuente local V4 | Nodo V4 | Función |
|---|---|---|
| `scripts/check-node-version.mjs` | `validate_runtime` | decidir si Node/npm cumplen el contrato |
| `scripts/check-test-environment.mjs` | `validate_host_capabilities` | decidir disponibilidad de runners y aislamiento |
| `runners/sdd_host.py` + `runners/typescript-calls.cjs` | `verify_deterministic` | ejecutar validaciones fijadas por el host, nunca comandos elegidos por el agente |
| `scripts/release-assets.mjs` + `build-release-manifest.mjs` | `prepare_validation_manifest` | fijar entradas y huellas de los artefactos de validación |
| `scripts/verify-packaged-vsix.cjs` | `validate_release_integrity` | adaptar sus reglas de integridad al empaquetado web local |

El runtime V4 no cargará `dist`, VSIX, archivos tar, `node_modules`, logs,
manifiestos generados ni reportes de release externos. Las capacidades necesarias
se implementarán en V4 con entrada/salida JSON acotada. Los scripts no decidirán
por texto libre: devolverán un resultado tipado `pass`, `fail`, `blocked` o
`inconclusive`, código estable, resumen seguro y hashes de entrada/salida.

### 4. Backend

Capacidades mínimas:

- inventario local de proyectos;
- creación de proyecto desde una carpeta vacía o repositorio Git;
- persistencia local versionada de requisito, spec, plan, tareas, checks,
  checkpoints, aprobaciones y auditoría;
- selección de agente mock/stub, Claude Code SDK, Copilot SDK o Gemini CLI;
- configuración por nodo de herramientas/MCP permitidos;
- hooks que autoaproban lectura/escritura dentro del worktree y checks;
- bloqueo o escalado a `interrupt()` de comandos destructivos, cambios de
  permisos, publicación o salida de la política local;
- timeouts y límites de iteración;
- arranque, pausa, reanudación, cancelación e inspección;
- API y SSE sin aceptar conexiones externas.

Endpoints mínimos:

- `GET /api/health`
- `GET /api/projects`
- `POST /api/projects`
- `GET /api/tasks`
- `POST /api/tasks`
- `GET /api/tasks/:id`
- `POST /api/tasks/:id/approve`
- `POST /api/tasks/:id/reject`
- `POST /api/tasks/:id/open-vscode`
- `GET /api/events`
- `POST /api/flows` para añadir y validar un flujo SDD;
- `POST /api/flows/:id/start` para arrancar un flujo validado.

### 5. Frontend

La UI local deberá proporcionar:

#### Vista de proyectos

- alta de proyecto desde cero;
- ruta local validada y estado Git;
- creación y selección de cambio;
- modo vacío sin errores ni datos inventados.

#### Vista de ejecución y revisión

- cabecera con proyecto, rama/worktree, workers, estado SQLite y consumo
  resumido;
- lista de tareas y su estado;
- diagrama del grafo con nodo completado, activo, pausado o bloqueado;
- pestañas `spec.md`, diff, logs en streaming y resultados de test;
- iteraciones, tiempo y, si existe, uso de tokens;
- panel HITL con `Approve & Commit`, `Reject & Re-run Agent` y
  `Open in VS Code`;
- feedback obligatorio al rechazar;
- estado de integraciones locales y Python/`uv`.

#### Vista de pilotaje

- columnas `Pending / Backlog`, `Running`, `Pending Human Review` y
  `Completed Today`;
- resumen `PASS/FAIL`, tests superados, duración, cobertura y estado de
  lint/typecheck;
- detalle por test con salida cruda acotada y sanitizada;
- monitor de agentes y creación de una nueva tarea;
- acciones masivas solo sobre tareas que ya hayan superado validación
  determinista.

La interfaz será oscura, accesible, responsive y segura ante Markdown/HTML
procedente de agentes o artefactos. Todo contenido se escapará o procesará con
un renderer allowlisted; no se ejecutará HTML arbitrario.

## E2E exactos obligatorios

### E2E-01 — render

Dado un directorio temporal y el adaptador mock, cuando se ejecuta
`npm run dev` desde la raíz, entonces:

1. backend y frontend quedan disponibles únicamente por loopback;
2. un navegador abre la URL local y ve título, panel SDD, navegación y estado
   de salud;
3. se muestra el estado vacío sin errores;
4. el streaming SSE conecta;
5. contenido de prueba con HTML/JavaScript no se ejecuta;
6. el proceso termina limpiamente tras la prueba.

### E2E-02 — crear proyecto desde cero

Dado un directorio temporal sin configuración SDD, cuando la UI solicita crear
un proyecto con nombre y ruta:

1. el backend valida que la ruta es local, real y permitida;
2. inicializa Git solo si el usuario lo confirmó;
3. crea el registro y su SQLite local;
4. muestra el proyecto sin requisito, cambio ni run;
5. un reinicio conserva la lista del proyecto;
6. repetir la misma operación idempotente no duplica el proyecto.

### E2E-03 — añadir, validar y arrancar flujo SDD

Dado el proyecto creado en E2E-02, cuando el usuario añade un flujo con:

- una petición completa;
- un criterio funcional verificable;
- un criterio de validación;
- agente `mock`;
- un check local permitido;

entonces:

1. la UI conserva la petición completa;
2. el nodo `spec_parser` produce `spec.md`;
3. `validate_requirement` y el nodo de validación local devuelven un
   contrato tipado;
4. un plan secuencial se genera y queda visible;
5. el flujo no arranca antes de superar la validación;
6. al pulsar **Arrancar**, el grafo LangGraph.js crea el worktree, ejecuta el
   mock, corre el check, emite eventos SSE y llega a `human_approval`;
7. el estado queda congelado en SQLite;
8. aprobar o rechazar modifica únicamente el run activo y registra la decisión;
9. tras aprobar, el commit se realiza solo en el worktree/rama SDD;
10. el reinicio reanuda desde el último checkpoint.

## Criterios de aceptación

- AC-01: Existe un monorepo TypeScript limpio y `npm run dev` arranca toda la
  aplicación local.
- AC-02: LangGraph.js dirige todas las transiciones y `SqliteSaver` permite
  reanudar.
- AC-03: Las responsabilidades locales obligatorias están conectadas como nodos
  de decisión/validación con resultados tipados.
- AC-04: Las tareas nunca editan el árbol principal; emplean worktrees.
- AC-05: Todos los procesos escuchan solo en `127.0.0.1` y no exigen nube.
- AC-06: Los tres E2E exactos `E2E-01`, `E2E-02` y `E2E-03` son reproducibles.
- AC-07: Crear, validar y arrancar un flujo funciona con agente mock sin keys.
- AC-08: La UI muestra estados, diffs, logs, tests, gráfico e HITL en tiempo
  real mediante SSE.
- AC-09: No se persisten secretos ni payloads sensibles en SQLite, checkpoints,
  logs o artefactos.
- AC-10: No se ejecutan comandos, rutas ni recursos elegidos por el agente
  fuera de allowlists del host.
- AC-11: No hay mutaciones destructivas ni commit sin aprobación humana.

## Fuera de alcance

- servidor remoto, hosting, cloud o multiusuario;
- autenticación, RBAC y tenancy;
- despliegue productivo o CI/CD remoto;
- uso del runtime de VS Code (la aplicación sí usa MCP-SDD como backend canónico);
- afirmar equivalencia live con versiones externas sin evidencia;
- copiar VSIX, `dist`, `node_modules`, tarballs, reportes o artefactos generados;
- registrar aprobaciones o IDs canónicos mientras el gate MCP falle.

## Fuentes obligatorias inspeccionadas

- Código local de bootstrap, validación, scope, broker, Canvas/renderer,
  scripts y runners.
- Arquitectura, registry/runtime y E2E propios de SDD v4.

Esos materiales aportan decisiones y contratos; no son dependencias generadas
del producto V4.
