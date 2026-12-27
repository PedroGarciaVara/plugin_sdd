# Enmienda a NO OK · 15 de diciembre de 2026

El VSIX instalado 0.0.71 tiene SHA-256 `c88f15da22f5ecc60c6bee50ab6ce230ef5da1a173c56f22e102db942ddafccc`.

## Diagnóstico del cambio 96450dd1-996f-4872-a1cd-2ff95feb90e8

Horas de Madrid. La sesión de VS Code 20261215T075653 registró el error de límite
en la línea 482 de `5-plugin_sdd_v02.log`. Las dos sesiones de autoría finalizaron.
Sus recibos de preparación quedaron registrados en MCP-SDD.

| Hora | Sesión | Tarea | Generación | Pruebas superadas |
|---|---|---|---|---|
| 08:00:22 | 8dae1248-a6e0-42f0-9eae-53a43e3137c8 | RECOVERY-INVESTIGATION-GUARDS | 3 | 1 de 6 |
| 08:04:45 | cdd73595-0439-4952-aa0b-28fb8a6726ef | RECOVERY-REVISION-RETRY-CLOSURE | 4 | 0 de 13 |

No se registraron preguntas en `spec.open_question` para el cambio. El último
evento del run seguía siendo `rejected_out_of_scope` a las 00:21:47, anterior
al relanzamiento. En este relanzamiento se iniciaron 0 de 5 reintentos.
La versión 0.0.70 rechazó la suma de las 19 pruebas del catálogo y los checks
de usuario gui-hello y gui-integer-sum, ambos destinados a otras tareas.

## Reproducción sin cambiar la tarea

Se contrastó el SHA-256 de los 19 archivos con la evidencia de preparación.
Se reprodujo la excepción con el ejecutor 0.0.70. El ejecutor 0.0.71 aceptó
el conjunto de 21 definiciones y ejecutó las 19 pruebas del catálogo con
los mismos resultados que en preparación. Las 13 de la tarea pendiente
buscaban archivos en src/ desde la raíz del workspace.

En una copia temporal se sustituyó el prefijo src/ por plugin_sdd_v02-main/src/.
Pasaron 8 de 13. Las 5 restantes comprueban expresiones del código fuente
sobre diagnóstico de preparación (a28297), auditoría y secretos (fd885e) y
recibos computer-use (b18977, f64a40, 67d0d5). Por ejemplo, se exige usar
some, find o un bucle para inspeccionar recibos y el código usa filter.
Se necesita contrastar el comportamiento con los criterios aprobados.
Esta prueba exploratoria no modificó los artefactos sellados ni acredita
el cierre de la tarea real.

## Verificación

Pasaron 261 pruebas del plugin y 72 de MCP-SDD. Se omitieron dos casos por
requerir Windows y datos específicos de CRUD. Los tests del controlador
simularon el diálogo de VS Code al contestar y al cancelar una pregunta.

El [recibo de Canvas](canvas-native.json) y la [captura](canvas-native.png)
corresponden a un clic de ratón en X11 aislado sobre el HTML del Canvas con
puente de VS Code simulado. Se comprobó el envío de recover_task con el
identificador y versión correctos.

En la [prueba de extremo a extremo aislada](../manual-postgres-071.json)
se usaron el controlador instalado, PostgreSQL desechable, el host Python
y el ejecutor aislado. Se simularon VS Code, el investigador y el implementador.
Había 19 pruebas del catálogo y dos checks de usuario, uno aplicable.
Tras cinco revisiones automáticas fallidas se confirmó recovery_exhausted
y test_failed. La enmienda manual volvió a comprobar la tarea, obtuvo otra
revisión y completó ambas tareas y la validación final.
