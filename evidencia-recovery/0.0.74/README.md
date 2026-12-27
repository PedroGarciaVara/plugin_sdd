# Cierre final · 0.0.74

El 15 de diciembre a las 19:24:29 (Madrid), MCP-SDD registró los 13 recibos
de RECOVERY-REVISION-RETRY-CLOSURE y la tarea quedó en done, versión 9.
A las 19:24:32 se bloqueó el cierre del cambio. La versión 0.0.73 interrumpió
el recorrido al primer fallo y registró solo el motivo. El recibo local
9ca4d3ad-be3c-42b9-bdad-222b47b9c24d pertenece a RECOVERY-INVESTIGATION-GUARDS.

## Reproducción sin modificar el cambio

Se comprobaron los hashes de los 19 archivos y se [repitieron las pruebas](reproduccion.json)
con el ejecutor instalado y las rutas del cierre original. Pasaron 13 de 13 en
la generación 9 de la tarea recuperada y 4 de 6 en la generación 6 de la otra.

- 47befd busca funciones exportadas independientes. El controlador exportado
  implementa esas operaciones como métodos públicos.
- aba627 busca identificadores dentro de una plantilla que su propio analizador
  trata como un token único. También exige las funciones anteriores.

Una prueba de comportamiento de Node confirmó la reutilización de los mismos
identificadores de investigación y decisión al repetir la clave. Comprobó también
que cambiar cualquiera de las cuatro dimensiones impide reutilizar ese registro.
Los artefactos sellados quedan pendientes de la revisión del host.

## Verificación de la corrección

Pasaron 270 pruebas del plugin y 76 de MCP-SDD. Se omitieron las dos del entorno
Windows y datos específicos de CRUD. El host conserva las tareas terminadas,
recoge los resultados del cierre y permite reparar pruebas defectuosas. Un
defecto del producto requiere un cambio aprobado.

SHA-256 del VSIX instalado
`c21e09a073b8703b5ffe5bfa23132f8ab3a270aed8f352f4ae6e991160bdb2e3`.

En la [prueba de integración](../final-postgres-074.json) se inició una base
PostgreSQL desechable con dos tareas completadas y un cierre bloqueado. El
controlador instalado renovó los certificados al cambiar la configuración.
Se detectaron dos fallos, se autorizó una reparación agrupada y se superó
el cierre sin lanzar implementadores. Se usaron el host real, su CLI y el
ejecutor aislado. Se simularon VS Code y las respuestas de los agentes.
Esta prueba no certifica el cierre del proyecto real.
