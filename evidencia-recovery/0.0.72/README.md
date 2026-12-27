# Recuperación de tareas · 0.0.72 · 15 de diciembre de 2026

El paquete instalado tiene SHA-256 `dbe27b53508cf8270cf0855bf6756c817797f37234a8b508edf2e7b638781be0`.

## Reproducción del cambio 96450dd1-996f-4872-a1cd-2ff95feb90e8

El ejecutor instalado comprobó los hashes de los artefactos contra la evidencia del host
mediante un script local y ejecutó las 19 pruebas en aislamiento. El [registro](catalogo.json)
identifica cada prueba, archivo, recibo y snapshot. Pasaron 6 de 6 en la generación 4 de
RECOVERY-INVESTIGATION-GUARDS y 13 de 13 en la generación 5 de RECOVERY-REVISION-RETRY-CLOSURE.
Esta comprobación local no actualiza la base de datos del proyecto ni sustituye el cierre del host.

El diagnóstico de las 18:33 (Madrid), correlación `ea6214b7-cecc-4691-acb0-715268c0e835`,
fue rechazado por la función compatible original. Con los tres UUID citados convertidos
en referencias individuales, el mismo diagnóstico pasó esa función. Con alcance fuera del
contrato siguió bloqueado. La sesión manual de las 18:38 identificó además la ausencia
de preparedTestRunner.ts en el entorno aislado. Ahora se incluyen las entradas aprobadas.
Las pruebas de contenido de código no demuestran por sí mismas el comportamiento del flujo.

## Verificaciones complementarias

- Pasaron 265 pruebas del plugin y 73 de MCP-SDD. Se omitieron las dos del entorno Windows y los datos CRUD.
- Se probaron la corrección del JSON al quinto envío, la interrupción al agotarse el límite,
  el rechazo de identificadores parciales y el aislamiento de archivos ajenos a la tarea.
- En la [integración aislada](../repair-postgres-072.json), el controlador instalado, PostgreSQL,
  el host y el ejecutor procesaron dos fallos con UUID citados dentro de frases. Se regeneraron
  solo los dos artefactos autorizados y terminó la verificación final. Se simularon VS Code,
  el investigador, el autor de pruebas y el implementador.
- El [clic sobre el botón](canvas-native.json) usó el HTML del Canvas en X11 aislado con puente simulado.
