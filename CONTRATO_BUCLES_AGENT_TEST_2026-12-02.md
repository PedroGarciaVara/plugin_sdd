# Contrato de validación iterativa en GUI

Fecha: 2 de diciembre de 2026.

Cada ciclo abre una sesión nueva, expresa el mismo requisito funcional (hola mundo
y suma de dos enteros, una spec y exactamente dos tareas independientes) y realiza
las validaciones humanas previstas. Los agentes persisten requisito, spec, plan,
tareas y tests; el observador no introduce esos artefactos por SQL ni herramientas
MCP para suplir un fallo del agente. Se permite lectura de BD/logs para contrastar
lo visible, sin presentar razonamiento interno de agentes como evidencia.

El cambio y sus rutas se identifican por ciclo para no reutilizar resultados de
una sesión anterior. Las capturas, IDs, estados, versiones y eventos de delegación
real acreditan el recorrido. Repetir una acción sobre el mismo cambio debe
conservar IDs y no duplicar tareas/tests.

## Condiciones del catálogo

- Plan vigente verificado contra la spec actual y número exacto de tareas solicitado.
- `agent-test` observado en ejecución real, distinto del ejecutor de implementación.
- Cada tarea tiene tests registrados en MCP, con ID, revisión, descripción,
  resultado esperado y cobertura literal de sus criterios de aceptación.
- Cobertura obligatoria completa y digests vigentes comprobados por el host.
- Scripts son la modalidad preferida. Una revisión por agente exige justificar
  por qué no es viable automatizar y definir pasos y evidencias.
- Un catálogo verificado no acredita archivos de prueba, preparación del runner,
  ejecuciones satisfactorias ni validación de implementación.

## Registro de problemas y bucles

| ID | Hallazgo | Corrección y comprobación |
| --- | --- | --- |
| BASE-01 | Las migraciones desde cero duplicaban snapshot_paths porque 0019 importaba el ORM actual | DDL histórico fijado; instalación desde cero validada en PostgreSQL desechable |
| BASE-02 | El catálogo existía solo como servicio MCP y no se solicitaba tras planificar | Añadidos agente independiente y paso del host posterior al plan, con verificación de persistencia/cobertura |

## Ciclo 1

Versión de extensión 0.0.46; Agent Plugin 0.0.30; esquema 0023. Ventana nueva
SDD-TEST-CATALOG-20261202; harness activado con cinco agentes y 70 tools MCP.
Requisito introducido por GUI para GUI-TESTS-20261202-001. Resultado: una spec aprobada, un plan aprobado, dos tareas independientes y
ocho tests persistidos (3 + 5), con delegación observada en agent-test. El host
verificó cobertura. La ejecución se bloqueó por faltar checks para las nuevas
claves de tarea. Se detectó el problema semántico GUI-01; este ciclo no acredita
un catálogo correcto para ejecución por tarea. No se acredita todavía el flujo completo de generación de archivos
ni ejecución de tests; esas fases continúan pendientes de implementación.

## Hallazgos del ciclo 1 y corrección para el ciclo 2

| ID | Hallazgo | Regla y comprobación requerida |
| --- | --- | --- |
| GUI-01 | Tests obligatorios de la primera tarea exigen que exista también el archivo de la segunda, pese a ser tareas independientes | Distinguir `execution_stage: task` de `final`. Los tests conjuntos declaran las tareas relacionadas y solo se exigen tras finalizar ambas. Ningún test de una tarea independiente exige que ya exista la salida de su hermana. |
| GUI-02 | La verificación de cobertura literal no detecta por sí sola el problema anterior | El contrato debe incluir etapa y relaciones; validar estructura en MCP y revisar casos reales en cada bucle. La suficiencia semántica no se afirma por contar tests. |
| GUI-03 | Tras crear el catálogo, el flujo intenta ejecutar aunque sus archivos siguen pendientes; la falta de checks lo detuvo en esta prueba | El intento de implementación debe detenerse explícitamente por preparación de tests pendiente, antes de consultar checks heredados. No atribuir el bloqueo a haber fallado un test. |

No se ejecutaron scripts ni se crearon archivos de producto en el ciclo 1. Los
catálogos y las capturas se conservan como evidencia del hallazgo, sin alterar
sus revisiones históricas.

## Preparación del ciclo 2

Versión 0.0.47 / Agent Plugin 0.0.31. Añadida etapa task/final, relaciones
obligatorias para tests finales, requisito de tests propios por tarea y barrera
explícita de preparación en el controlador (incluye el relanzamiento manual).
Regresión: 184 pruebas del plugin y 266 del backend superadas. La barrera de
reservas del backend y la generación de archivos siguen pendientes; este bucle
valida catálogo y planificación, no acredita implementación final de ese flujo.

## Hallazgos del ciclo 2 y corrección para el ciclo 3

Ciclo 2 detenido desde la GUI al comprobar cuatro tareas (dos catálogos y dos
implementaciones), en vez de las dos solicitadas. Sin tests ni runs de ejecución.

| ID | Hallazgo | Regla y comprobación requerida |
| --- | --- | --- |
| GUI-04 | El planificador convirtió la preparación por agent-test en dos tareas de producto adicionales y añadió dependencias | Solo los entregables de implementación generan tareas. La preparación de pruebas es una fase separada del harness; no agrega tareas ni dependencias entre entregables independientes. |
| GUI-05 | La cardinalidad pedida en el chat se diluyó en el requisito/spec | Conservarla expresamente y fijar `metadata_json.execution_contract.expected_task_count` en la spec. El verificador rechaza cantidades distintas cuando existe ese contrato estructurado. |
| GUI-06 | Salidas de tareas solo descriptivas sin `path` pasaban la verificación del plan | Cada salida de implementación necesita ruta relativa concreta, normalizada y dentro del workspace; se rechaza el plan antes de generar tests o reservar implementación. |

Se conservan los cuatro registros del ciclo fallido; no se borran ni se presentan
como un plan válido. Ciclo 3: versión 0.0.48 / Agent Plugin 0.0.32, requisito nuevo
y sesión nueva con las reglas corregidas.

Ciclo 3: backend actualizado a 0.1.5; regresión con 268 pruebas superadas,
184 del plugin y comprobaciones de rutas Windows/POSIX. La repetición de claves
idempotentes de revisiones anteriores a execution_stage conserva el registro
histórico. Esquema operativo 0023 sin migraciones adicionales para estos campos
JSON. Manifiestos de fuente, VSIX instalado y Agent Plugin nativo coincidentes.

Durante la revisión humana del requisito del ciclo 3 se solicitó explicitar
«una única spec», manteniendo exactamente dos tareas y los mismos IDs. El agente
actualizó el requisito a v2 y el diálogo del host aprobó esa versión después de
la relectura. Esta corrección no se sustituyó por SQL ni por una aprobación de
agente. La decisión demuestra el control de revisión/versiones previo a generar
la spec; el recuento final de specs se comprueba también contra la BD.

## Hallazgo del ciclo 3 y corrección para el ciclo 4

El ciclo 3 produjo una única spec con expected_task_count 2, exactamente dos
implementaciones con rutas correctas y sin dependencias, y cuatro tests task.
La barrera TEST_ARTIFACTS_NOT_PREPARED se observó en la GUI antes de reservar
implementación. No se crearon runs ni archivos de producto.

GUI-07: el catálogo de suma solo contemplaba 2+3 como caso válido. No detectaría
una implementación constante que devolviese 5 para cualquier par válido. Tampoco
comprobaba un no entero en la primera posición. La cobertura literal de los
criterios del plan era completa, pero los criterios habían perdido las clases
de entrada y fronteras solicitadas. Se exige concretarlas desde la spec y
conservarlas en tarea/catálogo: varios positivos, cero, negativos/signos mixtos,
magnitudes de más de 64 bits, aridad 0/1/3 y errores en ambos operandos.

Para el saludo sin entradas, no se inventa una obligación de rechazar argumentos:
las fronteras pertenecen al oráculo de salida exacta. La revisión de suficiencia
semántica sigue siendo necesaria; ni un conteo de tests ni una etiqueta de
cobertura acreditan por sí mismos la calidad de las pruebas.

Ciclo 4: versión 0.0.49 / Agent Plugin 0.0.33; misma funcionalidad en otra sesión.

## Hallazgo del ciclo 4 y corrección para el ciclo 5

La cuarta spec sí contiene clases de entrada concretas y contrato de dos tareas.
GUI-08: el coordinador copió incorrectamente un carácter del UUID del proyecto
(`...8099d9...` frente al UUID canónico `...8099d2...`) y lo transmitió al delegado.
Las llamadas por nombre permitieron al coordinador confirmar la spec, pero el
agente recibió nombre + UUID contradictorios y se detuvo con PROJECT_NOT_FOUND.
También usó el alias spec_id en vez de specification_id. No creó plan ni tareas.

La corrección se aplica en el host, no confiando solo en instrucciones al modelo:
las sesiones de fase usan el project_name seleccionado por el host y eliminan
UUID/ruta/Git redundantes en las llamadas MCP. Se conserva el scope de cambio/spec,
se rechazan cambios de proyecto/cambio/spec y no se permiten register_project ni
create_change en una fase que continúa un cambio existente. El alias de spec se
normaliza cuando no contradice el scope. Las políticas anteriores de denegación
se mantienen. Las sesiones de fase se crean nuevas, sin consumir la conversación
inicial no acotada. Los hooks se aplican también a las llamadas de delegados.

Ciclo 5: VSIX 0.0.50 / Agent Plugin 0.0.34. Regresión del plugin: 188 pruebas
superadas y tres omitidas, incluidas las reproducciones del UUID equivocado y
las denegaciones de scope. Backend sin cambios posteriores a las 268 pruebas.

## Continuación del 3 de diciembre: ciclo 5 y corrección para ciclo 6

GUI-09: el quinto ciclo se detuvo con runtime_schema_mismatch antes de crear la
spec. El esquema sí estaba en 0023. Se observaron 96 conexiones MCP frente al
límite de 100; el servidor creaba un motor/pool por herramienta sin cerrar sus
conexiones ociosas. El probe creaba otro motor y clasificaba cualquier error SQL
de la consulta de versión como discrepancia de esquema.

Corrección: los adaptadores stdio usan NullPool, cerrando físicamente la conexión
al finalizar cada llamada. Health libera motores propios; el probe comparte un
motor y lo cierra en finally. Solo la tabla de versión ausente o versiones
realmente distintas se presentan como discrepancia de esquema. Los otros errores
SQL se presentan como problema de salud de BD.

Regresión real: 30 llamadas sucesivas por el adaptador MCP dejan cero conexiones
con su identificador de prueba. Backend 0.1.6: 271 pruebas superadas en un clúster
PostgreSQL desechable nuevo. Las ventanas anteriores ya no estaban abiertas al
reanudar; se comprobó cero conexiones MCP y se preservó la ventana original.
Ciclo 6 usa una nueva sesión, requisito y rutas del 3 de diciembre.

## Validación de repetición del 8 de diciembre

En una ventana y sesión nuevas se volvió a validar desde Canvas la spec del
ciclo 6. Nuevas delegaciones reales sdd-task-plan y agent-test conservaron
exactamente requisito, spec, plan, tareas, definiciones/revisiones y digests;
comparación completa de snapshots sin diferencias. Se conservan una spec, un
plan, dos tareas independientes y cuatro tests parametrizados. El catálogo
incluye nueve pares válidos de enteros, tres aridades inválidas y un no entero
en cada posición. Las nueve expectativas numéricas se comprobaron por cálculo.

El botón Relanzar tareas pendientes se probó también: bloqueó explícitamente por
TEST_ARTIFACTS_NOT_PREPARED, sin crear runs ni modificar versiones/artefactos.
No se han creado todavía archivos de prueba ni se acredita implementación final.

GUI-10: al terminar una operación, Canvas mantenía el banner «Planificación o
ejecución en curso» pese a cero sesiones activas. La versión 0.0.52 limpia ese
banner al recibir planning.active=false y conserva los resultados posteriores
explícitos. Se añadió regresión sobre el HTML real con Playwright.

Regresión nueva del 8 de diciembre: backend 271 pruebas en PostgreSQL desechable
nuevo; plugin 189 pruebas superadas y tres omitidas. Evidencias y comparaciones
en test-results/agent-test-gui-20261208 del plugin.


Cierre de GUI-10 en la instalación 0.0.52: cero sesiones activas y banner
transitorio eliminado, comprobado en Canvas. El host confirma catálogo válido
y mantiene TEST_ARTIFACTS_NOT_PREPARED. La última delegación añadió una revisión
del test de sumas válidas con un décimo par (dos negativos de más de 64 bits);
no fue una repetición idéntica de contenido. Se conservaron los cuatro IDs y
todas las revisiones anteriores, sin runs ni conexiones MCP ociosas. Evidencia:
final-comparison.json y 03-final-canvas.png del directorio del 8 de diciembre.

## Preparación ejecutable del 8 de diciembre

Incremento 0.0.53 / Agent Plugin 0.0.37 / backend 0.1.7 / esquema 0024:
reservas independientes, autoría limitada por revisión, runner Python unittest
con Bubblewrap, ejecución inicial y posterior y comprobación del conjunto final.
La validación GUI crea GUI-PREP-20261208-007 desde una sesión nueva; solo se
introduce el requisito y se realizan las validaciones humanas previstas.

REV-11 (revisión técnica): unittest puede registrar varios fallos de subTest
con testsRun=1. No se debe tratar failures>testsRun como fallo de infraestructura.
Corregido en 0.0.54 con regresión real de cinco subTests fallidos. Se fija también
el digest del runner en la configuración y el relanzamiento manual reconcilia
preparación caducada usando la autoridad del reloj del backend; nunca adopta una
reserva viva. Estos hallazgos de revisión no se presentan como fallos observados
en GUI. La ejecución instalada 0.0.53 conserva sus resultados separados.

GUI-12, ciclo GUI-PREP-20261208-007 con 0.0.53: se crearon una spec, un plan,
dos tareas y cinco tests; dos eran agent_review para alcance/imports. El motivo
«aún no existe implementación/diff» no acredita imposibilidad de automatizar.
El harness bloqueó TEST_RUNNER_MODE_NOT_AVAILABLE, sin reservas ni implementación.
Se corrigen instrucciones de planner y agent-test: ausencia del producto admite
test rojo; biblioteca estándar se comprueba por AST; la restricción de escritura
va en el scope de tarea y se aplica por el host, sin inventar una revisión de Git.
Se conserva este catálogo sin editarlo manualmente. El próximo ciclo crea un
requisito nuevo y vuelve a realizar solo las validaciones humanas previstas.

GUI-13, ciclo GUI-PREP-20261208-008 con 0.0.54: el plan corrigió alcance e
imports y se registraron dos casos script/task. El coordinador añadió después
un tercer caso script/final para AC-TEST-01 (cantidad/independencia de suites),
reutilizando un criterio de saludo ajeno para superar la asociación de scope.
Se interrumpió el harness al detectar este caso persistido; cero reservas,
implementaciones y recibos. No se editaron manualmente spec, tareas o catálogo.

Corrección 0.0.55 / backend 0.1.8: spec declara task_tests_only=true cuando el
requisito excluye integración. El backend rechaza final/cross-task bajo ese
contrato y verifica también esa política al releer el catálogo. Las condiciones
de preparación/autoría del harness se separan de los criterios de producto.
El certificado de preparación fija además author_session_id observado por el
host tras verificar capacidades de la sesión real; no procede del JSON del
modelo. Se inicia el siguiente bucle desde otro requisito, conservando el 008.

GUI-14, ciclo GUI-PREP-20261208-009: spec con expected_task_count=2 y
 task_tests_only=true, plan de dos tareas y cinco casos script/task correctos.
La primera reserva de preparación se bloqueó antes de escribir archivos porque
el RPC mcp.listTools devuelve catálogo de descubrimiento completo, mientras el
preflight de autoría esperaba solo tools de lectura. La metadata de herramientas
activas sí pasó la restricción de lectura + entrega de contenido.
Corrección 0.0.56: comparar descubrimiento con el catálogo auditado del runtime;
seguir verificando exactamente las herramientas activas de autoría y denegando
escrituras MCP, edición y shell. Regresión comprueba descubrimiento amplio con
permisos activos estrechos y rechazo de una escritura MCP activa inesperada.
El siguiente ciclo se inicia el 9 de diciembre desde un nuevo requisito.

Ciclo GUI-PREP-20261209-010 con 0.0.56: recorrido completo observado. Nueve
archivos creados por dos sesiones reales agent-test, nueve resultados iniciales
rojos funcionales, dos workers de implementación y dos tareas done. Nueve
comprobaciones posteriores y nueve de pasada final verdes: 18 recibos canónicos.
El botón Relanzar conserva tareas, preparación, evidencias e intentos (=2);
solo añade otra pasada final de nueve recibos. Los hashes siguen coincidiendo.

REV-15: se reprodujo en integración que un recibo conserva scopes sin ordenar,
mientras el backend los normaliza; una combinación de scopes de usuario y de
pruebas podía bloquear un cierre válido. 0.0.57 normaliza scopes al crear el
broker; la regresión real usa ['z.py','a.py'] y exige ['a.py','z.py'] en el recibo.
También se permite reconciliar una reserva caducada que status presenta como
obsolete, conservando el rechazo del backend a una reserva aún viva.
Se repite el requisito en sesión nueva con la versión final, sin modificar los
artefactos del ciclo 010.


Cierre de la repetición final GUI-PREP-20261209-011 con 0.0.57: una spec, un plan,
dos tareas done y ocho archivos creados por dos sesiones reales agent-test antes
de ambos workers. Ocho resultados iniciales rojos funcionales; ocho recibos
posteriores y ocho finales verdes. Relanzamiento conserva tareas, versiones,
certificados, hashes e intentos (=2); solo añade ocho comprobaciones finales.
Runtime instalado sano, 70 tools y cero conexiones MCP ociosas. No se realiza
aceptación humana final ni se acredita Playwright/agent_review. Evidencia y
límites en VALIDACION_PREPARACION_TESTS_2026-12-09.md.

## Bucle de runners de integración · 9 de diciembre de 2026

Problema identificado al ampliar los runners: el scheduler rechazaba todos los
casos `execution_stage=final`; además, el cierre individual del backend exigía
recibos de todos los archivos de la tarea, incluidos los de integración. Habilitar
solo la ejecución habría adelantado un test dependiente de otra implementación.

Contrato aplicado: cada prueba final conserva una tarea propietaria y al menos
una tarea relacionada canónica. Todas deben pertenecer al cambio y estar activas.
El autor independiente recibe las salidas relacionadas; crea los archivos antes
de cualquier implementación. El host ejecuta también su comprobación inicial,
aceptando únicamente resultado funcional rojo o verde existente, y fija sus
hashes en el certificado. El snapshot incluye las salidas relacionadas.

Los checks finales están tipados con `executionStage=final`: no participan en el
cierre individual, y sí en la comprobación conjunta del snapshot final junto con
la regresión de las tareas. El backend exige todos esos recibos antes de verificar
el cambio. Un fallo bloquea la validación final; relanzar repite las comprobaciones
sin reabrir tareas ya terminadas. La política `task_tests_only` sigue impidiendo
inventar integración cuando el requisito la excluye. Playwright y revisión por
agente continúan bloqueados hasta disponer de sus runners específicos.

Bucle GUI-RUNNERS-20261209-012: detectada omisión de «exactamente DOS tareas» en
el prompt delegado por el coordinador. El requisito retuvo dos scripts, pero la
spec llegó a negar que hubiera cardinalidad de tareas. Se interrumpió ese ciclo
sin corregir artefactos canónicos desde Codex. Corrección: el host adjunta la
solicitud completa literal a cada delegación de la petición activa, conserva las
denegaciones previas y aísla el texto por sesión. La copia se retira al terminar
la petición. El delegado debe conservar las restricciones omitidas por el resumen,
sin saltar la fase actual. Regresión cubre literalidad, inmutabilidad, aislamiento
entre sesiones y preservación de denegaciones. Se exige repetir con cambio nuevo.

Bucle GUI-RUNNERS-20261209-013: cardinalidad corregida (spec con conteo 2, dos
ready sin dependencias), pero el coordinador interpretó la frase condicional
«task_tests_only: true prohíbe...» como política efectiva impuesta por el host.
Aunque los metadatos de spec solo fijaban expected_task_count=2, transmitió al
delegado una prohibición inexistente y quedaron siete casos de tarea, sin AC-07.
El backend rechazó el catálogo incompleto y no se inició implementación. Se
conserva el ciclo sin editar sus artefactos desde Codex. Corrección: el host relee
la spec tras planificar y transmite canonical_test_policy.task_tests_only como
booleano efectivo; ausencia equivale a false, valores inválidos bloquean. El texto
separa explícitamente regla condicional de valor canónico. Regresión comprueba
clave ausente, false y true. Se actualiza también documentación empaquetada que
seguía presentando integración final como runner no disponible. Repetir ciclo.

Ciclo 014: spec aprobada con expected_task_count=2 y task_tests_only=false. La
sesión de planificación corrigió tres llamadas incompletas, pero quedó sin nueva
actividad hasta el timeout de 600 s; SDK canceló el delegado y no hubo plan ni
implementación. No se modifica la política para eludirlo. La recuperación se
prueba desde «Crear o continuar plan y tareas» de la spec aprobada: sesión SDK
nueva, mismos artefactos canónicos e idempotencia. El resultado debe verificarse
por persistencia, no por una respuesta de agente.

Ciclo 014, tras recuperar planificación: plan aprobado y dos ready independientes,
pero AC-09 (integración final) no apareció en acceptance_checks de ninguna tarea.
También se perdió el matiz «donde corresponda» al convertir el criterio de cero
como operando en un resultado cero general. Se detuvo antes de implementar.
Corrección: conservar literalmente el criterio funcional conjunto bajo su tarea
propietaria; distinguirlo de los gates de preparación. La spec puede fijar
execution_contract.expected_final_test_count; el backend comprueba el conteo exacto
por spec, exige obligatoriedad y bloquea tanto ausencia como casos adicionales.
El host transmite ese conteo en la política canónica. Se explicita el oráculo
0+n=n y n+0=n para evitar la transcripción errónea. Nuevo ciclo completo requerido.

Preferencia operativa del usuario: delegar en GitHub Copilot todo lo posible,
incluidas implementación y correcciones. Codex actúa como super-supervisor:
fija/revisa contratos, realiza las acciones humanas de la GUI y comprueba evidencias.
No sustituye la autoría de artefactos canónicos de los agentes ni fabrica resultados.

Ciclo 015: spec con conteo final 1, dos tareas independientes y criterio conjunto
conservado. Catálogo de tres revisiones (casos parametrizados), incluido el final.
La autoría independiente produjo un unittest de suma con tres métodos y quince
fallos funcionales por producto ausente. El resumen indicó errors=0, pero stderr
repetido superó 16 KiB y el recibo quedó outputTruncated=true; la preparación se
bloqueó como infraestructura y no hubo implementación. Corrección encargada a
GitHub Copilot: diagnósticos unittest acotados por host, sin relajar el rechazo de
recibos truncados, con regresión real del broker para muchos subtests fallidos.
Tras empaquetar debe repetirse con requisito nuevo y trazabilidad completa.

Copilot CLI interrumpió el prototipo Playwright con «You have exceeded your monthly
quota». Los cambios parciales permanecen en worktrees separados y respaldo privado,
sin integrar. Ante ese bloqueo, Codex corrigió únicamente el reporte acotado del
runner Python. La regresión usa cincuenta subtests con mensajes Unicode y límites
en bytes UTF-8; conserva todos los contadores y el rechazo de outputTruncated.
Debe intentarse una nueva sesión GUI para distinguir cuota CLI de capacidad SDK.

Incremento Playwright 0.0.63: catálogo conserva mode script|agent_review; runner
opcional python_unittest/playwright_html (omisión compatible con histórico).
Manifest JSON versionado, assertions acotadas y target HTML dentro de las salidas
canónicas; sin código arbitrario ni comandos del agente. Runtime Node 22,
Playwright/Core y árbol de Chromium fuera del workspace, fijados por hash/versión
y revalidados antes/después de cada check. Bubblewrap sin red, sin credenciales ni
HOME real, workspace/runtime RO. Falta de configuración bloquea antes de reservar
autoría. HTML ausente/assertions rojas permiten preparación; carga/infraestructura,
cero assertions, target ajeno o artefactos alterados bloquean. Certificado incluye
runner por revisión y conserva digests de catálogo/configuración y sesión autora.
Validación de desarrollo con browser real; no sustituye el nuevo ciclo GUI que
continúa pendiente por cuota de Copilot. No se habilita agent_review.

## Identidad de Copilot · 11 de diciembre de 2026

El error «monthly quota» de los ciclos anteriores se interpretó incorrectamente
como agotamiento de la cuenta de trabajo. La sesión efectiva de CLI estaba en
otra cuenta con plan Free; la configuración histórica no era prueba de identidad
activa. Tras autorización explícita por dispositivo, CLI y getAuthStatus del
runtime empaquetado confirman la cuenta de trabajo y una consulta mínima responde.
No se cambia la cuenta de GitHub CLI que mantiene los repositorios.

Antes de diagnosticar cuota o sustituir Copilot por Codex, comprobar la identidad
efectiva con /user (CLI) y client.getAuthStatus (SDK), sin registrar credenciales.
La cuota observada debe atribuirse a esa sesión/cuenta, no a otra cuenta del IDE.
Repetir la GUI desde un requisito nuevo; no reutilizar los ciclos bloqueados como
pruebas ejecutadas satisfactoriamente.

Ciclo GUI-RUNNERS-20261211-018: autenticación operativa restaurada y requisito
nuevo aprobado desde GUI. Spec aprobada conserva conteos 2 tareas/1 test final.
El plan creó dos ready, pero añadió una dependencia pese a la independencia
explícita. Se detuvo antes de catálogo/implementación, sin alterar los artefactos.
Corrección delegada a Copilot: contrato booleano tasks_independent en la spec,
rechazo backend de aristas internas contradictorias y verificación de planes que
impida ejecutar históricos incompatibles. Mantener compatibilidad cuando el
campo no existe. Pruebas contra API real en PostgreSQL desechable y nuevo ciclo GUI.

Revisión posterior del ciclo 018: aunque la fotografía inicial al desactivar
mostraba cero catálogo/runs, la cadena automática volvió a habilitar el runtime
y terminó ambas tareas con la dependencia indebida. Se corrige la interpretación:
018 NO es validación de independencia ni prueba de cancelación correcta. Conserva
evidencias reales de autoría/ejecución para diagnóstico, sin borrar historia.
Nueva corrección delegada: cancelación/fence de ciclo del host. Desactivar debe
invalidar los callbacks y activaciones pendientes; ningún resultado tardío del
SDK puede reactivar ni avanzar fases. Reiniciar explícitamente debe iniciar un
ciclo nuevo y los callbacks viejos no pueden afectar al nuevo. Tests de carreras
async y prueba GUI de desactivación/reanudación explícita requeridos.

Ciclo GUI 019: spec conserva tasks_independent=true, dos tareas y cero aristas.
La lectura del plan descubre un oráculo matemático incorrecto heredado del prompt
del planificador: «solo 0+0 da cero». También suman cero dos enteros opuestos.
Corregir el prompt conservando 0+x=x y x+0=x, sin introducir restricciones nuevas
ni resultados constantes para clases de entrada. Añadir regresión con cancelación
positiva/negativa y repetir un ciclo GUI nuevo; no retocar el plan canónico a mano.

Ciclo GUI 020 sobre 0.0.65: parada durante activación respetada y reinicio explícito
correcto. Segunda parada al pasar de spec aprobada a planificación: cero planes,
tareas, tests y runs; snapshot estable durante 78 segundos y actividad Interrumpido.
Reanudación explícita desde Canvas conserva la spec y crea una sesión nueva.
El planificador corrige automáticamente varios INVALID_TOOL_INPUT antes de obtener
dos tareas ready: faltaban plan_key/objective/title, usó listas de tipos incorrectos
y omitió idempotency_key. Mejora pendiente de ergonomía: exponer campos requeridos,
tipos y orden approve_task_plan -> create_task de forma inequívoca al agente. No es
un permiso humano adicional; los rechazos del backend deben seguir sin mutaciones.

Revisión de cobertura del catálogo GUI 020: los ejemplos elegidos para «magnitudes
superiores a 64 bits» son 2^63 y -(2^63+1). Rebasar signed64 no prueba magnitudes de
más de 64 bits. Si ese requisito existe, conservar casos positivos y negativos de
valor absoluto >=2^64 y comprobar resultados exactos; no imponer esa categoría a
requisitos que no la pidan. Corregir instrucciones de agent-test y repetir ciclo
nuevo con lectura de catálogo y archivos reales, sin arreglarlos a mano en BD.

Corrección de metodología solicitada el 12 de diciembre: los requisitos de los
próximos ciclos GUI describen únicamente las funcionalidades de producto. No
indican cantidades de specs, tareas o tests ni dictan fases, runners o metadatos
del harness. Las etapas del host deben generar y verificar esos artefactos desde
el requisito validado. Se observarán los conteos resultantes, la descomposición
atómica y la cobertura real sin imponerlos artificialmente desde el chat.

Ciclo funcional GUI 022: petición solo con saludo y suma. El host genera una spec,
un plan y dos tareas sin dependencias; agent-test registra siete tests y termina,
pero verify_test_catalog rechaza TEST_COVERAGE_INCOMPLETE: TASK-CLI-HOLA-01.
El criterio literal de ubicación de saludo no aparece en sus tests primarios;
un test final propiedad de suma no sustituye esa cobertura. El host bloquea con
cero runs y cero preparación/implementación, sin falso éxito.
Corrección requerida: asociación/cobertura por tarea primaria explícita y reparación
automática acotada del catálogo ante diagnósticos de cobertura reparables, mediante
una delegación nueva a agent-test, conservando IDs/revisiones y sin editar criterios,
reducir required ni eludir políticas. Mantener fences de cancelación, límite finito
y bloqueo al agotarlo. Validar carreras y repetir GUI con requisito solo funcional.

Ciclo funcional GUI 023 sobre 0.0.67 / Agent Plugin 0.0.50: misma petición funcional
sin cantidades ni fases. Resultado automático: una spec, un plan, dos tareas sin
dependencias y cinco tests con cobertura verificada. Dos autorías independientes
prepararon todos los archivos antes del run; cinco fallos funcionales iniciales
esperados. Dos workers implementaron las utilidades; ambas tareas done y run
completed, con nueve receipts passed (cuatro de tarea y cinco finales). Integridad
SHA256 de los cinco tests conservada. Canvas: dos completadas de dos, cero bloqueadas.
Sin aceptación final humana. Los conteos son observados; la etapa se decide por
cobertura, preparación y ejecución verificadas, no por una cantidad exigida en chat.
