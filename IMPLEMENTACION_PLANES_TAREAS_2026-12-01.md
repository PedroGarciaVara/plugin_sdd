# Planificación automática y ciclo de tareas

Fecha: 1 de diciembre de 2026. Instalado: VSIX **0.0.44**, Agent Plugin
**0.0.28**, backend **0.1.3**, esquema **20261201_0021**.

## Comportamiento entregado

La acción del Canvas sobre una spec verifica su versión y aplica la validación
automática del backend. Para una spec ya aprobada aparece **Crear o continuar
plan y tareas**. La generación de specs posterior a la aprobación humana de
requisitos continúa por el mismo flujo para todas sus specs verificadas.

El coordinador delega realmente en `sdd-task-plan`. Se crea/reutiliza un plan
vigente por spec; sus tareas deben tener objetivo, entradas, salidas, checks,
trazabilidad y dependencias sin ciclos. El host verifica los artefactos en BD,
fija el digest de la spec al plan y solo entonces inicia el scheduler. Repetir
la acción reutiliza los IDs existentes. Cada intento exige evidencia nueva de
delegación; no reutiliza el estado de actividad de un intento anterior.

La ejecución es **secuencial**, con una sesión `execute-agent` distinta por tarea,
respetando dependencias. Se conservan reservas, fencing, renovación, recuperación
y checks aislados del host. No hay un gate humano por plan ni por tarea.
La aceptación final del cambio sigue siendo humana.

| Estado visible | Persistencia compatible |
| --- | --- |
| No iniciada | `draft`, `ready`; `blocked` conserva el bloqueo técnico explicado en sesiones |
| En curso | `in_progress` |
| Pendiente validación | `pending_validation`, persistido antes de correr checks |
| Validada | `done`, únicamente por checks del host |
| test NO OK | `test_failed`, con recibo del check fallido |
| Rechazada | `rejected`, con motivo de que ya no es necesaria |

Una tarea rechazada no habilita a sus consumidoras. Un fallo de infraestructura,
una cancelación o una reserva caducada no se presenta como rechazo ni inventa un
resultado de tests. Los agentes no pueden validar tareas por MCP. Los bloqueos
conservan planes/tareas y quedan visibles en Sesiones de agentes.

El Canvas muestra los seis estados en lista y tablero. La acción de rechazo
recupera la versión canónica y solicita el motivo. Durante la acción de
planificación/ejecución actualiza las tareas de la spec seleccionada.

## Validación realizada

- TypeScript: compilación y comprobación de tipos correctas.
- Plugin, Node 22: **174 pruebas correctas, 3 omitidas, 0 fallos**. Incluye la
  acción del Canvas, protección del scope, concurrencia de clics, estados,
  delegación observada, persistencia verificada y scheduler con checks reales.
- Backend, PostgreSQL desechable: **251 pruebas correctas, 0 fallos**. Incluye
  ACL, transacciones, reservas, versiones, rechazo con motivo, dependencias,
  checks fallidos, planes vacíos/cíclicos, cambio de spec y continuación de
  nuevas tareas sin repetir trabajo validado.
- Ruff de archivos de implementación y nuevas pruebas: correcto.
- Copilot real: dos delegaciones completadas en `sdd-task-plan`; el segundo
  intento conservó los mismos IDs de plan/tareas. Dos tareas dependientes,
  workers en sesiones distintas, edición real de `arithmetic.py`/`README.md`,
  transición persistida a `pending_validation`, checks satisfactorios, dos
  recibos y candidato final. Roles MCP/host separados en una BD desechable.
- VSIX y ZIP generados. Verificador de VSIX: integridad y carga de MCP SDK,
  Copilot SDK y sql.js correctas. VSIX instalado mediante CLI; Agent Plugin
  actualizado en su ubicación local tras backup.
- Probe desde el **VSIX instalado**: runtime sano, PostgreSQL
  `verified_healthy`, **68 herramientas**, ninguna ausente y ningún bloqueo.

La prueba de Canvas es automatizada sobre su HTML real. No se acredita un
recorrido completo mediante computer use en la ventana de VS Code: la captura
del escritorio de esta sesión no estuvo disponible. La prueba Copilot real
acredita el runtime SDK, no la GUI ni el Agent Host nativo.

## Evidencias

- `plugin_sdd_v02-main/test-results/sdd-planning-live-20261201.json`
- `plugin_sdd_v02-main/test-results/sdd-planning-installed-health-20261201.json`
- `plugin_sdd_v02-main/test-results/sdd-planning-lifecycle-20261201.png`
- `plugin_sdd_v02-main/tests/realPlanningSmoke.cjs`
- `mcp_sdd/tests/seedPlanningFixture.py` y `tests/test_task_planning.py`

La BD desechable y workspace temporal son independientes de los operativos.
No se han creado aprobaciones humanas sintéticas, planes ni tareas en el cambio
operativo `plugin_sdd / TEST-NAV-001`: conserva 1 requisito, 1 spec, 0 planes y
0 tareas. El botón permite iniciar su planificación expresamente al usar la
nueva versión; no se ha convertido el requisito de prueba manual en una
implementación ficticia durante esta validación.

## Instalación y operación

Se aplicó la migración con el propietario tras generar
`~/.local/share/plugin-sdd-backups/backend-20261201/mcp_sdd-before-0021.dump`.
Se reaplicaron permisos para los roles MCP/host y se reinstaló el backend editable
0.1.3. El Agent Plugin anterior se conserva en
`~/.local/share/plugin-sdd-backups/plugin-sdd-v02-before-0.0.28-20261201`.

Recarga VS Code para cargar 0.0.44. Abre Canvas SDD, selecciona una spec y pulsa
**Crear o continuar plan y tareas**. Consulta Sesiones de agentes. La ejecución
requiere conexión del host y checks de aceptación configurados por el usuario;
si faltan, se conserva la planificación y se informa el bloqueo concreto.
El scheduler privado pertenece al VSIX, no al Agent Plugin nativo.
