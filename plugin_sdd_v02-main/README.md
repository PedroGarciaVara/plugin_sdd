# plugin_sdd_v02

Extensión de Visual Studio Code y Agent Plugin para sesiones SDD. `SDD: Activar harness` ejecuta un preflight de MCP-SDD y abre un runtime independiente con el [Copilot SDK](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features). Las tareas normales de `@sdd` usan ese runtime; los comandos de tres nombres son pruebas diagnósticas heredadas.

La activación requiere Node.js 20.19+ (serie 20) o 22.12+ (serie 22 o posterior) en el host de la extensión, un workspace abierto y una instalación funcional de `mcp_sdd` con PostgreSQL. El backend vive en el repositorio hermano `/home/pedro/proyectos visual studio code/mcp_sdd`; si no está instalado o falla, la activación informa un bloqueo y no crea una sesión SDD. El SDK conserva el descubrimiento de plugins y skills adicionales del usuario y del workspace; el plugin valida sus cuatro agentes, la skill `sdd-session` y el catálogo MCP obligatorio. Las sesiones SDK son independientes del Agent Host de la Agents window.

## Comandos de prueba

- `@sdd iniciar test`
- `@sdd get_all_agent_records()` (también `get_all_agent_records` o `get all agent records`) — consulta exclusivamente la tabla local `agent_log`, ordenada por `id ASC`, sin insertar registros.
- `@sdd ¿qué nombres tienes guardados?`
- `@sdd ¿cuál de los nombres guardados tiene más caracteres?`

## Estructura

- `plugin.json` — manifiesto Agent Plugins 1.0; los agentes se descubren desde `com.github.copilot/agents/`.
- `com.github.copilot/agents/agent_plugin_sdd.agent.md` — agente coordinador descubierto por el plugin.
- `com.github.copilot/agents/sdd-requirements.agent.md` — subagente de especificación de requisitos.
- `com.github.copilot/agents/sdd-task-plan.agent.md` — subagente de planificación técnica.
- `com.github.copilot/agents/execute-agent.agent.md` — subagente de ejecución técnica.

`agent_plugin_sdd` es el coordinador canónico y coordina el flujo.
`sdd-requirements`, `sdd-task-plan` y `execute-agent` son agentes ejecutables
delegables: también se incluyen en el paquete y se descubren como agentes
locales del plugin. El
paquete no depende de un registro global ni delega en `master-sdd`.
- `src/mcp/vscodeMcpProvider.ts` — publica `mcp-sdd` en VS Code si hay una instalación válida, sin exigir `.vscode/mcp.json` en el proyecto.
- `src/runtime/sddSessionController.ts` — crea y verifica sesiones SDK aisladas por conversación, y reinyecta configuración al reanudar.
- `src/runtime/permissionPolicy.ts` — limita los permisos automáticos a los roots abiertos y bloquea shell y escapes de sandbox.
- `src/ui/hostApprovals.ts` — presenta snapshots versionados y registra las dos decisiones humanas desde comandos de VS Code.
- `src/runtime/sdkInstructionCompiler.ts` — adapta los prompts de los agentes al SDK: retira instrucciones sobre tools locales exclusivas de VS Code y añade el contrato de preflight, persistencia y trazabilidad de la sesión.
- `release-manifest.json` — vincula versiones VSIX/Agent Plugin y hashes de recursos.
- La vista `Subagentes SDD` guarda las ediciones como overlays en el almacenamiento global de la extensión; no modifica el proyecto. Reactiva SDD para crear una sesión con los cambios.
- `src/extension.ts` — bootstrap de la extensión
- `src/secrets/secretManager.ts` — almacenamiento seguro de credenciales empresariales
- `src/secrets/credentialInjectionBridge.ts` — puente local, efímero y de un solo uso
- `src/chat/sddParticipant.ts` — adaptador entre Copilot Chat y el harness
- `src/harness/testHarness.ts` — control del flujo y tres iteraciones
- `src/harness/testSessionState.ts` — estado del PoC
- `src/copilot/copilotModelAdapter.ts` — acceso programático al modelo de Copilot
- `src/credentials/agentPluginCredentialContract.ts` — validación local de referencias opacas del host
- `src/tools/agentLogTools.ts` — Language Model Tools locales para escribir y leer `agent_log`
- `src/mcp/mcpSddRuntimeContract.ts` — contrato de ejecución/probe del runtime `mcp_sdd` por stdio
- `src/mcp/requirementsMcpClient.ts` — cliente de solo lectura para proyectos,
  cambios, requerimientos, especificaciones, planes y tareas
- `src/ui/requirementsLauncherView.ts` — wrapper Activity Bar `Flujo SDD`,
  selector de proyecto y cambio SDD antes de abrir la navegación
- `src/ui/sddRequirementsView.ts` — WebView de Flujo SDD con requerimientos,
  spec y task_plan en cascada, y detalle del elemento seleccionado
- `src/tools/mcpRuntimeHealthTool.ts` — health gate estricto previo a operaciones gobernadas

## Herramientas de agentes y MCP-SDD

El Agent Plugin aporta agentes, pero no instala el servidor MCP. Configura
`pluginSddV02.mcpSdd.repoPath` con la ruta absoluta al backend `mcp_sdd` o abre
su carpeta como parte del workspace. La extensión publica `mcp-sdd` por stdio
en VS Code y lo declara por separado en cada sesión SDK, con `cwd` y
`PYTHONPATH` derivados del backend. Se requiere Python 3.11
o posterior y las dependencias de `pyproject.toml` disponibles para el comando
`python`. Desde ese root se cargan `.env`/`.env.local` con la configuración
local del runtime; el plugin no copia ni incluye esos secretos. El health gate
local también detecta el sibling `../mcp_sdd` si no se configuró un `cwd`
explícito.

En este host Linux, el backend está en
`/home/pedro/proyectos visual studio code/mcp_sdd`. Se instala en su propio
`.venv` con `python3 -m venv .venv` y `.venv/bin/python -m pip install -e .`.
El paquete Python fija `mcp<2` porque su servidor utiliza `FastMCP` de la
serie 1.x. La base local `mcp_sdd` usa autenticación PostgreSQL por socket;
su `.env.local` contiene `DATABASE_URL=postgresql+psycopg:///mcp_sdd` y
`EMBEDDING_PROVIDER=none`, sin contraseña. Ejecuta `.venv/bin/alembic upgrade
head` en la raíz del backend después de instalarlo. En los ajustes de usuario
de VS Code configura:

```json
{
  "pluginSddV02.mcpSdd.repoPath": "/home/pedro/proyectos visual studio code/mcp_sdd",
  "pluginSddV02.mcpSdd.pythonCommand": "/home/pedro/proyectos visual studio code/mcp_sdd/.venv/bin/python"
}
```

El proveedor MCP de la extensión y el harness SDK utilizan esa misma
instalación. Tras recargar la ventana, consulta `MCP: List Servers`, ejecuta
**SDD: Ejecutar preflight MCP-SDD** y revisa el estado antes de escribir.

Para registrar las dos decisiones humanas, aprovisiona en PostgreSQL roles
distintos para el servidor MCP y el host del editor. Ejecuta las migraciones
con un tercer rol propietario y, desde ese rol, ejecuta
`.venv/bin/python -m mcp_sdd.db.privileges` (consulta el procedimiento y los
permisos necesarios en el README de `mcp_sdd`). Configura `DATABASE_URL` del
servidor con el rol MCP. Después ejecuta **SDD: Configurar conexión BD del
host** e introduce la URL `postgresql+psycopg://` del rol host; VS Code la
guarda en `SecretStorage`, fuera de `settings.json`. **SDD: Borrar conexión BD
del host** elimina esa credencial. El puente `host_cli` exige
`MCP_SDD_HOST_DATABASE_URL` y no reutiliza `DATABASE_URL`. Si falta la URL
host, los comandos de aprobación se bloquean. Vuelve a ejecutar el
aprovisionador tras cada migración para cubrir los objetos nuevos.

Los frontmatter del Agent Plugin describen herramientas por responsabilidad:

- `agent_plugin_sdd`: delegación, lectura/búsqueda, trazabilidad,
  health gate y consultas MCP de verificación.
- `sdd-requirements`: lectura/búsqueda y operaciones MCP de proyecto,
  requerimiento y especificación.
- `sdd-task-plan`: lectura/búsqueda y operaciones MCP de consulta/creación de
  planes y tareas.

El SDK recibe un catálogo explícito de herramientas por subagente. La política
global de la sesión contiene la unión de las tools asignadas a los cuatro
agentes, y MCP-SDD declara una lista explícita, sin comodín. Descubrir un
plugin o skill adicional no concede sus herramientas: para permitir una tool
externa configura su nombre exacto en
`pluginSddV02.harness.allowedExternalTools`. La sesión se verifica al crear y
al reanudar; una skill SDD sombreada, un plugin/version alterado o una lista de
tools distinta bloquea la conversación.

La política
de producto fija dos aprobaciones humanas de contenido: el conjunto completo
de requerimientos antes de crear la spec y la validación final de un informe
superado. **SDD: Aprobar requisitos del cambio** y **SDD: Aceptar validación
final del cambio** muestran un snapshot versionado y registran la decisión
con la identidad GitHub autenticada en VS Code. Si alguna versión cambia
durante la revisión, el backend rechaza la decisión. Spec y plan se promueven
por comprobaciones automáticas. Las decisiones humanas no son tools MCP.

Lecturas, ediciones de archivos dentro del workspace y tools MCP-SDD
autorizadas no abren diálogos adicionales. Shell queda bloqueado: una prueba
del SDK en este entorno mostró que su configuración de sandbox permitía una
escritura fuera del workspace. El ejecutor puede editar y consultar evidencia,
pero no afirmar que ejecutó pruebas en su sesión. Las herramientas MCP de
lectura de otros plugins son elegibles; sus escrituras se rechazan.

El puente de decisión exige credenciales PostgreSQL del rol host, separadas
de las del servidor MCP. La instalación local anterior, basada en el único rol
Unix `pedro`, aún no tiene esos roles aprovisionados: el usuario de la base no
dispone de `CREATEROLE`. La separación de roles se comprobó en una base
PostgreSQL descartable, pero en esta instalación deben aprovisionarla un
administrador y un propietario de migraciones antes de usar las aprobaciones.
La cuenta Unix del host y el proceso MCP siguen compartidas; la resistencia
frente a un agente con shell o acceso al secreto del host requiere aislamiento
de procesos adicional. Por ese motivo el shell de los agentes SDD continúa
bloqueado. La aceptación final compara versiones de
informe y cambio y una huella del contenido mostrado de informe, hallazgos y
evidencias. Los artefactos vinculados fuera de ese snapshot requieren una
ampliación posterior del contrato.

Después de abrir o recargar el workspace, ejecuta `MCP: List Servers` y
selecciona `mcp-sdd`: debe estar iniciado y mostrar sus herramientas. Si el selector estaba abierto antes del registro, ciérralo y
vuelve a ejecutar el comando. Comprueba también una consulta de solo lectura,
por ejemplo `list_requirements`, desde el chat antes de un flujo de escritura.
En el chat nativo de VS Code, la primera llamada MCP puede solicitar aprobación
de herramienta aunque el harness SDK ya aplique su propia política. Para evitar
diálogos técnicos en cada sesión, abre **Chat: Manage Tool Approval**, localiza
`mcp-sdd` y autoriza previamente solo las herramientas SDD necesarias tras
revisar sus parámetros y resultados. VS Code gestiona por separado la aprobación
de la llamada y la revisión del resultado; ambas son distintas de las dos
decisiones humanas de contenido del flujo SDD. No actives la aprobación global
de todas las herramientas. Consulta la [documentación de aprobaciones de VS Code](https://code.visualstudio.com/docs/agents/run/approvals).
Si una tool requerida falta, el agente muestra `Error loading tools` o el
health gate no devuelve `ok=true`, detén el flujo antes de persistir y reporta
el bloqueo. La verificación no aprueba el requerimiento ni acepta la validación
final.

## Consulta Flujo SDD

En `Flujo SDD`, selecciona un proyecto del workspace y un cambio registrado
en MCP-SDD. Si solo existe un cambio, se selecciona directamente; con varios,
aparece un selector. Sin cambio, la vista no abre una consulta de artefactos.
Tras seleccionar un requerimiento se cargan sus specs; tras seleccionar un
spec se cargan sus planes y tareas. El Canvas SDD conserva la selección al actualizar y muestra la ruta requisito →
spec → plan → tarea, indicadores del alcance consultado, filtros y un tablero
opcional de tareas. Los detalles y la trazabilidad se consultan sin modificar
artefactos. **Revisión humana…** abre el flujo de aprobación del host con selección
explícita de proyecto y cambio. Véase `docs/CANVAS_SDD.md`.

Validación focalizada:

```text
npm run compile
npm exec --yes --package=node@22 -- node --test tests/requirementsMcpClient.test.js tests/sddRequirementsView.test.js tests/requirementsLauncher.test.js tests/sddCanvasHost.test.js tests/sddCanvasUi.test.js
npm run test:activitybar-manifest
```

Prueba viva opt-in de delegación SDK (requiere Copilot autenticado, Node 22,
`mcp_sdd` hermano y su `.venv`; solo permite lectura y `resolve_project`):

```text
npm exec --yes --package=node@22 -- node tests/realDelegationSmoke.cjs
npm exec --yes --package=node@22 -- node tests/realAllRolesSmoke.cjs
npm exec --yes --package=node@22 -- node tests/realExternalDiscoverySmoke.cjs
npm exec --yes --package=node@22 -- node tests/realToolBoundarySmoke.cjs
npm exec --yes --package=node@22 -- node tests/realIsolatedCheckSmoke.cjs
```

Comprueba tool calls del subagente y del padre después de `resumeSession`,
incluidos workspace, MCP y skill. La consulta usa un proyecto inexistente y
espera `PROJECT_NOT_FOUND`; elimina la sesión SDK de prueba al terminar.
La segunda prueba crea otra sesión independiente y exige llamadas de lectura y
MCP correlacionadas por `agentId` para `sdd-task-plan` y `execute-agent`.
La tercera materializa un plugin y una skill temporales, comprueba que se
descubren junto a SDD y que persisten tras `resumeSession`; los elimina al
terminar.
La cuarta intenta invocar una tool ajena y `bash` antes y después de reanudar;
ambas deben ser denegadas en la frontera real del SDK. La quinta comprueba un
check Bubblewrap en un subagente diagnóstico delegado, con recibo antes y
después de reanudar, y rechaza la misma llamada directa del coordinador. El
subagente diagnóstico se crea solo dentro del test; no acredita una tarea SDD
aprobada.

## Registro real de ejecuciones de agentes

La extensión expone dos Language Model Tools locales, sin MCP ni conexiones
SQLite externas:

- `#writeAgentRecord` (`sdd_write_agent_record`) recibe estrictamente
  `agent_name`, `title` y `status`. `status` solo admite `STARTED`, `OK` o
  `ERROR`; `created_at` y cualquier campo adicional están prohibidos. La fecha
  la genera internamente `AgentLogStore` y la respuesta solo contiene
  `id`, `agent_name`, `title`, `status` y `created_at` sanitizados.
- `#getAllAgentRecords` (`sdd_get_all_agent_records`) es de solo lectura y
  devuelve todos los registros ordenados por `id ASC`.
- `#mcpRuntimeHealthGate` (`sdd_mcp_runtime_health_gate`) invoca
  `python -m mcp_sdd.server --list-tools` por stdio para verificar catálogo
  mínimo de persistencia canónica (`project:resolve_project`,
  `project:register_project`, `spec:create_requirement`,
  `spec:update_requirement`, `spec:get_requirement`, `spec:list_requirements`,
  `spec:create_specification`, `spec:update_specification`,
  `spec:get_specification`, `design_task:create_task_plan`,
  `design_task:get_task_plan`, `design_task:create_task`,
  `governance:approve_specification`,
  `governance:approve_task_plan`) y
  ejecuta además `mcp_sdd.db.health.check_database_connection` para verificar
  PostgreSQL. Distingue `verified_healthy`, `verified_unhealthy` y
  `unverified`; catálogo disponible no equivale a DB saludable. Devuelve un
  envelope con metadata runtime trazable. Con `strictHealthGate=true`, si
  `ok=false` bloquea operaciones gobernadas sin escrituras parciales.

El backend instalado ya publica `list_changes`, `list_specifications`,
`list_task_plans`, `list_tasks` y `get_task`. La prueba de integración crea un
flujo temporal en PostgreSQL, lee sus artefactos y revierte la transacción.
`supersede_specification` y `reject_specification` siguen ausentes; el health
gate confirma el mínimo ejecutable, no esas operaciones pendientes.

Prompt de prueba para una ejecución real:

```text
Usa #writeAgentRecord para registrar STARTED y OK con agent_name "orchestrator",
title breve y sin enviar created_at. Después usa #getAllAgentRecords y muestra
los registros ordenados por id ASC.
```

Para comprobar el gate en modo de solo lectura, usa `#mcpRuntimeHealthGate` con
`operation="read"`, `project_name`, `phase="preflight"` y `agent`. Añade
la raíz del backend en `pluginSddV02.mcpSdd.repoPath` si necesitas cambiarla;
el agente no envía `local_path`, y el panel usa la configuración validada. Solo
`execution_status="completed"` confirma que terminó el probe. Una respuesta
confirmada incluye `correlation_id` y `checked_at`; informa `ok`, estado de
PostgreSQL y `blockers` desde esa respuesta, sin sustituirla por un chequeo
manual. `not_started` y `unconfirmed` no son ejecuciones confirmadas.

También puedes relanzarlo desde **Plugin SDD v02 → Runtime MCP-SDD → Ejecutar
preflight MCP-SDD**. El panel muestra el estado en curso y conserva la
correlación y hora del último intento en su detalle y en Output: `plugin_sdd_v02`.

Prompt de health gate MCP-SDD desde un agente:

```text
Usa #mcpRuntimeHealthGate con operation="read", project_name="plugin_sdd_v02",
phase="preflight" y agent="agent_plugin_sdd".
Informa si la ejecución está confirmada, ok, el estado de PostgreSQL y blockers.
```

Si una tool no está disponible, el agente debe declarar el bloqueo y no afirmar
que se registró la ejecución. La antigua rama `@sdd test de agentes`, que
insertaba registros simulados, se eliminó; `agent_log` no debe usarse como
prueba de delegación sin eventos reales del SDK.

## Auditoría de acceso del host (REQ-06)

La capacidad declarada no equivale a capacidad efectiva. Las capacidades
declaradas proceden del frontmatter del agente, la configuración o el manifest;
solo se consideran `effective` cuando existe evidencia de runtime con resultado
`pass`. Una capacidad sin evidencia queda `declared`, una no declarada queda
`absent` y una capacidad crítica con evidencia fallida queda `blocked`.

Los roots autorizados se derivan exclusivamente de los directorios abiertos en
`vscode.workspace.workspaceFolders`. Una ruta configurada o candidata fuera de
esos roots queda `root_not_opened`; no se amplía el perímetro por settings ni
por rutas adyacentes. Después de abrir otro directorio o corregir la
configuración, usa **Developer: Reload Window** (o **Recargar ventana**) para
reevaluar roots y capacidades antes de iniciar una nueva sesión.

Las superficies se auditan por separado:

- `filesystem`: lectura controlada y escritura temporal con rollback dentro de
  un root autorizado.
- `terminal`: probes limitados para compile o listado de tools, con exit code,
  duración y diagnóstico sanitizado.
- `mcp`: disponibilidad del catálogo y sus tools declaradas.
- `postgresql`: health real de la base de datos; catálogo MCP disponible no
  equivale a PostgreSQL saludable.

`#hostAccessAudit` (`sdd_host_access_audit`) es una consulta local de solo
lectura sobre una matriz ya recopilada. Valida la matriz, mantiene separadas
las cuatro superficies y no concede permisos, ejecuta probes, accede al
filesystem, consulta MCP/PostgreSQL ni escribe datos. Si una capacidad crítica
no es efectiva, la decisión es fail-closed y la fase dependiente se bloquea
con una causa accionable (`root`, `permission`, `tool`, `terminal`, `session`,
`process`, `catalog` o `db`).

La evidencia debe conservar únicamente resultado, contexto mínimo y ubicación
sanitizada. No se registran secretos, tokens, contraseñas, cookies, DSN,
settings completos ni payloads sensibles. Un diagnóstico no sensible no prueba
que una operación se haya ejecutado: si falta una tool o una evidencia, el
agente debe declarar el bloqueo.

### Procedimiento para una nueva sesión

1. Abre solo los directorios necesarios del workspace y confirma que los roots
  esperados están abiertos.
2. Recarga la ventana para recalcular roots y capacidades.
3. Repite los probes que correspondan a filesystem y terminal dentro de un
  root autorizado.
4. Verifica por separado el catálogo MCP y el health de PostgreSQL; mantén
  activo el health gate estricto para operaciones gobernadas.
5. Consulta la matriz read-only y continúa solo con capacidades críticas
  efectivas. Si una corrección cambia la configuración, inicia una sesión
  nueva y repite el procedimiento.

El modo `degraded` es una contingencia trazable, no un bypass: exige una razón,
usa la atribución `degraded-contingency` y no falsea la identidad del agente
obligatorio. Esta actualización de T06-10 se ejecuta en modo degradado
autorizado; no se atribuye trabajo a `requirements-agent` ni a otro agente que
no haya ejecutado esta tarea.

Las decisiones Q-06 están resueltas y quedan registradas en SPEC-06 y su task plan:

- **Q-06-01:** sesión opaca sanitizada, sin saltos de línea, máximo 512 caracteres y sin secretos.
- **Q-06-02:** temporal `.sdd-host-access-probe-<UUID>.tmp` bajo el root autorizado.
- **Q-06-03:** modo degradado autorizado por el programador humano para este ciclo.
- **Q-06-04:** evidencia mínima sanitizada; terminal añade exit code y duración.

## Credenciales empresariales

La extensión guarda `usuario_empresarial` y `contraseña_empresarial` en el
`SecretStorage` cifrado de VS Code. Para gestionarlas, abre la Command Palette
y ejecuta:

- `SDD: Configurar credenciales empresariales`
- `SDD: Ver estado de credenciales empresariales`
- `SDD: Eliminar credenciales empresariales`
- `SDD: Preparar inyección de credenciales empresariales`

Las credenciales no se guardan en `settings.json`, no se muestran en mensajes y
no se envían automáticamente al agente. El gestor expone el acceso únicamente
para que una futura integración controlada pueda inyectarlas en un script sin
incluirlas en el contexto del agente.

### Inyección controlada en Playwright

Con las credenciales ya configuradas, Copilot Agent puede referenciar la tool
nativa en el prompt:

```text
#prepareCredentialInjection pageId=shared-page-123 rellena Username y Password en la página abierta
```

La tool `sdd_prepare_credential_injection` exige el `pageId` explícito de la
página Playwright compartida. La extensión usa ese mismo `pageId` para invocar
`read_page`, `type_in_page` y `screenshot_page`; no selecciona otra pestaña ni
crea otra sesión. Antes de preparar el puente, VS Code muestra una confirmación
obligatoria.

Como alternativa manual, el Chat Participant mantiene este comando:

```text
@sdd preparar inyección de credenciales empresariales
```

`#prepareCredentialInjection` consume el bridge dentro de la extensión, obtiene
las referencias de textbox del snapshot actual y escribe mediante
`type_in_page`, siempre con `submit:false`. Después obtiene un snapshot nuevo y
una captura visual. El resultado queda como
`visual_confirmation_required`; no se declara éxito solo porque una lectura
DOM haya respondido correctamente. El puente temporal caduca en 60 segundos,
solo acepta conexiones locales, no registra secretos y no pulsa el botón
`Log In`. El comando `@sdd` conserva una respuesta de compatibilidad.

El usuario y la contraseña no entran en el contexto del agente ni se interpolan
en código generado. Los valores se entregan directamente a la llamada MCP
interna de `type_in_page`; el resultado visible para el agente queda limitado a
metadata sanitizada y la captura visual. Para texto de prueba como
`usuario123`, puede usarse directamente `type_in_page` después de un
`read_page`, usando la referencia accesible actual. Nunca se debe usar ese
camino manual para credenciales reales.

### Capacidades de credenciales del Agent Plugin

El paquete del Agent Plugin no reutiliza el `SecretStorage` de la extensión y no
incluye un almacén propio. Como no existe un contrato oficial confirmado para
resolver secretos desde el host, el plugin acepta conceptualmente solo una
referencia opaca proporcionada por el host (nunca el secreto), junto con
`service`, `operations`, `scope` y `expiresAt`. Ejemplo sintético:

```json
{
  "reference": "hostref://synthetic-analytics-01",
  "service": "analytics-api",
  "operations": ["read"],
  "scope": "project:demo",
  "expiresAt": "2099-01-01T00:00:00Z"
}
```

La referencia no se resuelve desde este plugin ni se envía por red. Si el host
no la declara, está expirada, revocada o fuera de alcance, los agentes continúan
sin credenciales y solo emiten un diagnóstico no sensible. No pongas secretos
en `plugin.json`, prompts, logs, contexto ni documentación. La extensión sigue
usando su `SecretStorage` exclusivamente para su puente local ya existente.

## Verificación

```bash
npm install
npm run compile
npm run test:playwright:test-01
```

## Empaquetar como Agent Plugin

### Actualizaciones y versiones anteriores

La extensión de VS Code conserva la identidad `local.plugin-sdd-v02`
(`publisher` + `name`). Al instalar una versión más nueva con esa misma
identidad, VS Code gestiona la actualización; esta extensión no intenta
desinstalar versiones anteriores mediante comandos internos o no soportados.
Tampoco puede eliminar automáticamente una instalación con otra identidad.

El paquete Agent Plugin usa la identidad independiente `plugin-sdd-v02` del
manifiesto `plugin.json`. El mecanismo de instalación del host debe resolver
las actualizaciones de esa identidad. Si se usaron copias extraídas
manualmente, o un `--extensions-dir` de Development Host distinto, las
carpetas antiguas no se limpian automáticamente: elimínalas manualmente tras
cerrar VS Code y conservar solo la versión que se quiera probar.

El paquete de Agent Plugins no necesita incluir `node_modules`, la extensión
compilada ni credenciales. El comando siguiente crea un ZIP mínimo con solo el
manifiesto, agentes y skills descubribles:

```powershell
npm run package:agent
```

El archivo se genera en:

```text
dist/plugin-sdd-v02-agent-plugin.zip
```

El contenido raíz del ZIP es:

```text
README.md
plugin.json
com.github.copilot/agents/agent_plugin_sdd.agent.md
com.github.copilot/resources/context-memory-policy.md
com.github.copilot/resources/credential-capabilities.md
com.github.copilot/agents/execute-agent.agent.md
com.github.copilot/agents/sdd-requirements.agent.md
com.github.copilot/agents/sdd-task-plan.agent.md
skills/sdd-session/SKILL.md
instructions/sdd.instructions.md
release-manifest.json
```

El manifiesto usa el esquema canónico Agent Plugins 1.0 y los agentes se
descubren desde `com.github.copilot/agents/`: `agent_plugin_sdd` es el punto de
entrada y `sdd-requirements`, `sdd-task-plan` y `execute-agent` son subagentes
delegables. Estos agentes pertenecen al harness de
GitHub Copilot; el namespace `com.github.copilot` no crea perfiles de agente
Codex. El Agent Plugin y la extensión VS Code son instalaciones separadas: el
`.vsix` por sí solo no registra el plugin. El VSIX contiene los archivos de
agente para el SDK, pero no los registra como agentes de chat: el Agent Plugin
es la única fuente de esos nombres para evitar duplicados en el selector.

### Registrar el Agent Plugin local en VS Code

Para que el plugin aparezca en **Agent Plugins → Installed**, conserva una
carpeta que contenga `plugin.json` en la raíz y registra su ruta absoluta en los
ajustes de usuario de VS Code. En este host el ZIP se extrae en
`/home/pedro/.config/Code/agentPlugins/local/plugin-sdd-v02`; al actualizar,
se sustituye esa carpeta y se conserva una copia en
`~/.local/share/plugin-sdd-backups`. En otro host puedes usar una ruta estable
propia o la carpeta del proyecto que contiene este README.
En `settings.json`, combina estas propiedades con los ajustes existentes:

```json
{
  "chat.plugins.enabled": true,
  "chat.pluginLocations": {
    "/home/pedro/.config/Code/agentPlugins/local/plugin-sdd-v02": true
  }
}
```

Sustituye la ruta del ejemplo por la carpeta real que contiene `plugin.json`.
Después de actualizar, ejecuta **Developer: Reload Window** y usa **MCP: Reset
Cached Tools** si cambió el catálogo MCP; abre una sesión nueva del agente SDD.
El plugin debe aparecer en **Extensions → Agent Plugins →
Installed** y en **Chat: Open Customizations → Plugins**. Para cambios en los
agentes, actualiza los archivos de esa carpeta y recarga la ventana.

### Mostrar Codex en la Agents window

Codex es otro harness y se habilita por separado. Añade este ajuste de usuario
de VS Code:

```json
{
  "chat.agentHost.codexAgent.enabled": true
}
```

La Agents window comparte los ajustes del perfil predeterminado de VS Code.
Recarga o abre de nuevo la Agents window, crea una sesión nueva y elige
**Codex** en **Session Target**. Inicia sesión en ChatGPT desde el menú de
cuenta de VS Code si todavía no está autenticado. La opción Agent Host Codex es
experimental en VS Code. Los agentes SDD de este paquete están bajo
`com.github.copilot/agents`, por lo que aparecen al usar el harness de Copilot;
habilitar Codex no los convierte en agentes Codex.

El proveedor MCP de la extensión declara el servidor con el nombre `mcp-sdd`.

## Agentes editables desde la vista SDD

La vista **Subagentes SDD** muestra los agentes empaquetados y los overlays
del usuario. Guardar una edición crea un overlay en:

```text
<globalStorageUri>/overrides/agents/
```

El plugin no copia ni escribe agentes en `.github/agents` del proyecto. Una
sesión activa queda obsoleta al guardar; ejecuta **SDD: Activar harness** para
iniciar otra sesión con el nuevo catálogo. Los agentes empaquetados del VSIX y
del ZIP siguen siendo los originales; el overlay solo se aplica a sesiones SDK.
Si una versión anterior guardó copias en
`<globalStorageUri>/com.github.copilot/agents/`, usa **SDD: Migrar agentes
guardados por versiones anteriores** y selecciona únicamente las ediciones
que quieras conservar. La migración no se ejecuta en silencio.

## Instalación definitiva de la extensión y del Agent Plugin

La extensión VS Code instalada es la propietaria de `SecretStorage` y del puente
efímero. El Agent Plugin no accede a esos secretos directamente: referencia la
tool `sdd_prepare_credential_injection` expuesta por la extensión con
`canBeReferencedInPrompt: true`.

Desde la raíz del proyecto, con Node.js 22.12 o superior para empaquetar:

```powershell
npm install
npm run typecheck
npm run compile
npm exec --yes --package=node@22 -- npm run package:vsix
npm exec --yes --package=node@22 -- npm run package:agent
```

`npm run package:vsix` usa `@vscode/vsce` y genera
`plugin-sdd-v02-<version>.vsix` en la raíz. El verificador
`scripts/verify-packaged-vsix.cjs` carga desde el VSIX extraído las
dependencias MCP SDK, Copilot SDK y `sql.js` con Node 22; el comando falla si
falta alguna dependencia de ejecución. En VS Code instala ese archivo mediante
**Extensions → … → Install from VSIX…** (o `Extensions: Install from VSIX…`),
recarga/reinicia la ventana y ejecuta **SDD: Configurar credenciales
empresariales**. No se incluyen credenciales en el VSIX ni en el ZIP.

El VSIX generado en este entorno incluye el runtime opcional del SDK para
Linux x64/glibc y Linux x64/musl. Para distribuirlo en otro sistema operativo
o arquitectura, instala las dependencias npm en el sistema de destino y
verifica que el VSIX incluya su paquete `@github/copilot-sdk-<platform>` antes
de instalarlo. El ZIP del Agent Plugin es independiente de la plataforma.

Para el harness SDK, configura `pluginSddV02.mcpSdd.repoPath`, ejecuta
**SDD: Activar harness**, inspecciona **SDD: Ver estado del harness** y envía
una tarea con `@sdd`. Cada conversación usa una sesión distinta; al reanudar
se vuelven a suministrar workspace, plugins, skills, agentes y MCP. Los ajustes
`pluginSddV02.harness.pluginDirectories` y
`pluginSddV02.harness.skillDirectories` permiten añadir rutas absolutas; el
descubrimiento habitual de plugins/skills del usuario permanece activo. El
SDK no reinicia ni sustituye el Agent Host compartido de VS Code.

En Linux, el ajuste **de usuario** `pluginSddV02.harness.checks` puede ofrecer
checks técnicos de solo lectura al `execute-agent`. Requiere `/usr/bin/bwrap`.
El agente solo elige `check_id` y `task_id`; el host fija el ejecutable y los
argumentos. Un ejemplo mínimo para comprobar el transporte es:

```json
{
  "pluginSddV02.harness.checks": [
    { "id": "probe", "argv": ["/usr/bin/python3", "-c", "print('SDD_CHECK_OK')"], "timeoutMs": 5000 }
  ]
}
```

El broker monta el primer root del workspace en `/workspace` como solo lectura,
sin red ni entorno heredado, y deja los recibos en el almacenamiento global de
la extensión. Limita cada ejecución a 120 segundos, la salida capturada a
16 KiB por stream y `/tmp` a 64 MiB; la cancelación mata el grupo de procesos.
No admite comandos, rutas de montaje ni opciones de sandbox enviados por el
agente. Un check que necesite escribir en el proyecto o descargar dependencias
requiere otro ejecutor; el recibo no constituye aún un candidato final
inmutable ni sustituye la validación humana. Tras cambiar los checks, reactiva
el harness. La herramienta SDK `sdd_execute_check` no se ofrece si la lista
está vacía, y no aparece en el Agent Plugin de VS Code.

Para descubrir metadatos de skills en otros ámbitos, configura
`pluginSddV02.harness.skillRegistries`. Ejemplo:

```json
{
  "pluginSddV02.harness.skillRegistries": [
    { "id": "sdd", "kind": "node-rest", "url": "http://localhost:3000", "scope": "sdd", "required": false },
    { "id": "dataiku", "kind": "dataiku", "url": "https://mi-servidor/endpoint", "scope": "domain:dataiku", "required": false }
  ]
}
```

El harness fija una instantánea de esos metadatos al arrancar y ofrece la tool
`sdd_registry_search` para consultar ID, ámbito y estado. El contenido remoto
se trata como datos de terceros; no se inyecta como instrucción ni como skill
SDK hasta existir un paquete `SKILL.md` válido en un directorio configurado.
Una fuente opcional caída se informa en **SDD: Ver estado del harness**; una
fuente `required: true` bloquea el arranque. En Linux, si no existe el alias
`python`, establece `pluginSddV02.mcpSdd.pythonCommand` en `python3`.

Registra también el Agent Plugin siguiendo la sección anterior; instalar el
`.vsix` no lo añade automáticamente a Agent Plugins. Para usar sus herramientas
MCP, configura la ruta del backend y comprueba
`mcp-sdd` mediante `MCP: List Servers` como se indica arriba: instalar el ZIP
por sí solo no registra ese servidor. Con la
extensión instalada y activa, una página Playwright compartida abierta y su
`pageId` explícito, usa:

```text
#prepareCredentialInjection pageId=... rellena Username y Password en la página abierta
```

Si `sdd_prepare_credential_injection` no está disponible, el agente continúa sin
credenciales y solo muestra un diagnóstico no sensible. No uses variables de
entorno ni introduzcas secretos en prompts.

`test_01` valida sin cargar el runtime de VS Code las referencias accesibles
actuales, el protocolo visible `read_page`/`type_in_page`/`screenshot_page` y el
consumo único del token. También levanta un formulario local con los campos
`Username` y `Password`, comprueba los valores en la página y verifica que el
token no se puede consumir por segunda vez. La configuración desactiva
screenshots, trazas y vídeo de Playwright local para no persistir ni siquiera
esos secretos de prueba; la captura MCP real se adjunta únicamente como
evidencia de verificación visual.

El resultado esperado es que la extensión compile, `test_01` pase y el
participant quede registrado para poder probarlo en el Extension Development
Host de VS Code.

### Repositorio SDD y prueba de delegación 1→2→6

Desde el VSIX 0.0.31, el Agent Plugin 0.0.23 y `mcp_sdd` 0.1.1, el backend
guarda requerimientos, especificaciones y tareas con lectura, actualización
parcial y borrado versionado (`expected_version`). El esquema PostgreSQL debe
estar en `20261001_0018` (`alembic upgrade head`); esa revisión añade
`text_markdown` a las especificaciones. Los borrados rechazan artefactos con
dependencias. Los subagentes `sdd-requirements` y `sdd-task-plan` reciben las
tools de su fase; la aprobación humana del requerimiento y la validación final
permanecen en el host. Las promociones intermedias de spec y plan son
automáticas.

La comprobación de extremo a extremo usa una base PostgreSQL desechable cuyo
nombre empieza por `mcp_sdd_test_`, `tests/crudDelegationFixture.py` para
preparar el proyecto/cambio y una aprobación sintética del requerimiento, y
`tests/realCrudDelegationSmoke.cjs` para delegar desde GitHub Copilot SDK. Con
`SDD_CRUD_ISOLATED_SESSIONS=1`, cada fase usa una sesión Copilot nueva y
conserva su ID en el JSON de evidencia. Verifica 1 requerimiento, 2 specs con
contenido Markdown, 2 planes y 3 tareas por spec, edición y relectura por MCP,
atribución de las escrituras a subagentes y trazas PostgreSQL de idempotencia
y de la aprobación de prueba. Con `SDD_CRUD_DELETE_PROBE=1` añade
borrado de registros temporales de los tres tipos. La prueba optativa de
`tests/sddRequirementsView.test.js`, con `MCP_SDD_TEST_DATABASE_URL` y
`SDD_CRUD_FIXTURE_PATH`, recorre en Playwright los registros reales obtenidos
por MCP y guarda `test-results/sdd-real-crud-ui.png`.

Para repetirla, crea antes una base PostgreSQL desechable con prefijo
`mcp_sdd_test_` y aplícale las migraciones del backend usando esa URL como
`DATABASE_URL`. Desde la raíz de la extensión, con Node 22 y el backend en
`../../mcp_sdd`:

```bash
export MCP_SDD_TEST_DATABASE_URL='postgresql+psycopg://usuario:clave@localhost/mcp_sdd_test_ejemplo'
export SDD_CRUD_ISOLATED_SESSIONS=1
export SDD_CRUD_EVIDENCE_PATH=/tmp/sdd-crud-isolated.json
PYTHONPATH=../../mcp_sdd/src ../../mcp_sdd/.venv/bin/python tests/crudDelegationFixture.py seed "$PWD" > /tmp/sdd-crud-fixture.json
node tests/realCrudDelegationSmoke.cjs /tmp/sdd-crud-fixture.json
SDD_CRUD_FIXTURE_PATH=/tmp/sdd-crud-fixture.json node --test tests/sddRequirementsView.test.js
```

La URL de prueba nunca debe apuntar a la base de trabajo: el fixture y el
smoke la rechazan si no lleva ese prefijo. El JSON de evidencia reúne IDs de
sesión y subagente, llamadas MCP, relecturas, claves de idempotencia y el
snapshot final de PostgreSQL. Para un segundo recorrido de borrado, ejecuta el
smoke con `SDD_CRUD_DELETE_PROBE=1` y otro `SDD_CRUD_EVIDENCE_PATH`.

PostgreSQL es la fuente canónica para IDs, relaciones, versiones,
idempotencia y estado de aprobación. Markdown sigue siendo útil como formato
de contenido y revisión de cambios; mantener dos almacenes editables crearía
conflictos de sincronización. El siguiente paso si se necesita revisión en Git
es exportar Markdown de forma determinista desde una versión de la base y
tratarlo como proyección, con hash y vínculo al ID/version del registro.

## Continuidad del flujo (0.0.32 / Agent Plugin 0.0.24)

El coordinador consulta `get_next_task` por plan y delega una sola tarea por
invocación. Al volver relee el estado y la evidencia antes de asignar la
siguiente, sin pedir una nueva orden al usuario. La planificación nativa expone
ahora `create_task_dependency` y `create_verification_step`; el coordinador
expone `get_next_task` y `get_task_context`. El ejecutor consulta la verificación
sin recibir herramientas de planificación que su rol SDK no permite.

Esta continuidad está instruida en los agentes y se aplica también a los
prompts compilados del SDK; todavía no es un scheduler durable del host.
`get_next_task` selecciona una tarea, no la reserva. Mantén un único coordinador
activo por cambio/workspace. Una sesión interrumpida requiere reanudarla y
reconciliar las tareas `in_progress`; no existe aún recuperación desatendida.
La ausencia de tareas `ready` no acredita que el plan esté completo.

Las comprobaciones y el cierre completo siguen sujetos a las capacidades del
host: checks configurados para el SDK, evidencia verificable, conexión de BD
para las decisiones humanas y aceptación final. El Agent Plugin nativo no
expone el broker `sdd_execute_check`. Esta versión no acredita una ejecución
completa en GUI ni la integridad de un candidato final inmutable.

Ejemplo de inicio en el harness activado:

```text
@sdd Trabajemos los requisitos del proyecto <nombre>. Guarda en MCP-SDD las
funcionalidades, límites y criterios de aceptación. Tras mi aprobación del
conjunto, coordina specs, planes, dependencias, implementación y verificación;
asigna automáticamente la siguiente tarea cuando el backend confirme su cierre.
```

Consulta el análisis actualizado y las limitaciones de sesiones en
`../ANALISIS_COPILOT_HARNESS_2026-10-23.md` en el workspace de desarrollo.

## Scheduler del host (0.0.33 / Agent Plugin 0.0.25)

El host ya controla la ejecución automática: reserva atómica en PostgreSQL,
renovación y fencing, workers Copilot por tarea, checks sobre snapshots,
recibos persistidos y candidato final con aceptación/archivo transaccionales.
La tool SDK `sdd_run_approved_tasks` permite al coordinador iniciar el recorrido
si están configurados checks y conexión del host. Los comandos **SDD: Ejecutar
o reanudar tareas automáticamente** y **SDD: Reconciliar ejecución interrumpida**
ofrecen operación y recuperación desde la UI.

La implementación SDK admite `create`, `edit` y `apply_patch` para cubrir la
selección efectiva de herramientas según el modelo. El worker reservado no
recibe tools de cambio de estado, archivo ni ejecución de checks: esas acciones
pertenecen al host. La prueba real de dos tareas dependientes pasó con Copilot;
no acredita todavía el recorrido GUI de ambos harness.

Consulta `docs/OPERACION_HARNESS.md`, incluido en ambos paquetes, para operación,
prerrequisitos y límites.
Las limitaciones de la versión 0.0.32 anteriores quedan como referencia histórica;
la recuperación actual es durable y requiere reanudación, sin daemon permanente.

La revisión VSIX 0.0.36 selecciona explícitamente el runtime Linux empaquetado
según la libc del sistema. Esto corrige el arranque en VS Code/Electron cuando
`process.report` omite glibc y el SDK selecciona musl por error. El entorno hijo
excluye variables de bootstrap/depuración del editor y credenciales del host.
La revisión del candidato final exige el mismo workspace y una configuración
actual del harness que coincida con el run, además de verificar código y BD.

Un intento fallido de reanudación conserva el manifiesto de la conversación
anterior: repetir la petición no puede atribuirle la configuración nueva.

### Specs automáticas tras validar requisitos

Al confirmar la aprobación de requisitos desde el Canvas o el comando SDD,
el host registra primero la decisión humana y activa el harness automáticamente.
Después envía un encargo al orquestador para delegar en `sdd-requirements` la
creación y lectura de comprobación de las specs de los requisitos aprobados.
El encargo incluye los IDs y versiones aprobados, pide reutilizar specs existentes
y se detiene antes de crear planes, tareas o implementación. El resultado aparece
en la salida `plugin_sdd_v02`; actualiza el Canvas para consultar las specs.
Si falla la activación o el agente, se muestra el error y se conserva la aprobación
registrada. La conexión BD del host y el runtime MCP-SDD deben estar configurados.

Cuando los requisitos estén validados, los botones del Canvas mostrarán
**No validado** y permitirán retirar la aprobación tras confirmar la acción.
El host conserva el historial y las specs, comprueba las versiones y registra
la retirada mediante su conexión autorizada. El Canvas vuelve a permitir validar.
También está disponible el comando **SDD: Marcar requisitos como no validados**.
Esta opción requiere el backend actualizado con la acción `revoke_requirements`.

### Planes y ejecución tras validar specs (0.0.44)

Al validar una spec en el Canvas, o al terminar la generación automática de specs
tras aprobar requisitos, el host delega en `sdd-task-plan`. Se crea/reutiliza un
plan vigente por spec y se persisten tareas atómicas con entradas, salidas,
criterios de aceptación, trazabilidad y dependencias. El host relee y comprueba
la aprobación, el digest de la spec, los contratos y la ausencia de ciclos.
El botón **Crear o continuar plan y tareas** permite continuar specs ya aprobadas.
No se pide aprobación humana para planes ni tareas.

Después se inicia el scheduler existente: un worker distinto por tarea, de una
en una y respetando dependencias. Esta entrega usa ejecución secuencial; no hay
workers escribiendo en paralelo sobre el mismo workspace. El host persiste
**Pendiente validación** antes de ejecutar los checks y solo valida tras recibir
resultados reales satisfactorios. Los agentes no pueden certificar sus tests.

Los seis estados visibles son **No iniciada**, **En curso**, **Pendiente validación**,
**Validada**, **test NO OK** y **Rechazada**. Se conservan las claves internas
anteriores por compatibilidad (`draft`/`ready`, `in_progress`, `done`); se añaden
`pending_validation`, `test_failed` y `rejected`. Un bloqueo de infraestructura
conserva la tarea sin validar y se explica en Sesiones de agentes; no se presenta
como test fallido ni como rechazo. **Rechazar por innecesaria…** requiere un motivo,
conserva la tarea y no satisface las dependencias de sus consumidoras.

Se necesita backend **0.1.3**, migración **20261201_0021**, conexión host separada
y checks configurados por el usuario. Sin ellos se conservan los planes/tareas y
se muestra el bloqueo. Los reintentos no simulan éxito ni reabren tareas validadas.
La aceptación final del cambio sigue siendo humana. El Agent Plugin nativo
mantiene sus herramientas y permisos propios; el scheduler privado pertenece al VSIX.

Prueba viva reproducible: `mcp_sdd/tests/seedPlanningFixture.py` crea exclusivamente
un proyecto y una aprobación sintética en `MCP_SDD_TEST_DATABASE_URL` desechable;
`tests/realPlanningSmoke.cjs <fixture.json>` prueba delegación, reintento sin
nuevos IDs, workers reales, checks y candidato final con roles MCP/host distintos.

### Relanzar pendientes y checks por proyecto (0.0.45)

El botón **Relanzar tareas pendientes** del Canvas usa el proyecto y cambio
seleccionados. Arranca workers para tareas listas y reintenta bloqueadas o con
tests fallidos, conservando las validadas y rechazadas. Las reservas existentes
requieren reconciliación; no se adoptan ni repiten silenciosamente.

Configura en ajustes **de usuario** `pluginSddV02.harness.executionProjects` una
entrada con `projectName`, `workspace` absoluto, `snapshotPaths` relativos y
`checks`. Cada check contiene `id`, `argv`, `timeoutMs` y opcionalmente `taskKeys`
(claves exactas de las tareas a las que se aplica). El host rechaza iniciar una
tarea sin checks aplicables. `harness.checks` conserva su compatibilidad como
configuración global, con snapshot completo del workspace.

Un alcance como `["gui_smoke_20261201"]` incluye solo esos archivos en el snapshot
que ven los checks y en el candidato final; no certifica el resto del repositorio.
El alcance se guarda en el run y en los recibos y no puede cambiar al reanudar.
Los workers solo pueden escribir las salidas declaradas dentro de ese alcance;
no se aceptan rutas absolutas, escapes, solapamientos ni symlinks. Incluye también
las entradas de código necesarias para ejecutar los checks. La configuración de
comandos pertenece al host, no a payloads del modelo ni a ajustes del workspace.

El planificador recibe ID y versión de la spec; la huella completa se comprueba
en el host. La falta de un digest en MCP ya no se presenta como trabajo del
modelo. La política de sesión dirige los requisitos al agente de requisitos,
evitando delegar de nuevo en el propio coordinador.
