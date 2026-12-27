# Especificación de implementación — Aplicación SDD local V4

## 1. Estado del documento

Especificación local derivada de `REQ-001-aplicacion independente.md`.
No existe aprobación canónica, `.atl` ni ID de especificación MCP-SDD. El health
gate real fue bloqueado por `runtime_schema_mismatch`; esta especificación no
declara aprobación ni persistencia remota.

## 2. Resultado

Una aplicación web local `local-only`, mono-usuario, en un monorepo TypeScript,
que permita renderizar el panel, crear un proyecto desde cero y añadir, validar
y arrancar un flujo SDD. LangGraph.js será el único control plane. Los scripts
deterministas locales serán nodos reales de decisión o
validación.

## 3. Principios y decisiones fijadas

1. El backend escucha exclusivamente en `127.0.0.1`.
2. No se publica, no se despliega ni se usa infraestructura cloud.
3. LangGraph.js controla estado, transición, interrupt, reintentos y resume.
4. SQLite local persiste checkpoints y artefactos de operación.
5. El árbol principal es solo lectura para la implementación del agente.
6. Cada tarea usa un worktree independiente.
7. Los checks y decisiones se fijan en configuración/artefactos host-owned.
8. El agente no elige comandos, mounts, rutas, red o credenciales.
9. El flujo funciona con un agente mock, sin API keys.
10. Un `npm run dev` en la raíz inicia backend y frontend.
11. V4 es autónomo; no importa `dist`, VSIX, binarios, logs ni
    artefactos de release.

## 4. Monorepo

```text
package.json
package-lock.json
packages/
  domain/
    contracts/
    state/
    events/
  backend/
    api/
    graphs/
    nodes/
    adapters/
    persistence/
    security/
  frontend/
    src/
    tests/
  scripts/
    runtime-preflight.mts
    host-capabilities.mts
    validation-manifest.mts
    release-integrity.mts
tests/
  unit/
  integration/
  e2e/
```

El root expondrá, como mínimo:

```json
{
  "dev": "concurrently -k <backend:dev> <frontend:dev>",
  "build": "workspace build",
  "typecheck": "workspace typecheck",
  "test": "workspace test",
  "test:e2e": "playwright test"
}
```

La implementación concreta puede evitar `concurrently` mediante un runner
TypeScript local, pero el contrato externo permanece `npm run dev`.

## 5. Contratos del dominio

### 5.1 Project

```ts
interface Project {
  id: string;
  name: string;
  workspaceRoot: string;
  repoRoot: string | null;
  createdAt: string;
  updatedAt: string;
}
```

`id` es local, opaco e idempotente; no se presenta como ID MCP-SDD.

### 5.2 FlowRun

```ts
type FlowStage =
  | "bootstrap-project"
  | "validate-runtime"
  | "validate-host-capabilities"
  | "parse-spec"
  | "validate-requirement"
  | "setup-worktree"
  | "implement"
  | "verify-deterministic"
  | "human-approval"
  | "commit-and-finish"
  | "terminal";

interface FlowRun {
  schemaVersion: 1;
  runId: string;
  projectId: string;
  request: string;
  stage: FlowStage;
  attempt: number;
  maxRetries: number;
  worktreePath?: string;
  branch?: string;
  pendingApproval?: HumanApprovalRequest;
  terminal?: { status: "done" | "blocked" | "failed"; reason: string };
  audit: AuditEntry[];
}
```

El estado y los checkpoints no contendrán secretos, credenciales, tokens,
payloads de prompts ni rutas externas fuera del workspace autorizado.

### 5.3 Contrato de nodo script

```ts
type NodeConclusion = "pass" | "fail" | "blocked" | "inconclusive";

interface ScriptNodeResult {
  schemaVersion: 1;
  node: string;
  conclusion: NodeConclusion;
  code: string;
  summary: string;
  inputSha256?: string;
  outputSha256?: string;
  startedAt: string;
  finishedAt: string;
}
```

`summary` y la salida visible serán acotados y sanitizados. `fail` permite retry
solo si la política del grafo lo clasifica como funcional. `blocked` o
`inconclusive` no se reinterpretan como `pass`.

## 6. LangGraph.js

### 6.1 Grafo maestro

```text
START
  -> bootstrap_project
  -> validate_runtime
  -> validate_host_capabilities
  -> spec_parser
  -> validate_requirement
  -> [válido?]
       no -> BLOCKED
       sí -> worktree_setup
                -> agent_implement
                -> verify_deterministic
                -> route_evaluation
                     |-- retry -> agent_implement
                     |-- blocked -> BLOCKED
                     `-- review -> human_approval [interrupt]
                                  |-- approve -> commit_and_finish -> END
                                  `-- reject -> agent_implement
```

Cada transición se persiste antes de ejecutar el siguiente nodo. `advance` no
cruza más de un gate humano por llamada.

### 6.2 Registro de nodos de validación

| Nodo LangGraph | Implementación V4 | Condición de paso |
|---|---|---|
| `validate_runtime` | wrapper tipado de `check-node-version.mjs` | Node/npm compatibles |
| `validate_host_capabilities` | wrapper tipado de `check-test-environment.mjs` | capacidades exactas o bloqueo declarado |
| `verify_deterministic` | adapters derivados de `sdd_host.py` y `typescript-calls.cjs` | recibo `pass` con huellas coincidentes |
| `prepare_validation_manifest` | lógica derivada de release-assets/build-manifest | entradas regulares, IDs y hashes válidos |
| `validate_release_integrity` | lógica derivada de verify-packaged-vsix | artefacto V4 presente, seguro y coherente |

Los wrappers tendrán:

- argumentos fijos;
- timeout finito;
- entorno sanitizado;
- directorio de trabajo explícito;
- salida JSON estricta;
- stderr acotado;
- clasificación de transporte, dominio e infraestructura.

## 7. Persistencia local

- Checkpoints LangGraph y runs en SQLite dentro del directorio de datos de V4.
- Un run por proyecto activo, salvo confirmación explícita de reemplazo/cierre.
- Las claves de operación son idempotentes y estables durante resume.
- Resume carga el último checkpoint y no repite un commit confirmado.
- Cada proyecto tiene su propia partición lógica.
- Un cambio posterior no reescribe un checkpoint anterior.
- Ninguna tabla almacena API keys o valores secretos.

## 8. Worktrees, agentes y seguridad

`worktree_setup`:

1. verifica que el repositorio es local y Git es válido;
2. rechaza paths fuera de la raíz autorizada;
3. crea un worktree dedicado con rama local;
4. captura manifest/digest antes del agente;
5. entrega al agente solo esa ruta y las herramientas allowlisted.

Permisos:

- lectura/escritura permitida dentro del worktree;
- checks fijados por el host;
- prohibidos por defecto `rm -rf`, `git push --force`, borrados, publicación,
  despliegue y acceso exterior;
- escalado a human gate para cualquier operación no allowlisted;
- cancelación y timeout propagados;
- un agente bloqueado o fallido no modifica el árbol principal.

## 9. API HTTP

### Health

`GET /api/health` devuelve versión de schema, estado local, SQLite y SSE,
sin secretos.

### Proyectos

- `POST /api/projects`
  - entrada: `{ name, workspaceRoot, initializeGit? }`;
  - validación: directorio real local, nombre no vacío, sin traversal;
  - salida: proyecto local o conflicto idempotente.
- `GET /api/projects`
  - lista únicamente proyectos registrados localmente.

### Flujos

- `POST /api/flows`
  - guarda un flujo en estado `draft`, ejecuta parser/validación y devuelve
    `validation`;
  - no arranca ejecución.
- `POST /api/flows/:id/start`
  - falla con `FLOW_NOT_VALIDATED` si no pasó las validaciones;
  - crea/inicia un run LangGraph en estado `bootstrap-project`.

### Tareas y revisión

`GET /api/tasks`, `POST /api/tasks`, `GET /api/tasks/:id`,
`POST /api/tasks/:id/approve`, `POST /api/tasks/:id/reject` y
`POST /api/tasks/:id/open-vscode` operarán sobre el ID local del run/tarea.

Aprobar:

- debe coincidir run, request, versión y digest del interrupt;
- se vincula al actor local de la sesión del proceso, sin introducir
  autenticación remota, RBAC ni tenancy;
- una operación repetida devuelve el resultado persistido.

Rechazar:

- exige feedback no vacío;
- revierte al nodo de implementación, sin commit.

### SSE

`GET /api/events` publica eventos tipados `project`, `graph`, `node`, `test`,
`approval`, `audit` y `terminal`. No incluye prompts, secretos ni contenido
fuente completo.

## 10. UI

Pantallas:

1. **Proyecto vacío / onboarding**
2. **Pilotaje de flujos y tareas**
3. **Detalle de ejecución**
4. **Revisión humana**

Controles exactos:

- `Crear proyecto`;
- `Añadir flujo`;
- `Validar flujo`;
- `Arrancar flujo`;
- `Approve & Commit`;
- `Reject & Re-run Agent`;
- `Open in VS Code`;
- indicadores de SSE, SQLite y runtime.

Markdown y Mermaid, si se soportan, se renderizan mediante un subconjunto
allowlisted y escapado. Enlaces solo `http(s)` autorizados, sin ejecución de
scripts. Recursos externos de la página estarán desactivados por CSP.

## 11. Escenarios E2E verificables

### E2E-01 — render

Precondición: raíz temporal de datos, puerto libre y agente mock.

Pasos verificables:

1. ejecutar exactamente `npm run dev`;
2. esperar `GET /api/health`;
3. abrir la URL raíz con Playwright;
4. observar `SDD Local`, `Crear proyecto`, estado `Sin proyectos` y conexión SSE;
5. insertar contenido de prueba `<img src=x onerror=...>` en un campo de texto
   y comprobar que no se creó ni ejecutó el elemento;
6. cerrar procesos.

Resultado: panel renderizado, sin listener externo y sin errores de consola.

### E2E-02 — crear proyecto desde cero

1. crear una carpeta temporal vacía;
2. pulsar `Crear proyecto`;
3. introducir nombre, ruta y `initializeGit=true`;
4. verificar `POST /api/projects` y proyecto visible;
5. verificar directorio `.git`, registro SQLite único y vista vacía;
6. reiniciar;
7. repetir el alta con los mismos datos y observar la misma identidad.

Resultado: un proyecto persistido, no duplicado.

### E2E-03 — añadir, validar y arrancar flujo

1. usar el proyecto E2E-02;
2. añadir una petición completa y un check local del host;
3. pulsar `Validar flujo`;
4. observar spec, plan y nodos script `pass`;
5. confirmar que todavía no existe worktree ni run iniciado;
6. pulsar `Arrancar flujo`;
7. observar worktree aislado, mock, check, retry/success según fixture;
8. comprobar interrupt en `human_approval`;
9. recargar/reanudar y comprobar el mismo checkpoint;
10. aprobar y verificar commit limitado al worktree/rama;
11. repetir con rechazo/feedback y verificar retorno a `agent_implement`.

Resultado: transición completa, checkpoint recuperable y gate humano real.

## 12. Matriz de aceptación

| Ref | Verificación |
|---|---|
| AC-01 | `npm run dev` inicia todo y `GET /api/health` responde |
| AC-02 | test de checkpoint/restart usa `@langchain/langgraph` y `SqliteSaver` |
| AC-03 | tests unitarios de los cinco nodos script |
| AC-04 | el diff antes/después prueba que el árbol principal no cambia |
| AC-05 | inspección de listeners confirma solo loopback |
| AC-06 | E2E-01, E2E-02 y E2E-03 pasan con fixtures locales |
| AC-07 | el mock completa un flujo sin credenciales |
| AC-08 | test SSE + UI observa nodos/checks/aprobación |
| AC-09 | scan alto de checkpoints, SQLite y logs: cero secretos |
| AC-10 | comando/ruta no allowlisted bloquea sin ejecución |
| AC-11 | aprobación ausente/rechazada impide commit |

## 13. Decisiones locales V4

- Los checks, el aislamiento, el Canvas, la planificación y los recibos están
  implementados dentro de V4.
- LangGraph.js controla estado, nodos, checkpoints, gates y separación por
  proyecto.
- La evidencia de V4 procede exclusivamente de sus pruebas y runtime.

## 14. Bloqueos y contingencia

- `runtime_schema_mismatch`: MCP-SDD no ofrece operación gobernada fiable.
- `.atl` ausente: no hay artefactos/IDs locales canónicos recuperables.
- Por tanto no hay versiones MCP, aprobación o escritura canónica que inventar.
- Si desaparece el mismatch, se deberá reconciliar explícitamente estos archivos
  con el sistema gobernado; no se declarará equivalencia automática.
