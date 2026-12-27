# SDD V4 Local

Aplicación independiente, local y mono-usuario para pilotar un flujo SDD desde
el navegador. Usa contratos propios y LangGraph.js; no es una extensión de
VS Code.

## Mapa del proyecto

| Dominio | Responsabilidad |
| --- | --- |
| [flujo_SDD](flujo_SDD/) | El [grafo](flujo_SDD/grafo/) define las transiciones. Cada [etapa](flujo_SDD/etapas/) tiene el nombre del nodo, su punto de entrada y sus reglas o scripts locales. |
| [agent_session](agent_session/) | Perfiles, instrucciones, permisos de herramientas, ejecución, refinamiento y trazas. |
| [SDK_copilot](SDK_copilot/) | Selección de modelo y sesiones del SDK de Copilot para ejecutores y especialistas. |
| [skill_registry](skill_registry/) | Catálogo, migraciones SQL, selección, entrega y edición de skills. |
| [mcp_sdd](mcp_sdd/) | Repositorios PostgreSQL, migraciones Alembic y validaciones del host. |
| [skill_optimization](skill_optimization/) | Evidencias, informes, entrega simulada y optimizador de terceros. |
| [credentials](credentials/) | Rutas de credenciales, almacenamiento y acceso al llavero del sistema. |
| [project_configuration](project_configuration/) | Configuración de ejecución, registro de proyectos, plantillas y creación de proyectos. |

En [packages](packages/), el backend conecta los dominios con HTTP y SQLite, el frontend
contiene la interfaz y domain define los contratos compartidos. La aplicación del flujo
usa los contratos de `flujo_SDD/ports`. Los adaptadores implementan el acceso a recursos
externos. El servidor ensambla las implementaciones concretas.

Las [pruebas](../tests/) y los [artefactos de sesiones](../artifact_session_agent/)
están al lado de `SDD_v4`. Ejecuta los comandos npm desde `SDD_v4`. La instalación
enlaza las dependencias de las pruebas con las del proyecto. Los resultados locales de
Playwright y de las pruebas de cierre se guardan en `../artifact_session_agent/`.

## Requisitos

- Node.js 22
- npm 10+
- Git local

## Dominio interno skill_registry

El [plan integrado](../artifact_session_agent/PLAN-skill_registry.md) y el [TODO](../artifact_session_agent/TODO_next_stpes.csv) definen el alcance y las dependencias. El backend incluye el catálogo y su selector. La observación está **desactivada por defecto**. No requiere instalar otro proyecto.

Para probar desde SDD_v4 con PostgreSQL 15 o posterior, sus binarios de servidor y pg_config disponibles, ejecutar como usuario sin privilegios de administrador del sistema.

```bash
npm test
npm run test:registry
```

La segunda prueba crea un clúster temporal en un directorio privado, escucha solo en su socket local y lo elimina al finalizar. Instala [001-registry.sql](skill_registry/migrations/001-registry.sql) una vez en ese clúster. Usa datos sintéticos de [los ejemplos originales](../next_step/skill_registry/SDD_v4/) conservados en ../tests/skill-registry/fixtures. El backend nunca ejecuta migraciones al arrancar.

### Observación opcional

Para observar un catálogo preparado, configurar estas variables solo en el proceso backend y reiniciarlo. Utilizar una cuenta de lectura con acceso al esquema skill_registry. Evitar exponer credenciales al frontend, al repositorio o a los agentes.

| Variable | Contenido |
|---|---|
| SDD_SKILL_DATABASE_URL | URI PostgreSQL con usuario y contraseña externos, host 127.0.0.1, puerto y nombre de base, sin parámetros |
| SDD_SKILL_PROJECT | Identificador exacto de un proyecto SDD_v4 |
| SDD_SKILL_PHASES | Fases separadas por comas entre requirements, planning, execution, testing y documentation |
| SDD_SKILL_TOKENIZER | Identificador del contador registrado para esas versiones. fixture-v1 se reserva para pruebas |

La decisión queda en `session.skillDecision`. La revisión activa es la de mayor identificador. Se consultan metadatos exactos por proyecto, fase, nodo y dominio. Dos agentes SDK separados preceden al executor: `context-builder-agent` recupera y resume el contexto del proyecto y puede consultar `codebase-memory-mcp` con herramientas de lectura; `skill-registry-agent` recibe ese resumen y metadatos candidatos y elige hasta tres guías, con un máximo de 1.500 tokens declarados para sus cuerpos. SDD registra las herramientas MCP usadas en `contextToolsUsed`; el agente de skills no recibe ese servidor. `SDD_SKILL_MODE=observe` registra las decisiones sin cambiar el prompt del ejecutor. `SDD_SKILL_MODE=active` entrega al ejecutor solo el resumen y las guías seleccionadas, dentro de un presupuesto total de contexto de 9.000 tokens estimados. Ante un fallo de consulta o entrega activa, la fase se bloquea. Para volver al flujo original, retirar las variables y reiniciar el backend.

La administración editorial y las credenciales separadas por operación siguen pendientes. La sección de medición de Copilot al final de este documento conserva el trabajo histórico omitido en el plan actual.

## Crear una base de datos PostgreSQL local

Con PostgreSQL instalado y el servicio local iniciado, ejecuta desde este
directorio el script con el rol administrador de PostgreSQL actual (por
ejemplo, `postgres`):

```bash
./project_configuration/scaffold/create-local-postgres-db.sh mi_base mi_usuario
```

El script pedirá la contraseña sin mostrarla, creará el rol de inicio de sesión
y creará la base asignándosela como propietaria. Por defecto, `psql` usará la
conexión local configurada en el equipo. Para especificar el administrador o
el servidor, configura `PGUSER`, `PGHOST` y `PGPORT` antes de ejecutarlo. Los
nombres admiten letras, números y guion bajo, deben empezar por letra o `_` y
tener como máximo 63 caracteres.

## Inicio

Desde este directorio:

```bash
npm install
npm run dev
```

Abre `http://127.0.0.1:5173`. El backend escucha únicamente en `127.0.0.1:4123`.

## Alta y baja de proyectos

Para crear un proyecto en blanco con la estructura base, ejecuta desde este
directorio:

```bash
npm run project:scaffold -- "/ruta/a/carpeta-padre" "nombre-proyecto"
```

El directorio padre debe ser nuevo o estar vacío. El script crea tres
directorios: `nombre-proyecto/` para el código y repositorio Git, `tests/` para
pruebas y `artifact_session_agent/` para documentos Markdown, listas TODO,
planes e informes temporales generados por agentes. En **Flujo SDD → Crear
proyecto**, registra como ruta absoluta la carpeta `nombre-proyecto/` y elige
**Existente**; el script inicializa Git en esa carpeta. También puedes ejecutar
`./project_configuration/scaffold/create-project-structure.sh --help` para ver el uso.

En **Flujo SDD → Crear proyecto**, elige el modo e indica un nombre y una ruta absoluta.

- **Nuevo** inicia Git en una carpeta nueva o vacía y crea el primer commit.
- **Existente** registra la raíz de un repositorio Git con al menos un commit.
  El alta conserva los cambios sin confirmar. La IA trabaja sobre el último
  commit, por lo que conviene confirmar antes los cambios que deba ver.
- Si MCP-SDD falla después de preparar Git, repite el alta con los mismos
  datos. Los registros pendientes quedan fuera del selector hasta recibir
  confirmación de MCP-SDD.

Para terminar, acepta la validación final de cada cambio y pulsa **Archivar
proyecto**. Escribe el nombre exacto y pulsa **Confirmar archivo**. El servidor
impide la baja con operaciones o requisitos sin terminar y comprueba también
los cambios en PostgreSQL. El archivo conserva el código, ramas, worktrees,
historial y registros. El nombre y la ruta siguen reservados. La interfaz
no ofrece purga física ni reactivación.

La API usa `POST /api/projects` con `name`, `workspaceRoot` y `mode` (`new` o
`existing`). Para archivar usa `DELETE /api/projects/:id` con un cuerpo JSON
que incluya `confirmName`. El identificador es el local del selector.
El puente privado del rol host actualiza `core.project` y registra el evento
en `core.audit_log` en la misma transacción. Consulta los permisos probados
en [la prueba de integración](../tests/scripts/test-project-mcp.sh). El archivo requiere
configurar el rol host contra la misma base que el dominio interno de trazabilidad.

## Redacción incremental y hallazgos de IA

1. Abre **Flujo SDD → Redacción incremental**. Elige **Añadir desde cero** o **Vincular al requisito activo**. Basta un título para guardar.
2. Usa **Enriquecer con IA** para proponer texto y criterios. Revisa las ambigüedades. Puedes cerrar la propuesta sin aplicarla.
3. Usa **Analizar alcance y conflictos** para comparar la propuesta con los requisitos del proyecto. El análisis recomienda ampliación, requisito nuevo, duplicado, aclaración o conflicto y muestra las relaciones encontradas.
4. Pulsa **Guardar revisión**. El historial conserva las versiones anteriores.
5. Usa **Publicar como nuevo requisito** para iniciar otro cambio en MCP-SDD. El backend repite el análisis contra el proyecto actual y bloquea duplicados, conflictos, dudas o referencias desalineadas. Se pide una descripción de al menos diez caracteres y criterios de aceptación.
6. Durante el desarrollo y las pruebas revisa las propuestas de los agentes en ese mismo panel. Puedes editar o descartar cada una. La publicación espera a que termine la operación en curso.

Consulta [el análisis de software factories y la hoja de ruta de LangGraph](../artifact_session_agent/SOFTWARE-FACTORY.md).

## Credenciales de otros sistemas

En **Runtime / Credenciales → Nueva credencial** indica un nombre único,
el tipo y una URL HTTPS de consulta. Para usuario y contraseña elige Basic.
Para una API key elige Bearer o X-API-Key según el servicio. El nombre y la URL
son visibles. No incluyas secretos en esos campos.

**Probar** requiere confirmar la URL exacta antes de enviar una petición GET.
Elige un endpoint autenticado de solo lectura. Se admiten dominios públicos
con IPv4 por el puerto 443, sin redirecciones, parámetros ni fragmentos.
**Editar** exige volver a introducir el secreto. **Eliminar** borra la copia
local. La revocación en el proveedor se hace por separado.

Los archivos `vault.enc` y `vault.key` quedan fuera de SQLite en el subdirectorio
`systems` del directorio de credenciales, por defecto `~/.config/sdd-v4/`.
Cada archivo usa permisos 0600 y el directorio 0700. Protege ambos archivos
y sus copias de seguridad. Las credenciales de sistemas se usan para la
prueba explícita de conexión, sin entregarlas automáticamente a Copilot.
El rol PostgreSQL de MCP-SDD conserva su configuración independiente.

## Inspector LangGraph y LangSmith Studio

SDD v4 incluye la página **LangGraph Studio**. Esta vista consume del backend la
topología del grafo compilado, no un diagrama duplicado en la UI. Muestra:

- nodos y rutas condicionales;
- el subgrafo por sesión `context_agent → discover_skill_candidates → skill_agent`;
- nodo actual y eventos recorridos;
- checkpoints, writes y nodos pendientes;
- sesiones de subagentes asociadas al run.

Para conectar el IDE de LangSmith Studio al grafo local, ejecuta en otra terminal
dentro de este directorio:

```bash
npm run studio
```

El CLI queda instalado como dependencia de desarrollo de `SDD_v4`; no requiere
instalación global ni Docker. El servidor local arranca en
`http://127.0.0.1:2024` y LangSmith Studio puede abrirse en:

```text
https://smith.langchain.com/studio/?baseUrl=http://127.0.0.1:2024
```

Desde la página **LangGraph Studio** de la aplicación se comprueba si ese
Agent Server está activo y se ofrece el enlace de apertura. LangSmith Studio es
una aplicación web externa, por lo que no se incrusta dentro de la SPA de SDD v4.
El tracing remoto se desactiva en `langgraph.json` para que el desarrollo local
no publique datos a LangSmith. La UI del inspector nativo sigue disponible aunque
el Agent Server de Studio no esté arrancado.

Los datos locales se guardan en `.data/sdd-v4.sqlite`; el dominio interno
`mcp_sdd` y PostgreSQL conservan la fuente de verdad para proyectos, cambios,
requisitos, especificaciones, planes, tareas, pruebas y validación host. No hay
API remota, autenticación cloud, tenancy ni despliegue.

Consulta la [auditoría de proyectos](../artifact_session_agent/AUDITORIA-PROYECTOS.md).

## Dominio PostgreSQL y runtime host

SDD v4 accede directamente a PostgreSQL. No requiere otro repositorio ni un
servidor MCP. Para guardar la conexión de ejecución una sola vez, desde
`SDD_v4` y con `DATABASE_URL` ya definida en el entorno, ejecuta

```bash
npm run database:configure
```

También puedes pasar la URL por entrada estándar si la variable está ausente.
El comando comprueba el rol `mcp_sdd_mcp` en la base `mcp_sdd` y cifra la
conexión en `~/.config/sdd-v4/runtime-database.enc` (o en `SDD_CREDENTIAL_DIR`).
Reinicia la aplicación después de configurarla. Una variable `DATABASE_URL`
explícita tiene prioridad. Si falta la conexión, la interfaz arranca y muestra
el diagnóstico en Runtime. Las operaciones de trazabilidad quedan bloqueadas.

El código Python del dominio vive en `mcp_sdd/python/mcp_sdd`; las
migraciones están en `mcp_sdd/python/alembic`. Instala sus dependencias
en el entorno Python que ejecutará el host:

```bash
python -m pip install -e mcp_sdd/python
```

La ruta del dominio se configura con `SDD_PYTHON_DOMAIN_PATH` y el intérprete
con `SDD_HOST_PYTHON` (también se usa `SDD_REFINEMENT_PYTHON` como fallback).
Por defecto, SDD v4 resuelve el paquete dentro del workspace. No se inicia un
servidor MCP; el puente local Python se reserva para decisiones host de cierre
y ejecución confiable.

El procedimiento de actualización y rollback está en
[docs/mcp-sdd-internal-migration.md](../artifact_session_agent/docs/mcp-sdd-internal-migration.md).

Las decisiones humanas requieren un rol PostgreSQL host separado. Puede
configurarse antes del arranque con `MCP_SDD_HOST_DATABASE_URL`, o desde la
propia UI. Si se guarda desde la UI, se cifra en `~/.config/sdd-v4/` con una
clave local de permisos `0600`; nunca se almacena en SQLite ni se devuelve. Sin ese rol, la
aplicación permite lectura y bloqueo diagnóstico, pero no aprueba requisitos ni
genera spec/plan de forma no gobernada.

## Sesiones y UI

SDD v4 incorpora estas superficies de control:

- `Flujo SDD`: creación, validación, interrupt y revisión humana.
- `Canvas Req → Test`: requisito, spec, plan, tareas y tests de MCP.
- `Sesiones`: Copilot SDK, modelo, fase, worktree, estado, contexto y salida.
- `Subagentes`: catálogo editable para requirements, planning, execution,
  testing y documentation.
- `Registros`: auditoría SQLite local.
- `Runtime / Credenciales`: MCP-SDD, rol host, proyecto y SQLite.

### Aislamiento obligatorio

El orquestador de V4 no escribe el árbol principal del proyecto objetivo.
LangGraph crea un worktree bajo `.sdd-worktrees/`, lanza allí una sesión de
subagente por fase y solo el nodo de commit, tras aprobación humana, fusiona
la rama terminada. El runtime rechaza cualquier sesión cuyo directorio no esté
bajo `.sdd-worktrees/`.

Las sesiones reales se coordinan con Copilot SDK sobre el runtime de Copilot y
se lanzan mediante bubblewrap cuando está disponible: el filesystem se monta
en solo lectura salvo el worktree activo, se usa una sesión de proceso
independiente, y se aplican timeout y límite de salida. La red sigue disponible
porque Copilot necesita conectar con su modelo.
Para un entorno de prueba controlado puede desactivarse explícitamente con
`SDD_AGENT_SANDBOX=0`; la matriz `/api/quality/health` refleja esa decisión.

## Flujo

1. Crea un proyecto o registra un repositorio Git existente.
2. Describe el requisito. Puedes empezar por una frase breve.
3. Valida el requerimiento.
4. Inicia el flujo LangGraph.
5. Revisa las pruebas y el diff. Aprueba el commit o devuelve comentarios a la IA.
6. Acepta la validación final en MCP-SDD antes de archivar el proyecto.

El grafo ejecuta nodos reales de preflight, capacidades, validación, worktree,
sesiones requirements/planning/execution/testing, verificación determinista,
gate humano y commit. Los nodos adaptan:

- preflight de runtime;
- capacidades locales;
- manifest de validación;
- integridad de artefactos;
- registro y resume LangGraph.

## Verificación

```bash
npm run preflight
npm run typecheck
npm run test
npm run build
npm run test:registry
npx playwright install chromium
npm run test:e2e
```

El comando `npm run test:e2e` usa agentes simulados. Las sesiones nuevas indican su origen.
Para probar registro, catálogo y archivo ejecuta `bash ../tests/scripts/test-project-mcp.sh`
con PostgreSQL local y el intérprete Python del dominio. El script levanta una
base efímera en un socket privado y aplica las migraciones internas. No necesita
el checkout hermano ni credenciales de producción.

El verificador detecta Python con `app.py` y `tests/test_*.py` y ejecuta
`python3 -B -m unittest discover -s tests`. Para Node.js usa `npm test` o
`node --test`. Las suites deben informar de pruebas ejecutadas con éxito. El plazo de Copilot es de diez minutos por sesión
y se configura con `SDD_AGENT_TIMEOUT_MS`.

Consulta [la auditoría del ciclo de proyectos](../artifact_session_agent/AUDITORIA-PROYECTOS.md).

## Seguridad

- Los subagentes solo escriben dentro del worktree asignado.
- El entorno de Copilot y del verificador excluye `MCP_SDD_*` y `DATABASE_URL`.
  Los worktrees no aíslan el sistema operativo. Usa repositorios de confianza.
- Los comandos de Git se ejecutan con argumentos explícitos.
- El commit queda bloqueado hasta aprobación humana.
- La UI trata el contenido como texto de React, no HTML ejecutable.

## Cierre por tarea en MCP-SDD

La aplicación verifica el worktree antes de la revisión. Al pulsar **Approve & Commit**
integra la rama y comprueba la entrega sobre el repositorio registrado. Cada línea
del plan puede indicar un archivo principal, por ejemplo `1. API de registros [app.py]`.
Sin ruta explícita se comprueba `test-results.md`. El host prepara y sella una prueba
de entrega por tarea, comprueba el archivo declarado y ejecuta la suite del proyecto.
MCP-SDD asigna la reserva y comprueba la versión de la tarea, el identificador de
reserva y la evidencia antes de pasar de `pending_validation` a `done`.

Después, el host repite las pruebas sobre la versión final. **Aceptar validación final
& Archivar** usa el candidato de MCP-SDD. Requiere que todas las tareas estén
cerradas, que las pruebas finales sigan vigentes y que Git conserve la versión aprobada.
MCP-SDD registra la aceptación y el archivo en la misma transacción. Si falla una
prueba tras integrar la rama, el commit queda en Git y el cambio queda sin archivar.
Los estados `test_failed` y las reservas interrumpidas requieren la recuperación
o reconciliación de MCP-SDD. No se modifican archivos históricos ya aceptados.

Usa la conexión de ejecución configurada y un rol host
independiente en la misma base, con los permisos de ejecución definidos por
MCP-SDD. El puente usa `MCP_SDD_HOST_DATABASE_URL` si está definida. Las
pruebas locales ejecutan código del proyecto con la cuenta local. Utiliza
repositorios de confianza.

### Repetir la integración

Ejecuta `npm run test:closure` con PostgreSQL local, `SDD_HOST_PYTHON` y Chromium
de Playwright instalados. El comando prepara una base temporal, comprueba
la API y solo si pasa inicia la web en localhost. Los puertos por defecto son
4383 y 5183. Se pueden cambiar con `CLOSURE_API_PORT` y `CLOSURE_UI_PORT`.
El test reproduce los archivos del ejemplo sin consumir sesiones de IA.
Los resultados y las capturas quedan en `.data/closure-test.*`.

## Histórico de consumo de Copilot (NS-01 omitida)

Desde SDD_v4 se puede consultar en modo de solo lectura la base SQLite de un escenario aislado. Para reproducir la medición histórica del formulario, si se conserva la base local, ejecutar

```bash
npm run --silent baseline -- .data/form-audit/state/sdd-v4.sqlite
```

El comando incluye todas las sesiones marcadas como Copilot en esa base. Para comparar ejecuciones, usar una base independiente por repetición del mismo formulario, mantener las fases de requisitos, planificación, ejecución y pruebas, y contrastar el modelo solicitado con los modelos observados. Conservar también los intentos bloqueados. Una copia de la base tras reiniciar el servidor representa la misma ejecución. El estado de la sesión indica cómo terminó el agente y la validación del resultado se consulta por separado.

- El runtime mide stdout antes del recorte. Para sesiones antiguas, `retained-output` identifica la reconstrucción desde la salida guardada, que puede incluir stderr. `truncated` indica un recorte detectado o datos incompletos. Un valor `null` significa que falta la medición.
- La media y el máximo corresponden a muestras del prompt del modelo activo en `session.usage_checkpoint`. La entrada nueva se calcula restando la lectura de caché al tamaño del prompt cuando la CLI informa ambos valores. Estas muestras pueden omitir llamadas intermedias. Las cifras de salida suman los mensajes observados con `outputTokens`.
- El coste es el último `totalNanoAiu` observado, sin conversión monetaria. La duración incluye toda la sesión en milisegundos. El informe omite contenido de mensajes, comandos y rutas de trabajo.

[Medición histórica del formulario](../artifact_session_agent/evidencia/NS-01.json). Las cuatro sesiones completadas tienen la salida recortada. El intento bloqueado carece de datos de consumo. `../tests/backend/agent-usage.test.ts` valida la captura de eventos de uso; el runtime actual mantiene una única ruta SDK para sesiones agenticas.

## Runtime Python de refinamiento

El código productivo del refinamiento pertenece a
`agent_session/adapters/refinement/`, no a `tests/` ni `.data/`.
Para preparar un runtime reproducible fuera del repositorio:

```bash
npm run refinement:setup -w @sdd-v4/backend
```

El instalador usa `~/.cache/sdd-v4/refinement` por defecto. Se puede seleccionar
otra ubicación con `SDD_REFINEMENT_RUNTIME_DIR`; Python y CLI se pueden
sobrescribir con `SDD_REFINEMENT_PYTHON` y `SDD_REFINEMENT_CLI_DIR`.

