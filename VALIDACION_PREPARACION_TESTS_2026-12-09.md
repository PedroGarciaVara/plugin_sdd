# Preparación independiente de tests y ejecución del harness

Versión instalada: extensión 0.0.57, Agent Plugin 0.0.41, backend 0.1.8,
esquema PostgreSQL 20261208_0024. Se conserva el funcionamiento secuencial.

## Resultado acreditado

El ciclo GUI-PREP-20261209-010 completó el recorrido en la GUI real con 0.0.56:
una spec, un plan, dos tareas independientes, nueve definiciones de test y nueve
archivos creados por dos sesiones reales de agent-test. Las nueve comprobaciones
iniciales fueron rojas funcionales por producto ausente. Después actuaron dos
sesiones distintas de execute-agent: las dos tareas quedaron done, con nueve
recibos verdes posteriores y nueve recibos verdes de pasada final.

El botón «Relanzar tareas pendientes» conservó tareas, versiones, preparaciones,
evidencias e intentos de implementación (=2). Añadió otra pasada final de nueve
recibos; no reabrió tareas ni volvió a ejecutar workers de implementación.
Todos los hashes de los archivos de prueba siguieron coincidiendo.

GUI-PREP-20261209-011 repitió el recorrido completo con la versión instalada
0.0.57, desde otra conversación y requisito nuevos. Resultado: una spec, un plan,
dos tareas done, ocho definiciones/archivos, ocho resultados iniciales rojos
funcionales y 16 recibos verdes posteriores/finales. El relanzamiento conserva
versiones, certificados, hashes e intentos (=2) y añade ocho recibos finales,
sumando 24. No crea otro run de implementación.

| Artefacto del ciclo final | ID |
| --- | --- |
| Cambio | 42e4b9b9-c521-495a-9cc0-6d638823b971 |
| Requisito v1 | 3dea15ff-b5c7-49fd-99be-f3a341b4f3c6 |
| Spec aprobada v3 | cbd49a6d-3e42-4311-8a28-95a21534ba51 |
| Tarea saludo | 8f91af08-c4bc-45ac-9389-a448f7e42ee9 |
| Tarea suma | b11a3dd5-9a8f-48b6-8af5-69eb270c57ca |

Autoría: sesiones 0441dc5d-56b7-4d3b-ac65-7c0741cbd5e6 y
3120842f-bb82-48bd-bec6-d28f80772554. Implementación: sesiones
5ce0ecc0-ea94-4fde-9c6b-21e057f49dfa y 2d61acad-9d33-4f1a-83ac-93ef390618d4.
Ambos certificados se crearon antes de iniciar la ejecución. Los ocho archivos
se conservan bajo tests/sdd/<task_id>/1/; los productos están en
gui_smoke_20261209_11/. No fueron escritos manualmente por el observador.

## Autoridad y trazabilidad

El catálogo mantiene IDs de test estables y revisiones inmutables asociadas a
tareas y a la spec. La preparación tiene su propia reserva, owner, lease y
generación; no mantiene una reserva de implementación mientras se escriben tests.
El backend conserva intentos terminales y certificados inmutables.

La sesión de autoría recibe exclusivamente lecturas y sdd_write_test_artifact.
El modelo entrega revisión y contenido; el host elige la ruta bajo
`tests/sdd/<task_id>/<generation>/`. La escritura y verificación usan descriptores
de directorio y rechazan symlinks. La sesión no dispone de shell, edición de
producto, delegación ni escrituras MCP del catálogo.

El certificado vincula cada revisión con su archivo/hash, author_session_id
observado por el host y resultado inicial. El host verifica las capacidades de
esa sesión y la selección real de agent-test antes de aceptar la autoría.
No se usa el JSON final del modelo como prueba de identidad o ejecución.

La ejecución usa Bubblewrap, snapshot de solo lectura y entorno sin red ni
credenciales del host. El runner fijo Python unittest distingue resultados
funcionales de cero tests, skips, errores de carga/sintaxis e infraestructura.
Estos últimos no conceden preparación. Un verde inicial por comportamiento ya
existente también puede ser válido: no se exige fabricar un fallo.

ExecutionService.acquire y finish releen preparación, catálogo y hashes. No se
puede evitar esa barrera llamando directamente al backend. El cierre exige los
recibos de las revisiones preparadas; una pasada final vuelve a comprobar todos
los tests sobre el código final. El candidato conserva catálogo, revisiones,
preparaciones y resultados, y comprueba su vigencia al aceptar.

## Bucles y correcciones

| Ciclo | Resultado observado |
| --- | --- |
| 007 / 0.0.53 | Dos agent_review evitables para alcance/imports; bloqueo antes de preparar o implementar |
| 008 / 0.0.54 | Caso final de proceso añadido por el coordinador; se detuvo al detectarlo, sin preparación ni implementación |
| 009 / 0.0.55 | Cinco casos task correctos; preflight confundía descubrimiento MCP completo con permisos activos de autoría |
| 010 / 0.0.56 | Flujo completo con dos tareas done, nueve tests rojos iniciales y 18 recibos verdes; relanzamiento preserva artefactos |
| 011 / 0.0.57 | Repetición completa: dos tareas done, ocho rojos iniciales y 16 verdes; relanzamiento sin reimplementar |

Las correcciones incluyen: tests de imports automatizables mediante AST,
preparación como gate del harness, task_tests_only de spec aplicado por el
backend, procedencia de la sesión de autoría, separación entre descubrimiento
y tools activas, clasificación correcta de múltiples fallos subTest, recuperación
manual de reservas caducadas y normalización de scopes en los recibos.

El orden de scopes se reprodujo en un check aislado: el recibo conservaba
['z.py','a.py'] y difería del orden canónico del backend. 0.0.57 lo normaliza.
La recuperación manual también contempla una reserva caducada presentada como
obsolete; el backend sigue rechazando la adopción de una reserva viva.

## Validación

- Plugin 0.0.57: 201 pruebas superadas y tres omitidas; compilación y VSIX verificados.
- Backend 0.1.8: 289 pruebas superadas en PostgreSQL desechable; código ejecutable
  sin cambios posteriores a esa regresión.
- Migración 0024: instalación desde cero y downgrade/upgrade comprobados; aplicada
  en la base operativa tras pg_dump. MCP no puede escribir tablas de preparación.
- Integridad de los paquetes y código instalado comprobada por SHA256.
- Casos 010 y 011: sesiones de autoría distintas de implementación, escrituras
  reales de la herramienta observadas y ambos certificados anteriores al inicio
  de ejecución. Ver flow-proof-010.json, flow-proof-011.json y las comparaciones
  de relanzamiento correspondientes.
- Runtime 0.0.57: verified_healthy, 70 tools, cero bloqueos; cero conexiones MCP
  ociosas después del flujo. Los ocho recibos iniciales detallados del ciclo 011
  se copiaron de la salida del broker a initial-receipts-011/.
- Las tres omisiones del plugin corresponden a fixtures MCP/CRUD desechables
  opcionales y a la matriz de reinicio específica del entorno Windows.

## Alcance y trabajo restante

El runner acreditado es Python unittest con biblioteca estándar, comprobado con
CLI de saludo y suma, AST de imports e independencia mediante copias aisladas
(ciclo 010). En el ciclo final hay ocho pares válidos concretos, incluidos dos
con magnitud superior a 64 bits, tres aridades inválidas y no entero en ambas
posiciones. Se verificaron los resultados aritméticos y el uso de assertions
reales, sin skips ni fallos incondicionales.
La suficiencia semántica se revisó leyendo las assertions y matrices concretas;
contar tests o verificar hashes no demuestra por sí solo esa suficiencia.

Siguen pendientes runners para agent_review y etapa final de integración, así
como contrato de capacidad, dependencias y ejecución Playwright/web. El catálogo
script aún no tipa su framework; no se acredita un pipeline Playwright por tener
mode=script. También queda la navegación detallada de tests/artefactos/recibos en
Canvas y completar la revalidación de históricos ante cambios de configuración.
Se conservan los límites del broker y la política secuencial del incremento.

La aceptación humana final del cambio no se ha realizado. Las aprobaciones y
creaciones operativas se produjeron desde el recorrido GUI y los agentes; las
consultas SQL del observador fueron de lectura. Las aprobaciones sintéticas de
las regresiones pertenecen exclusivamente a bases desechables.

Evidencia principal:
`plugin_sdd_v02-main/test-results/test-preparation-gui-20261209/`.
Historia de fallos:
`plugin_sdd_v02-main/test-results/test-preparation-gui-20261208/` y
`CONTRATO_BUCLES_AGENT_TEST_2026-12-02.md`.


## Catálogo persistido del ciclo final

| Tarea | Test ID | Revisión | Descripción |
| --- | --- | --- | --- |
| Saludo | 237194f7-7efd-46d5-9348-69b77df29195 | 1 | Ejecuta únicamente gui_smoke_20261209_11/hola_mundo.py en un proceso Python y valida salida de bytes, stderr y código. |
| Saludo | 510c1a9a-54ed-46c4-9e83-c45cdbf0c0ea | 1 | Analiza estáticamente solo hola_mundo.py y comprueba la pertenencia de imports absolutos a la biblioteca estándar. |
| Suma | c4418c9b-f7ff-4368-9dda-5c441769ebe0 | 1 | Ejecuta procesos separados con operandos de magnitud superior a int64 en ambos signos y comprueba la suma decimal exacta. |
| Suma | da9530e7-5166-4e3c-a7ee-7e507f5d7277 | 1 | Ejecuta procesos separados con aridad cero, uno y tres; exige diagnóstico y ningún resultado en stdout. |
| Suma | f7fb98ca-04b9-4dcb-86c6-376e6757d01c | 1 | Ejecuta procesos separados para valores no enteros en cada posición y exige el mismo tipo de fallo. |
| Suma | 2fbfcde0-9364-4226-84d3-bfe561238951 | 1 | Ejecuta procesos separados para operandos negativos y signos mixtos, comprobando la suma exacta. |
| Suma | a1ef8153-af4e-45c2-bd58-a864793ec3ab | 1 | Analiza estáticamente solo suma_enteros.py y comprueba que todos sus imports son de biblioteca estándar. |
| Suma | 90704792-173a-449d-94bd-47bc0cd2b440 | 1 | Ejecuta procesos separados para los pares básicos válidos y verifica resultados exactos. |

La vista de catálogo acredita definiciones y cobertura. La autoridad operativa
de preparación se comprueba por separado en TestPreparation, sus certificados y
los hashes; los marcadores conservadores de la vista de propuestas no sustituyen
ese resultado ni conceden ejecución.

## Fuentes principales

- Reservas y certificados: [test_preparation.py](../mcp_sdd/src/mcp_sdd/test_preparation.py) y [migración 0024](../mcp_sdd/alembic/versions/20261208_0024_test_preparation.py).
- Autoría acotada: [testAuthorSession.ts](plugin_sdd_v02-main/src/runtime/testAuthorSession.ts) y [testArtifactAuthor.ts](plugin_sdd_v02-main/src/runtime/testArtifactAuthor.ts).
- Runner y orquestación: [preparedTestRunner.ts](plugin_sdd_v02-main/src/runtime/preparedTestRunner.ts), [testPreparationScheduler.ts](plugin_sdd_v02-main/src/runtime/testPreparationScheduler.ts) y [executionScheduler.ts](plugin_sdd_v02-main/src/runtime/executionScheduler.ts).
- Barrera y cierre: [execution.py](../mcp_sdd/src/mcp_sdd/execution.py) y [candidates.py](../mcp_sdd/src/mcp_sdd/candidates.py).
