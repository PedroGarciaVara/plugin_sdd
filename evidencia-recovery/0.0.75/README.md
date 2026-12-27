# Entrega incompleta de AC-01 · 0.0.75

El 15 de diciembre de 2026 a las 20:03:21 (Madrid), MCP-SDD aprobó reparar la
revisión `47befdf1-5a20-4692-9065-c263294790ec` de RECOVERY-INVESTIGATION-GUARDS.
En la generación 9 había cinco archivos de seis. La sesión de autoría
`61899e9f-b0fa-4d30-a092-11edde02fa60` finalizó sin llamar a
`sdd_write_test_artifact`. Explicó que el runner Python no ofrecía una manera
autorizada de invocar el controlador TypeScript.

La versión 0.0.75 incorpora una API de datos JSON en el runner Python para
invocar métodos públicos de una clase TypeScript en la misma instancia. La
ejecución ocurre dentro de Bubblewrap, con el snapshot de solo lectura y
sin acceso a red externa. El host solicita únicamente las revisiones pendientes
y comprueba los archivos después de cada respuesta. El límite configurado
permite cinco reintentos además de la petición inicial.

## Evidencias

- La [prueba de AC-01](../../plugin_sdd_v02-main/tests/fixtures/recovery_idempotency.py)
  invoca dos veces la misma operación, verifica sus identificadores y su
  trazabilidad y consulta el registro con la clave original y otra distinta.
- En la [reproducción aislada](reproduccion.json) se verificaron los hashes de
  los 19 archivos de origen. Se copiaron sin cambios 18 archivos de las
  generaciones 8 y 10 y se simuló la entrega de la propuesta de AC-01.
  El ejecutor instalado registró 19 resultados satisfactorios en el mismo
  snapshot. La generación 11 de esta copia es local y no se registró en
  MCP-SDD. Se conservaron los archivos originales del proyecto.
- Pasaron 272 pruebas del plugin. Se omitieron las dos del entorno Windows
  y de datos CRUD. Se comprobó la integridad del VSIX y de su adaptador.

SHA-256 del VSIX instalado
`ebbba2fa81fd6eff33cd9449555a67b32cdbf04842971b21dd1319e9882946fc`.

En la [prueba de integración](../final-postgres-075.json) se usaron el
controlador instalado, el host Python, PostgreSQL desechable y el ejecutor
aislado. Se simularon VS Code y los agentes. El autor entregó primero un
solo archivo de dos y, tras recibir una petición limitada a la revisión
pendiente, completó la entrega. El host selló y validó el cierre sin volver
a ejecutar las implementaciones. El cierre del proyecto real sigue pendiente.
