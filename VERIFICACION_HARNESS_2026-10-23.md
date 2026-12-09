# Verificación y estado del harness SDD

Fecha: 23 de octubre de 2026.
Instalado: extensión `local.plugin-sdd-v02` **0.0.36**, Agent Plugin
`plugin-sdd-v02` **0.0.25**, backend editable `mcp-sdd` **0.1.2**.
Esquema operativo: **20261023_0020**. No se ha actualizado Copilot SDK 1.0.14.

## Trabajo realizado

| Pendiente anterior | Resultado |
| --- | --- |
| Preflight y BD | Runtime y esquema verificados. Migraciones aplicadas tras backup. La separación de roles productivos sigue bloqueada por permisos administrativos. |
| Recorrido real con Copilot | Dos tareas dependientes, workers en sesiones distintas, código/README creados, checks reales y candidato final. Repetido con roles MCP/host separados en PostgreSQL desechable. |
| Reserva atómica | Run durable por cambio, owner, vencimiento de 120 s, fence creciente y exclusión de writers por workspace. Versiones y entradas se verifican antes del cierre. |
| Continuidad del host | Scheduler secuencial, renovación cada 30 s, cancelación, bloqueo ante fallo y reconciliación explícita tras interrupción. Cursor/eventos persisten en PostgreSQL. |
| Checks y candidato | Snapshots de archivos, recibos en BD reservados al host, triggers de inmutabilidad, grafo canónico/digests y aceptación/archivo en una transacción. Revisión final rechaza otra configuración/workspace. |
| Paquetes e instalación | VSIX/ZIP generados y verificados, instalados con identidad existente y backups. Backend actualizado en su venv. |
| GUI | Agent Plugin nativo: health gate real saludable. `@sdd` SDK: activación de 4 agentes/1 skill/68 tools y delegación de lectura. Se comprobó rechazo de una conversación anterior tras cambiar la configuración. |

La recuperación es durable **al reanudar**: no se instala un daemon que siga
consumiendo modelos cuando se cierra VS Code. Una reserva vencida no se repite
silenciosamente. La tarea interrumpida queda bloqueada para revisión; no se
reinicia código potencialmente aplicado. Las tareas `done` no se reabren.

## Comprobaciones

- TypeScript: typecheck y compilación correctos.
- Extensión, Node 22.23.3: **140 correctos, 3 omitidos, 0 fallos**.
- Backend con PostgreSQL desechable: **240 correctos, 1 omitido, 0 fallos**.
- ACL PostgreSQL, en clúster independiente con privilegios administrativos:
  **1 correcto**. Cubre denegación de escrituras MCP en eventos humanos,
  reservas, recibos y candidatos. El caso omitido de la suite general es este
  test bajo el usuario operativo sin CREATEROLE; se ejecutó aparte con éxito.
- Casos de integración: dos adquirentes concurrentes, caducidad y fencing,
  dependencias, falta de recibos, cambio de plan, cambio de código/requisitos,
  configuración obsoleta, evidencia inmutable y aceptación idempotente.
- VSIX: integridad y carga de MCP SDK 1.31.0, Copilot SDK 1.0.14 y sql.js 1.14.2.
- GUI: `PROJECT_NOT_FOUND` se solicitó deliberadamente para un proyecto ficticio;
  confirma la consulta real sin crear artefactos ni decisiones humanas productivas.

La prueba real encontró y corrigió dos problemas de capacidades: los modelos
que seleccionan `apply_patch` necesitan esa herramienta en la allowlist además
de `create`/`edit`; Electron puede omitir glibc en `process.report`, haciendo que
el SDK elija musl. El host selecciona ahora el ejecutable empaquetado mediante
`RuntimeConnection.forStdio`, tras comprobar la libc del sistema operativo.
No depende de APIs privadas del SDK para arrancarlo.
La prueba de reanudación también motivó una corrección: un error conserva el
manifiesto anterior, de modo que repetirlo no pueda reasignar a una sesión vieja
la configuración nueva. Un test de regresión ejercita dos intentos consecutivos.

## Evidencias locales

En `plugin_sdd_v02-main/test-results/`:

- `sdd-scheduler-live-20261023.json`: primer recorrido de dos tareas.
- `sdd-scheduler-live-acl-20261023.json`: recorrido con roles separados,
  IDs de sesiones, llamadas MCP, estados, recibos y candidato.
- `sdd-native-health-20261023.png`: lectura real desde Agent Plugin nativo.
- `sdd-sdk-delegation-20261023.png`: consulta delegada desde `@sdd`.
- `sdd-sdk-final35-activation-20261023.png`: comprobación de activación previa.
- `sdd-sdk-final36-delegation-20261023.png`: chat nuevo, paquete final 0.0.36,
  delegación real y resultado esperado de la consulta.
- `sdd-stale-session-rejected-20261023.png`: conversación antigua rechazada.
- `production-host-access-20261023.json`: bloqueo real del rol operativo compartido.

Las aprobaciones sintéticas pertenecen exclusivamente a bases `mcp_sdd_test_*`.
El clúster temporal de ACL se detuvo al terminar; sus datos quedan en
`/tmp/sdd-pg-harness-20261023`. No se automatizó ninguna decisión humana sobre
proyectos productivos. Las ventanas originales del usuario no se recargaron;
se usó una ventana de prueba separada.

## Único bloqueo administrativo y configuración por proyecto

El usuario PostgreSQL operativo `pedro` no tiene CREATEROLE. Faltan los roles
`mcp_sdd_mcp` y `mcp_sdd_host` en esa instancia; el scheduler rechaza una conexión
compartida, propietaria o elevada. Un administrador debe crearlos con los
atributos indicados en `plugin_sdd_v02-main/docs/OPERACION_HARNESS.md`.
El propietario puede aplicar después las ACL sin CREATEROLE. Hay que configurar
MCP con el rol MCP y guardar la conexión host en SecretStorage mediante el comando
correspondiente, sin introducir secretos en el chat.

Cada proyecto necesita sus checks de aceptación configurados como ajuste de
usuario. No se ha activado un probe trivial como sustituto de sus tests. El
coordinador expone `sdd_run_approved_tasks` cuando existen checks y conexión host;
también están disponibles los comandos de ejecución y reconciliación.

## Límites conservados

La exclusión de writers del scheduler no bloquea editores/procesos externos.
Los snapshots detectan cambios y rechazan symlinks/archivos especiales; abarcan
los archivos regulares salvo `.git`, con cuotas de 256 MiB/20000 archivos.
Árboles con `.venv`, `node_modules` enlazados o dependencias grandes pueden quedar
bloqueados y necesitan un contrato de entradas/dependencias más amplio.
No se acredita aislamiento OS entre agente y host con la misma identidad Unix,
ni cuotas completas de CPU/memoria/procesos. Los checks conservan aislamiento de
red, workspace de solo lectura, timeout, salida acotada y `/tmp` limitado.
El Agent Plugin nativo no incorpora el scheduler/broker privado del VSIX.

La prueba GUI es una comprobación de activación, herramientas y delegación;
no sustituye la aceptación humana de un cambio real. El aprovisionamiento
productivo y las garantías OS pendientes de la arquitectura original no se
marcan como completados.

Backup previo a las migraciones:
`~/.local/share/plugin-sdd-backups/backend-20261023/mcp_sdd-before-0019.dump`.
Backups de Agent Plugin en `~/.local/share/plugin-sdd-backups/`.
