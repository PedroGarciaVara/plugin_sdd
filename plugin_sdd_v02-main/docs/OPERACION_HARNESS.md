# Operación del harness SDD

Versión: VSIX 0.0.38, Agent Plugin 0.0.27 y MCP-SDD 0.1.2.
Requiere migraciones PostgreSQL hasta `20261023_0020`, Node 22 para desarrollo,
Linux con `/usr/bin/bwrap` y un workspace registrado en MCP-SDD con su ruta real.

## Preparación

1. Configura el runtime con **SDD: Configurar runtime MCP-SDD** y ejecuta el
   preflight. `pluginSddV02.mcpSdd.repoPath` apunta al backend; no al proyecto.
2. Configura roles separados para el runtime MCP y el host. El usuario actual
   `pedro` de la instancia operativa no tiene CREATEROLE. Un administrador debe
   crear previamente `mcp_sdd_mcp` y `mcp_sdd_host` con LOGIN NOINHERIT,
   NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS, sin membresías.
   Debe asignar contraseñas mediante una vía interactiva como `\password` de psql.
   No pongas contraseñas en archivos SQL, prompts o argumentos de consola.
3. Como propietario de los objetos de MCP-SDD ejecuta el aprovisionador existente:

   ```bash
   .venv/bin/python -m mcp_sdd.db.privileges
   ```

   Obtiene la URL de migración de `DATABASE_URL` (variable de entorno, sin
   imprimirla). Si los roles ya cumplen los atributos requeridos, el propietario
   de tablas puede aplicar las ACL sin CREATEROLE. No cambia atributos de roles
   existentes; si faltan o no cumplen el contrato, pide la intervención indicada.
   Repite el aprovisionamiento después de migraciones que creen tablas.
4. Configura `.env.local` del backend para que MCP use el rol MCP. Introduce la
   conexión del rol host mediante **SDD: Configurar conexión BD del host**;
   queda en SecretStorage. No reutilices la conexión MCP para el host.
5. Configura `pluginSddV02.harness.checks` como ajuste de **usuario**. Cada check
   tiene un ID, argv fijo y timeout. Deben comprobar los criterios de las tareas;
   el paso de un probe genérico solo acredita ese probe. Ejemplo para un proyecto
   Python cuyos tests usan únicamente la biblioteca estándar:

   ```json
   {
     "pluginSddV02.harness.checks": [
       {
         "id": "unit",
         "argv": ["/usr/bin/python3", "-B", "-m", "unittest", "discover", "-s", "tests"],
         "timeoutMs": 120000
       }
     ]
   }
   ```

   Los checks tienen workspace de solo lectura, `/tmp` privado y red aislada.
   Deben poder ejecutarse con estas condiciones. Instala dependencias previamente;
   el broker no descarga paquetes ni ofrece terminal al modelo.
6. Recarga VS Code tras instalar los paquetes y activa el harness. Una sesión
   anterior a la actualización debe reactivarse; no hereda capacidades nuevas.

## Uso

- Trabaja los requisitos con `@sdd`. El agente persiste funcionalidades, límites
  y criterios en MCP-SDD. Responde a las preguntas de producto necesarias.
- Aprueba el conjunto versionado con **SDD: Aprobar requisitos del cambio**.
  La identidad la obtiene la UI de la sesión GitHub de VS Code.
- Copilot prepara specs, planes y dependencias. El backend realiza sus
  promociones automáticas; las tareas ejecutables deben tener estado `ready`.
- Cuando checks y conexión host estén configurados, el coordinador SDK dispone
  de `sdd_run_approved_tasks` y puede iniciar el scheduler sin nuevas órdenes
  entre tareas. También puedes iniciar/reanudar con **SDD: Ejecutar o reanudar
  tareas automáticamente**.
- El host reserva una tarea, renueva su reserva cada 30 segundos, crea un worker
  Copilot dedicado y ejecuta los checks sobre snapshots después del resultado
  estructurado del worker. Solo el host cierra las tareas reservadas.
- Tras completarlas, **SDD: Aceptar validación final del cambio** muestra el
  candidato: versiones y contenido canónico, configuración, digest del código y
  recibos. La aceptación y el archivo del candidato se guardan en una transacción.
  Repetir la misma aceptación devuelve el evento original.

## Interrupciones

La reserva dura 120 segundos y lleva owner y fence crecientes. Si vence, ningún
worker antiguo puede completar la tarea; otro proceso no la repite en silencio.
Usa **SDD: Reconciliar ejecución interrumpida** después de detener al worker.
La reconciliación rechaza reservas aún vivas y deja la tarea interrumpida en
`blocked`. Revisa cambios y evidencias, corrige/replanifica la tarea en MCP-SDD y
promuévela a `ready` antes de reanudar. Un fallo de check también bloquea la rama.
No se cambia `done` para reabrir trabajo: crea una tarea/cambio de corrección.

El estado y los eventos sobreviven al reinicio; el bucle vuelve a arrancar al
reanudar desde el comando o desde el coordinador. No se instala un servicio del
sistema que continúe ejecutando modelos cuando VS Code está cerrado.
Una configuración/release diferente exige reconciliación/migración explícita;
no sustituye silenciosamente el manifiesto fijado al run.

## Límites de esta entrega

- Un único writer del scheduler por workspace mediante índice PostgreSQL.
  Esto no bloquea otros editores o procesos externos. Los snapshots y las
  relecturas detectan cambios; no equivalen a aislamiento OS del modelo frente
  a un usuario con la misma identidad Unix o con acceso a secretos del host.
- Snapshot de todos los archivos regulares salvo `.git`, máximo 256 MiB y
  20000 archivos. Los enlaces simbólicos y archivos especiales se rechazan.
  Repositorios con `.venv`, `node_modules` enlazados o árboles grandes pueden
  quedar bloqueados; necesitan un contrato de entradas/dependencias aisladas
  antes de anunciar compatibilidad con esos checks. No se omiten dependencias
  silenciosamente para obtener un resultado positivo.
- El Agent Plugin nativo no incluye el broker/scheduler del VSIX. No representa
  la misma frontera de ejecución que `@sdd` SDK. Su prueba GUI debe realizarse
  por separado; un test SDK no la sustituye.
- La separación de roles se ha comprobado en PostgreSQL desechable. En la
  instancia operativa requiere el paso administrativo arriba descrito. No se
  ha configurado una credencial de host ficticia ni simulado una decisión humana
  sobre proyectos reales.

## Evidencias y recuperación de instalación

La prueba real de dos tareas dependientes, workers Copilot distintos, checks y
candidato está en `test-results/sdd-scheduler-live-20261023.json`. La aprobación
inicial de esa prueba es sintética y pertenece a una BD `mcp_sdd_test_*`.
Las pruebas PostgreSQL incluyen concurrencia, caducidad, conflicto de entradas,
mutación de código y artefactos, recibos inmutables, aceptación idempotente y
archivo atómico. El test de ACL se ejecuta en un clúster desechable con roles.

El backup anterior a las migraciones 0019/0020 está fuera del workspace en
`~/.local/share/plugin-sdd-backups/backend-20261023/mcp_sdd-before-0019.dump`.
Las actualizaciones del Agent Plugin conservan copia de la carpeta instalada
en `~/.local/share/plugin-sdd-backups`. El VSIX conserva su identidad y VS Code
actualiza `local.plugin-sdd-v02` mediante su instalador habitual.

La GUI se comprobó con `@sdd` SDK (activación, cuatro agentes y delegación de
una consulta MCP de solo lectura) y con Agent Plugin nativo (health gate real).
Estas pruebas no registran decisiones humanas ni completan un cambio productivo.
La evidencia con roles separados está en
`test-results/sdd-scheduler-live-acl-20261023.json` del workspace de desarrollo.
Para generar snapshots finales de runs, activa el mismo harness sin cambios:
la UI y el puente rechazan un digest de configuración o workspace distinto.

Un intento fallido de reanudación conserva el manifiesto de la conversación
anterior: repetir la petición no puede atribuirle la configuración nueva.

## Canvas SDD

La vista **Flujo SDD** abre el Canvas SDD del proyecto y cambio seleccionados.
Consulta [Canvas SDD](CANVAS_SDD.md) para navegación, seguridad y validación.


## Preparación independiente de pruebas (0.0.53)

Tras verificar catálogo y tareas, el host reserva preparación por tarea y abre
una sesión agent-test distinta del implementador. La herramienta privada
sdd_write_test_artifact recibe solo revisión y contenido; el host fija la ruta
tests/sdd/<task_id>/<generation>/test_<revision>.py. No concede shell ni edición
de producto. La reserva se renueva y no se reutilizan resultados caducados.

El primer runner admite Python unittest con biblioteca estándar, ejecutado en
Bubblewrap sin red sobre snapshot de solo lectura. Un fallo funcional inicial
puede preparar la tarea; cero tests, skips y errores de infraestructura/carga no.
Las pruebas se repiten después de cada implementación y sobre el conjunto final.
El backend exige las revisiones preparadas antes de reservar y al cerrar.
Los tests Python de integración final se preparan antes de implementar y se
verifican obligatoriamente tras completar todas las tareas. No participan en
el cierre individual. Las revisiones por agente se bloquean con
TEST_RUNNER_MODE_NOT_AVAILABLE hasta disponer de su runner específico.
El catálogo script distingue python_unittest y playwright_html. Playwright se
limita al HTML estático local descrito abajo, con capacidad y dependencias
fijadas por el host. No acredita servidores web ni computer-use.


## Runner de HTML estático (0.0.63)

El catálogo script admite runner=playwright_html; el host reserva un manifest JSON
por revisión, con version=1, target HTML relativo y assertions de título exacto,
texto contenido en body, visibilidad CSS o conteo CSS. No admite JavaScript de
test arbitrario ni servidores, red exterior o recursos externos. Python conserva
runner=python_unittest o runner omitido.

Configure pluginSddV02.harness.playwrightHtml únicamente en ajustes de usuario: 
Node 22, paquetes playwright/playwright-core de la misma versión y Chromium con
sus recursos, fijados por rutas, versiones y hashes. chromiumSha256 es el hash
del árbol del directorio del binario chrome. El runtime debe estar fuera del
workspace de producto; se comprueba antes y después de cada check. Ningún agente
puede elegir binarios, mounts o red. Bubblewrap expone solo esos recursos y las
salidas autorizadas en lectura, sin HOME del usuario ni credenciales.

La preparación ejecuta los casos antes de implementar. HTML ausente o assertions
incumplidas son rojo funcional; manifest inválido, capacidad ausente o error de
infraestructura bloquean. Los tests se repiten al cerrar tareas y al final, con
las mismas revisiones, hashes y snapshot. agent_review sigue bloqueado.
