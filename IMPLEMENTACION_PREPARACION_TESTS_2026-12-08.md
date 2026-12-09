# Preparación y ejecución independiente de pruebas

Continuación del catálogo validado el 8 de diciembre. Versión de esta entrega:
plugin 0.0.55, Agent Plugin 0.0.39, backend 0.1.8 y esquema 0024.
Las versiones 0.0.53 y 0.0.54 se conservan como ciclos de diagnóstico.

## Comportamiento implementado

El host reserva preparación por tarea sin reservar implementación. Cada intento
conserva generación, propietario, lease, workspace, configuración y digest de las
revisiones del catálogo. La reserva se renueva; una respuesta tardía no puede
sellar otra generación. Una reserva caducada exige reconciliación explícita. Los
intentos terminales y sus evidencias son inmutables en PostgreSQL.

Una sesión independiente de agent-test entrega archivos Python unittest mediante
sdd_write_test_artifact. No recibe rutas de escritura ni comandos elegibles:
el host fija tests/sdd/<task_id>/<generation>/test_<revision>.py. La sesión solo
tiene lecturas y entrega de contenido; no dispone de shell, edición de producto,
delegación o escritura del catálogo. Las operaciones de escritura y lectura de
artefactos usan descriptores de directorio y no siguen symlinks.

El host ejecuta primero los tests en Bubblewrap, con workspace congelado de solo
lectura, sin red ni credenciales. Un fallo de aserción funcional inicial permite
preparación; también la permite un verde que comprueba comportamiento existente.
Cero tests, skips, expected failures, errores de carga/sintaxis, timeout y errores
de infraestructura bloquean la preparación. El sellado vincula cada revisión a
su archivo/hash y al recibo de ejecución inicial observado por el host.

ExecutionService.acquire exige preparación vigente, incluso si se evita la UI.
Al cerrar comprueba nuevamente catálogo, configuración, hashes y recibos de todas
las revisiones preparadas. El scheduler ejecuta los tests después de implementar
cada tarea y repite todos sobre el código final antes de generar un candidato.
El candidato incorpora catálogo, historial de revisiones, reservas y evidencias.
Una pasada final nueva invalida la aceptación del resultado anterior hasta que
se complete satisfactoriamente; cambios posteriores impiden la aceptación.

## Alcance del primer runner

Python unittest con biblioteca estándar, sobre Linux con Bubblewrap. Sigue la
política secuencial existente. El contenido de los tests pertenece al agente;
la ejecución, clasificación, hashes y cierre pertenecen al host. No se registra
ninguna aprobación humana adicional para los tests o las tareas.

Playwright, revisiones agent_review y tests de integración de etapa final aún
requieren runners específicos. agent_review y etapa final se bloquean con
TEST_RUNNER_MODE_NOT_AVAILABLE. El catálogo no tipa todavía el framework de los
casos script: este incremento solo habilita autoría y ejecución Python unittest,
y no acredita preparación ni verificación Playwright. Antes de habilitar casos
web generales se debe incorporar su contrato de runner y capacidad explícita. La suficiencia semántica de assertions continúa
requiriendo revisión técnica: ni el conteo ni un hash demuestran por sí solos que
un test compruebe correctamente el requisito.

## Validación

- Backend: 289 pruebas superadas en PostgreSQL desechable.
- Plugin: 198 pruebas superadas y tres omitidas.
- Incluye concurrencia de reserva, pérdida de lease, resultados tardíos,
  reconciliación, replay de sellado, inmutabilidad, obsolescencia y manipulación.
- Incluye ejecución real aislada de un test rojo y rechazo de cero tests.
- Migración aditiva 0024 aplicada con pg_dump previo; ACL: MCP solo lee las tablas
  de preparación y no puede sellar ni otorgar preparación.

La validación GUI del nuevo requisito GUI-PREP-20261208-007 está en curso. Este
apartado no acredita aún su resultado integral. Las pruebas de servicio y runner
anteriores no sustituyen esa comprobación mediante agentes reales.

Evidencias: plugin_sdd_v02-main/test-results/test-preparation-gui-20261208/.

## Bucle de GUI observado

GUI-PREP-20261208-007 creó una spec, un plan, dos tareas y cinco tests.
Dos tests se declararon agent_review para alcance/imports; el motivo de no
existir aún implementación no justificaba abandonar la automatización.
Se bloqueó antes de crear reservas o ejecutar tareas. Se conserva el catálogo
original como evidencia del hallazgo GUI-12.

La versión instalada 0.0.54 / Agent Plugin 0.0.38 corrige las instrucciones;
regresión del plugin: 198 superadas y tres omitidas. También corrige clasificación
de subTest y fija digest del runner en la configuración; relanzamiento manual
reconcilia preparación caducada usando la autoridad del backend.
Se ha iniciado GUI-PREP-20261208-008 desde otra conversación y requisito.
Su resultado se añadirá cuando termine, sin presentar el ciclo 007 como éxito.


GUI-PREP-20261208-008 añadió un caso final para un gate de preparación del
harness, después de registrar sus dos casos script/task. Se interrumpió ese
intento al detectar el caso persistido: cero preparaciones, runs y recibos.
El hallazgo GUI-13 añade política task_tests_only de spec, aplicada por backend
y verificación del catálogo. La versión 0.0.55 también registra author_session_id
observado por el host en cada certificado de preparación.
El nuevo ciclo GUI-PREP-20261208-009 está iniciado desde otra conversación y
requisito. Su resultado integral sigue pendiente de comprobación.


Actualización del 9 de diciembre: preparación ejecutable Python y flujo completo
contrastados en GUI-PREP-20261209-010 y GUI-PREP-20261209-011. Versión final
instalada 0.0.57 / Agent Plugin 0.0.41 / backend 0.1.8 / esquema 0024.
Estado actual, evidencias y límites en
[VALIDACION_PREPARACION_TESTS_2026-12-09.md](VALIDACION_PREPARACION_TESTS_2026-12-09.md).
Esta actualización sustituye las notas anteriores que dejaban archivos y runner
Python pendientes; otros runners y la UI detallada siguen como trabajo posterior.
