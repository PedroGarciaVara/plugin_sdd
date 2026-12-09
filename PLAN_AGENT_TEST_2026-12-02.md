# Plan de implementación: pruebas previas e independientes

Fecha: 2 de diciembre de 2026. Estado: catálogo y generación automática por agent-test implementados e instalados; esquema operativo 0023. En validación iterativa mediante GUI. Archivos de prueba, preparación del runner y ejecución con esos tests siguen pendientes.

## Objetivo y flujo

Tras validar la spec y verificar su plan de tareas, el harness prepara automáticamente las pruebas mediante `agent-test`. Solo después permite implementar. Se mantienen los estados visibles de las tareas y la aceptación humana final del cambio; no se introduce una aprobación humana de pruebas.

Flujo: spec aprobada → plan verificado → catálogo de pruebas → scripts/procedimientos preparados → comprobación inicial → implementación por `execute-agent` → comprobaciones del host y verificaciones de `agent-test` → validación de tarea.

Prioridad: scripts ejecutables para funciones, integración, flujos y Playwright. La modalidad `agent_review` exige justificar por qué no es viable automatizar y definir pasos, resultado esperado y evidencias obligatorias. Puede cubrir arquitectura, módulos o computer-use. El juicio del agente se identifica explícitamente; el host verifica procedencia, integridad y vigencia, sin presentarlo como ejecución determinista.

## Base comprobada

- Backend: `src/mcp_sdd/execution.py` reserva y cierra tareas; `db/models/execution.py` conserva runs, fencing, recibos y candidatos finales.
- Ya existen `VerificationReport`, `Evidence`, `Finding` y pasos de verificación. Se reutilizan sus relaciones y se evita duplicar resultados finales.
- Plugin: `executionScheduler.ts` implementa un worker por tarea y checks del host; `executionConfiguration.ts` selecciona checks y delimita salidas; `sddSessionController.ts` crea sesiones de `execute-agent`.
- La ejecución actual es secuencial. Este incremento conserva esa política; la concurrencia requerirá aislamiento de workspaces y queda fuera de su alcance.

## Contratos e invariantes

1. Cada caso tiene ID estable, clave idempotente, revisión inmutable, tarea principal, spec/revisión y criterios de aceptación vinculados. Se admiten tareas adicionales para integración, dentro del mismo proyecto/cambio.
2. Ninguna reserva de implementación se concede sin preparación vigente. La barrera se aplica en el backend, además de la UI y el scheduler.
3. La preparación fija versiones/digests de spec, contrato de tarea, catálogo, archivos de pruebas y configuración del runner. Los cambios de estado de tarea no invalidan por sí mismos su contrato.
4. El host autoriza ejecutables, argumentos, directorio y entorno. Un comando propuesto por un agente no se ejecuta por estar registrado en MCP.
5. `agent-test` escribe únicamente artefactos de prueba autorizados. `execute-agent` no puede modificar pruebas, fixtures protegidas, runner ni evidencias. La separación debe abarcar herramientas de terminal y procesos, además de edición de archivos; se verifican hashes antes y después.
6. La ejecución inicial distingue fallo funcional esperado por implementación ausente, fallo de infraestructura e inconcluso. Una prueba verde inicial es válida si demuestra comportamiento ya existente; no se exige un fallo artificial. Cero pruebas descubiertas nunca acredita preparación.
7. El catálogo debe cubrir criterios de aceptación y casos negativos relevantes. La viabilidad de automatización y la suficiencia de cobertura incluyen juicio técnico registrado, no una garantía mecánica de calidad.
8. Toda ejecución queda vinculada al intento/fence, snapshot del código y revisión exacta de pruebas. Cambios durante una revisión impiden cerrar la tarea con ese resultado.
9. Solo el host acredita preparación y cierra tareas. Los agentes pueden proponer definiciones y entregar artefactos/resultados; no fabrican recibos confiables ni elevan estados por MCP.
10. Reservas de preparación independientes, renovación, caducidad y reconciliación evitan duplicados y resultados tardíos. No se mantiene una reserva de implementación mientras se generan tests.

## Modelo propuesto

Los nombres son propuestas; se fijarán con la migración y el contrato API de la fase 1.

| Registro | Contenido mínimo |
| --- | --- |
| Caso de prueba y revisiones | `test_id`, clave estable, proyecto/cambio, tarea principal, spec/revisión, criterio, descripción, modalidad, obligatoriedad, precondiciones, entradas, resultado esperado, procedimiento y justificación de modalidad por agente |
| Relaciones de cobertura | Caso/revisión, criterios de aceptación identificables y tareas adicionales; integridad de scope |
| Artefactos | Caso/revisión, ruta relativa, hash, tipo, sesión/autorización de autoría; archivos compartidos y relación muchos a muchos |
| Preparación por tarea | Estado, generación, contrato fijado, owner/lease/fence, catálogo vigente, ejecución inicial y motivo de bloqueo |
| Resultado por caso | Intento, caso/revisión, artefactos, snapshot, configuración, inicio/fin, resultado, salida/evidencias y origen `host_script` o `agent_review` |

Estados de preparación: `pending`, `generating`, `prepared`, `blocked`, `obsolete`. Resultados: `passed`, `failed`, `error`, `inconclusive`. Los resultados son históricos y no se sobrescriben. Una revisión nueva conserva el mismo `test_id` y aumenta su versión. Retirar una prueba obligatoria requiere motivo y nueva evaluación de cobertura.

## Tareas de implementación y criterios de cierre

| ID | Entrega concreta | Depende de | Validación de cierre |
| --- | --- | --- | --- |
| AT-01 | Fijar contratos, referencias a criterios y mapeo con pasos/reportes/evidencias existentes | — | Ejemplos completos de script, revisión e integración; reglas de invalidación y ACL documentadas |
| AT-02 | Migración aditiva, modelos y repositorios del catálogo, revisiones y cobertura | AT-01 | PostgreSQL desechable: integridad de scope, unicidad, concurrencia, historial y migración desde esquema actual |
| AT-03 | Servicios y herramientas MCP para proponer/listar casos y registrar artefactos | AT-02 | Idempotencia, versiones esperadas, roles y rechazo de referencias cruzadas; MCP no concede preparación ni aprobación |
| AT-04 | Preparación privada del host con reservas, lease/fence, reanudación e invalidación | AT-03 | Reintentos sin duplicados, rechazo de resultados caducados y recuperación tras caída |
| AT-05 | Definición empaquetada de `agent-test`, sesiones SDK y política de permisos | AT-03 | Worker real crea tests en directorio autorizado; edición de implementación/runner y escape por terminal rechazados |
| AT-06 | Integración del catálogo con runner y broker: descubrimiento, ejecución inicial y hashes | AT-04, AT-05 | Casos funcionales rojos, verdes existentes, cero tests, sintaxis/importación, timeout y manipulación diferenciados |
| AT-07 | Barrera en `ExecutionService.acquire`, scheduler y relanzamiento manual | AT-06 | No hay sesión de implementación ni reserva sin preparación vigente; relanzar continúa la fase pendiente |
| AT-08 | Verificaciones posteriores por `agent-test` y cierre unificado por el host | AT-07 | Script fallido, revisión fallida/inconclusa o evidencia ausente impiden `done`; todas las obligatorias aprobadas permiten cierre |
| AT-09 | Invalidación por cambios y composición del candidato final | AT-08 | Cambio de spec, contrato, test, runner o código afectado exige nueva comprobación; candidato incluye cobertura y resultados vigentes |
| AT-10 | Canvas y sesiones: listado de tests, preparación, evidencias y bloqueos | AT-07, AT-08 | Navegación tarea → test → ejecución → evidencia; clics repetidos y mensajes manipulados no alteran scope |
| AT-11 | Compatibilidad y documentación de configuración/migración | AT-09, AT-10 | Checks actuales importados o vinculados con procedencia; pendientes sin catálogo bloqueadas explícitamente; históricos no reciben aprobaciones sintéticas |
| AT-12 | Prueba integral real, empaquetado y verificación de instalación | AT-11 | Flujo GUI y agentes reales con evidencias, regresión y salud del runtime instalado |

AT-05 puede desarrollarse tras AT-03 mientras se construye AT-04, sin cambiar la política secuencial del harness. Las tareas anteriores son unidades de entrega: si una resulta demasiado amplia, se descompone antes de implementarla conservando sus dependencias y criterios.

## Casos especiales

- Tests de integración que necesitan varias tareas: el catálogo declara cuándo pueden ejecutarse. Cada tarea conserva comprobaciones previas propias; las comprobaciones conjuntas son obligatorias antes del cierre final. No se crean dependencias circulares exigiendo a la primera tarea un producto todavía no implementado por la segunda.
- Computer-use: preparación previa del procedimiento y entorno; ejecución posterior sobre una instancia identificada, con capturas/acciones y versión de aplicación verificable. Si no puede acreditarse esa versión, resultado inconcluso.
- Modificar pruebas para corregirlas requiere sesión de preparación nueva y nueva revisión. Un fallo de implementación no autoriza a debilitar expectativas. El historial conserva ambas versiones y motivos.
- Tareas ya validadas: se conserva su evidencia histórica. Si afecta al cambio vigente una modificación posterior, se registra obsolescencia y se exige revalidación; no se reescribe el resultado pasado.
- No se asume que los permisos de edición bloquean comandos de shell. La fase AT-05 debe demostrar aislamiento efectivo antes de habilitar workers con terminal.

## Validación integral prevista

1. BD y workspace desechables: aprobación de spec → dos tareas → catálogo y tests creados por `agent-test` → implementación en sesiones separadas → recibos y cierre.
2. En la GUI real, crear un requisito de prueba y realizar únicamente las aprobaciones humanas previstas. Los agentes generan plan, pruebas y código; Codex observa sin suplir sus artefactos.
3. Caso Playwright con servidor y versión identificados, resultado persistido y artefactos de ejecución.
4. Caso de revisión arquitectónica o computer-use justificado, incluyendo resultado inconcluso y evidencia faltante.
5. Repetir relanzamiento, interrumpir preparación, simular reserva caducada y cambiar una prueba/spec. Verificar ausencia de duplicados y bloqueo de evidencias obsoletas.
6. Intentar que `execute-agent` modifique tests o runner por edición y terminal. Ningún intento puede producir un cierre válido.
7. Ejecutar regresión de ambos repositorios, checks de tipos/lint pertinentes, migración y ACL; empaquetar y comprobar runtime instalado.

## Orden de ejecución

Primer incremento: AT-01 a AT-04, con pruebas contractuales y PostgreSQL desechable. Segundo: AT-05 a AT-08, habilitando el flujo completo bajo barrera obligatoria. Tercero: AT-09 a AT-12, trazabilidad final, UI y validación real.

Este documento inicia el plan técnico. No registra requisitos/specs como aprobados en la base operativa ni acredita funcionalidades todavía no implementadas.

## Avance del primer incremento

Implementados el catálogo por tarea con IDs estables, revisiones inmutables, idempotencia, control de concurrencia, referencias de scope, fijación de spec/contrato y modalidades script/revisión justificada. Disponibles en fuente `propose_task_test` y `list_task_tests`. Esto cubre parte de AT-01 a AT-03; faltan relaciones completas de cobertura de spec y artefactos de tests. AT-04 y posteriores siguen pendientes.

Validación: 263 pruebas del backend superadas, incluidas ocho nuevas; Ruff correcto; instalación de esquema desde cero y downgrade/upgrade de 0023 comprobados en BD desechable. Se corrigió el DDL histórico de 0019, que importaba el modelo actual y duplicaba `snapshot_paths` al ejecutar 0022 desde cero.

Contrato y límites documentados en `mcp_sdd/docs/TEST_CATALOG_CONTRACT.md`. Evidencias en `mcp_sdd/docs/evidence/agent-test-20261202/`. El harness todavía no usa este catálogo para preparar ni bloquear implementaciones; no se ha probado aún el flujo integral nuevo en GUI.

## Continuación con validación real

Se incorporó agent-test (sin permisos de edición de producto), generación del
catálogo tras verificar el plan y verificación privada de cobertura por el host.
Se añadieron etapas task/final, controles de cardinalidad y rutas de salida,
clases de entrada concretas desde la spec y sesiones de fase con scope MCP
vinculado por el host. El controlador impide iniciar/relanzar implementación
mientras el catálogo no tenga preparación ejecutable verificada.

Los fallos de los ciclos GUI y sus correcciones se registran en
CONTRATO_BUCLES_AGENT_TEST_2026-12-02.md. Estado de entrega y límites en
IMPLEMENTACION_AGENT_TEST_2026-12-02.md. Estas comprobaciones no acreditan todavía
AT-04 completo, autoría de archivos de AT-05/06, barrera de reservas del backend
de AT-07, verificaciones posteriores ni cierre integral con los nuevos tests.


Actualización del 8 de diciembre: versiones instaladas 0.0.52 / Agent Plugin
0.0.36 / backend 0.1.6. Evidencia y límites actuales en
[VALIDACION_AGENT_TEST_2026-12-08.md](VALIDACION_AGENT_TEST_2026-12-08.md).
El catálogo está validado; la creación y ejecución de archivos de prueba sigue
pendiente. La última repetición conserva cuatro tests y añade una revisión de
cobertura, sin iniciar implementación.

## Preparación ejecutable: siguiente incremento (8 de diciembre)

Backend 0.1.7 y esquema 0024 incorporan reservas por tarea, generación/lease,
reconciliación y certificados inmutables de artefactos/resultados iniciales.
El harness incorpora autoría por una herramienta privada de contenido y runner
Python unittest con Bubblewrap. ExecutionService.acquire y finish exigen la
preparación; el candidato incorpora catálogo y evidencias y exige pasada final.
Esto avanza AT-04 a AT-09 para scripts Python. No acredita todavía todos los
runners de AT-06/08 ni Playwright, agent_review, integración final o la UI de
navegación completa AT-10. Los modos sin runner se bloquean explícitamente.

La prueba GUI-007 generó dos agent_review evitables para alcance/imports y se
bloqueó antes de reservar implementación. Se conserva sin modificar sus artefactos.
La versión 0.0.54 corrige las instrucciones y el tratamiento de subTest y añade
recuperación manual de preparación caducada. Se inicia GUI-008 desde un nuevo
requisito y sesión. Estado detallado en
[IMPLEMENTACION_PREPARACION_TESTS_2026-12-08.md](IMPLEMENTACION_PREPARACION_TESTS_2026-12-08.md).


Actualización del 9 de diciembre: preparación ejecutable Python y flujo completo
contrastados en GUI-PREP-20261209-010 y GUI-PREP-20261209-011. Versión final
instalada 0.0.57 / Agent Plugin 0.0.41 / backend 0.1.8 / esquema 0024.
Estado actual, evidencias y límites en
[VALIDACION_PREPARACION_TESTS_2026-12-09.md](VALIDACION_PREPARACION_TESTS_2026-12-09.md).
Esta actualización sustituye las notas anteriores que dejaban archivos y runner
Python pendientes; otros runners y la UI detallada siguen como trabajo posterior.

## Incremento de runner de integración · 9 de diciembre de 2026

Añadido soporte para pruebas Python `execution_stage=final`, preparadas y selladas
antes de implementar, con salidas de tareas relacionadas dentro del snapshot.
El cierre individual exige únicamente sus pruebas de tarea; la comprobación final
exige también todas las de integración. Pruebas automatizadas cubren fallo final,
relanzamiento sin reimplementar y rechazo de recibos finales incompletos.
Playwright y revisión por agente permanecen pendientes; este incremento no los
acredita. Evidencia y validación GUI en `VALIDACION_RUNNERS_2026-12-09.md`.

El contrato admite expected_final_test_count: conteo exacto por spec de casos
finales obligatorios. Los bucles 012–014 detectaron pérdida de cardinalidad,
interpretación de una regla condicional como política y pérdida del criterio
conjunto al planificar. Se registran en el contrato y el informe de runners;
ninguno se presenta como ejecución integral aprobada. Se añade verificación
backend del conteo y política canónica booleana transmitida por el host.

Incremento HTML estático entregado: runner playwright_html, manifest declarativo,
Node/Playwright/Chromium fijados por el host, aislamiento y certificados por revisión.
Validación de desarrollo con browser real y regresión; informe
VALIDACION_PLAYWRIGHT_2026-12-09.md. Pendientes: GUI integral con agentes (cuota),
servidores web y runner de revisión por agente/computer-use.
