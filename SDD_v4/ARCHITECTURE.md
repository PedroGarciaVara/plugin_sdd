# Arquitectura canónica · SDD v4

Este documento reemplaza como fuente de ownership a los mapas físicos históricos.
Los archivos de auditoría, planes y especificaciones anteriores se conservan como
evidencia histórica hasta confirmar su valor residual.

## Dominios

```text
factory_software
├── UI local
├── backend/composition root
├── orquestación de alto nivel
└── configuration
    ├── credenciales
    ├── SDK, modelo y runtime
    ├── credenciales de agente
    └── aplicación y entorno

flow_sdd
├── ciclo y estado SDD
├── gates y aprobaciones
├── trazabilidad
└── validación/cierre

skill-registry
├── catálogo
├── selección
├── documentos
└── outcomes

agents
├── definitions
├── profiles
├── sessions and traces
├── runtimes
└── adapters
```

## Reglas

1. `factory_software` compone y coordina; no duplica reglas internas.
2. `flow_sdd` depende de puertos, no de `AgentRuntime` ni de Copilot.
3. `agents` recibe configuración y skills resueltos.
4. `skill-registry` expone DTOs acotados y no conoce checkpoints SDD.
5. Configuración y secretos se interpretan bajo
   `factory_software/configuration` y se entregan como objetos tipados.
6. Los motores SQLite/Python/Git son adaptadores, no dominios de negocio.
7. El código productivo no vive en `tests/` ni en `.data/`.
8. SPEC y task plan se aprueban de forma independiente; un rechazo con feedback
   vuelve al agente productor y la nueva revisión incrementa la versión
   canónica. Ningún rechazo se convierte implícitamente en aprobación.
9. La UI de administración se organiza por feature bajo
   `packages/frontend/src/features`; `main.tsx` es el composition root.
10. Los agentes reales se ejecutan con sandbox bubblewrap: filesystem host en
    solo lectura, worktree activo escribible, sesión aislada, timeout y límite de
    salida. La red permanece deliberadamente habilitada para el modelo.
11. La salud de calidad se consulta por `/api/quality/health`; distingue
    checks obligatorios y capacidades opcionales, sin ocultar prerrequisitos.
12. Las rutas HTTP se agrupan por responsabilidad; `server.ts` es composition
    root y no posee reglas de dominio.
13. Los consumidores internos atraviesan las fronteras públicas de `agents`,
    `flow_sdd`, `skill-registry` y `factory_software`.

## Ownership técnico vigente

- `factory_software`: configuración, composition root, sandbox y matriz
  quality/health.
- `flow_sdd`: estados, historial de decisiones de artefacto, rutas de aprobación
  y rechazo y puertos de trazabilidad.
- `agents`: catálogo de perfiles, sesiones, runtime y adaptadores aislados.
- `skill-registry`: catálogo, selección y DTOs; las fixtures operativas tienen versión de
  schema explícita.

## Sesiones agenticas

Las sesiones SDD de producción usan Copilot SDK. Antes de cada executor se
ejecuta el subgrafo LangGraph `agent_session_preparation` con los nodos
`context_agent` → `discover_skill_candidates` → `skill_agent`. El primer nodo es
una sesión SDK independiente que recibe el mapa superficial del worktree, consulta
`codebase-memory-mcp` y devuelve un resumen. El último recibe ese resumen y metadatos acotados
del catálogo y selecciona hasta tres skills versionadas. El executor recibe una
única composición acotada de tarea, resumen y skills seleccionadas; su política
SDK habilita solo sus herramientas y servidores MCP. El modo `observe` conserva
la decisión sin modificar el prompt; `active` entrega el contexto al executor.
El grafo especialista se ejecuta como un grafo LangGraph independiente dentro
de la preparación de sesión; no se presenta como un subgrafo anidado del flujo
SDD. Cada ejecución lleva un `runId`, conserva su `parentSessionId` y persiste
la traza ordenada de nodos y duraciones en `AgentSession.skillDecision`. La
vista de sesiones permite inspeccionar esa relación. El inspector de topología
marca explícitamente este límite de ejecución.
Solo el nodo de contexto conecta el MCP, con herramientas de consulta permitidas.
El worktree se monta de solo lectura y el agente de skills no recibe ese servidor.
SDD registra las herramientas MCP usadas en `skillDecision.contextToolsUsed`.

El refinamiento Python mantiene su flujo LangGraph y sesiones SDK como un
adaptador opcional detrás de `RefinementRuntimePort`. `flow_sdd` no mezcla esta
capacidad con el contrato MCP de trazabilidad. El composition root la inyecta
solo en el runtime productivo; Studio y los flujos locales pueden omitirla. La
CLI de Copilot es el runtime subyacente que el SDK inicia; SDD no mantiene una
segunda ruta directa de sesión.

## Límites del sandbox

El sandbox operativo limita escritura accidental, acceso de proceso y catálogo
temporal. No es una frontera de red: Copilot conserva conectividad externa. Los
repositorios ejecutados deben seguir considerándose confiables. El canal de
decisiones host y las credenciales de bases permanecen fuera del entorno del
agente.

## Índice documental

- Baseline de producto: `REQ-001-aplicacion independente.md`.
- Backlog de migración vigente: `TODO_migracion_arquitectura.md`.
- Contrato vigente de Skill Registry: `PLAN-skill_registry.md`.
- Auditorías `AUDIT-*` y `AUDITORIA-*`: evidencia histórica indexada, no fuente
  canónica de arquitectura.
- `spec.md` y `task_plan.md`: planes históricos, conservados sin borrado.
- `evidencia/*`: evidencia histórica.
- Fixture versionada actual de registry:
  `tests/skill-registry/fixtures/skill-harness-v1.json`.

## Dependencias físicas actuales

Las fachadas raíz de agentes se retiraron tras migrar consumidores. Los
directorios de dominio exponen contratos públicos y el composition root
inyecta adaptadores concretos:

```text
flow_sdd/
├── ports/                  contratos de agente y trazabilidad
├── application/            estado, políticas, registro y ciclo de artefactos
├── adapters/               adaptadores locales y lease de reanudación
└── http/                   requisitos, incrementos, revisión y eventos

mcp_sdd/
├── ports/                  contrato de trazabilidad y ciclo gobernado
├── application/            política de versiones y decisiones de artefactos
└── adapters/               fachada, repositorios PostgreSQL y puente de decisiones host

python/mcp_sdd/              modelos, reglas host y persistencia Python interna
python/alembic/              historial de migraciones PostgreSQL del dominio

factory_software/
├── configuration/          configuración y entornos de procesos
├── orchestration/          topología LangGraph + fábricas por fase
└── http/                    proyectos, catálogo, observabilidad, locks y lifecycle

agents/
├── definitions/            perfiles e instrucciones
├── runtimes/               ciclo de sesión, preparación, fixture, artefactos y SDK
└── sessions-traces/        persistencia, sesiones, uso y trazas
```

El dominio TypeScript persiste proyectos, requisitos, SPEC, planes/tareas,
catálogo versionado de tests, fases e informes de verificación directamente en
PostgreSQL. El runtime Python host se importa desde `packages/backend/python`;
el proceso local `v4-host-decision.py` ejecuta únicamente comprobaciones,
ejecución y aceptación confiables. No se inicia `mcp_sdd.server`, no hay cliente
MCP stdio y la producción no depende de un checkout hermano. Las migraciones
mantienen el mismo historial y esquema PostgreSQL. `TODO_migracion_arquitectura.md`
registra la validación pendiente de instalaciones existentes, rollback y cierre.

`server.ts` es únicamente el composition root: crea dependencias, registra
plugins y entrega el servidor al lifecycle. Las rutas de requisitos y eventos
workflow, los locks HTTP y el apagado viven en módulos propietarios.
`mcp_sdd` es el nuevo propietario de los contratos y casos de uso de
trazabilidad consumidos por SDD v4. `server.ts` compone la fachada desde ese
dominio y `flow_sdd` conserva sus puertos de aplicación sin importar sus
adaptadores. El ciclo de artefactos, proyección de canvas,
materialización/verificación, proyecto y transporte están separados por
responsabilidad. El registro de proyecto, cambios/requisitos, SPEC, task plans,
tareas, catálogo de pruebas, informes, fases y lecturas de contexto/canvas usan
repositorios PostgreSQL internos. Aprobación de requisitos y archivo usan el
rol host PostgreSQL dedicado. Un puente Python interno conserva la ejecución y
el cierre confiables, sin publicar herramientas MCP ni acceder a código Python
desde el proceso de agentes.

`workflow-graph.ts` conserva el estado y la composición LangGraph. Cada nodo
ejecutable tiene un módulo propio en `orchestration/nodes`; las políticas,
checkpoints y puertos comunes permanecen en módulos compartidos. Implementación
y pruebas avanzan por tarea para guardar un checkpoint entre sesiones.

Frontend no importa internals backend. `main.tsx` conserva navegación, estado
global y bootstrapping; `features/flow/FlowView.tsx` implementa el flujo SDD.
La feature de incrementos separa servicio HTTP, reducer, hooks de caso de uso y
componentes de formulario, revisión, historial y acciones. `IncrementPanel.tsx`
conserva la API pública y compone esa feature.

## Evidencia de esta revisión

- Escaneo runtime productivo: cero rutas a `test`, `tests`, `__tests__`,
  `fixtures`, `examples`, `.data` o `.playwright`.
- Typecheck y build de todos los workspaces: PASS. Backend 89/89 y domain
  11/11: PASS.
- Wrappers raíz de runtime/usage/context/trace retirados.
- AM-21: los cuatro remanentes quedan bajo 500 líneas (`server.ts` 132,
  fachada MCP 183, composición workflow 95 e `IncrementPanel.tsx` 83). Un
  test arquitectónico impide regresar por encima del límite.
- `scripts/test-project-mcp.sh` pasó con PostgreSQL efímero, migraciones
  internas, rol host dedicado y verificación Python del digest y cobertura del
  catálogo creado por TypeScript.
- `npm run test:closure` aún está pendiente: el fixture local alcanza la
  ejecución pero no genera el producto requerido por su caso de formularios,
  por lo que bloquea sus pruebas de tarea. No se considera evidencia de cierre.
- El aislamiento de red del sandbox continúa abierto como límite explícito.

## Matriz de calidad

La matriz canónica expone y verifica disponibilidad, pero no sustituye la
ejecución real:

| Capacidad | Evidencia |
|---|---|
| Runtime | `npm run preflight` |
| Tipos | `npm run typecheck` |
| Unit/integración local | `npm test` |
| Build | `npm run build` |
| E2E UI/API | `npm run test:e2e` |
| Registry/PostgreSQL | `npm run test:registry` |
| Operación MCP | `GET /api/mcp/health` |
| Sandbox y estado agregado | `GET /api/quality/health` |
