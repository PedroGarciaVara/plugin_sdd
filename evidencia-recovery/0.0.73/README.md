# Error de preparación durante una reparación · 0.0.73

El 15 de diciembre de 2026 la versión 0.0.72 obtuvo autorización para
regenerar seis pruebas de RECOVERY-REVISION-RETRY-CLOSURE. El recibo
`8a2fa6ce-af7d-45b2-97d1-3429300149f5` de las 18:58:12 (Madrid) registra
un ValueError en la línea 98 del test 31371f8c de la generación 7.
El analizador guardó un literal como tupla y después lo buscó como cadena.
La generación 7 quedó bloqueada. Las 13 huellas del certificado de origen
de la generación 6 coincidían con los archivos del proyecto.

## Verificaciones

- [Error persistente](reintentos.json). El ejecutor instalado recibió la misma
  prueba en cada generación de una copia temporal. El puente simulado observó
  seis recibos distintos y ningún sellado válido. El límite es de cinco
  reintentos además de la preparación inicial.
- La prueba de regresión del planificador corrigió el error en el quinto
  reintento. Otra comprobó que un ValueError dentro del producto no provoca
  la reescritura automática de la prueba.
- La prueba de MCP-SDD reprodujo una reparación pendiente al cambiar la
  configuración. La generación nueva necesita evidencias propias y el
  certificado anterior se verifica contra la ejecución que aprobó la reparación.
- Pasaron 268 pruebas del plugin y 74 de MCP-SDD. Se omitieron las dos del
  entorno Windows y los datos CRUD.

La reproducción local de las pruebas de la generación 7 registró siete
archivos satisfactorios, cinco con fallos de aserción y uno con el error de
ejecución. En la otra tarea pasaron cuatro de seis. Estos resultados no
actualizan los estados oficiales. La corrección del flujo de reintentos no
certifica el contenido que generará el agente en la próxima sesión.

SHA-256 del VSIX instalado
`5e461540e8838175d4a7ede04398ac6f38817c421bbad3dcc917d4330445dc9d`.

En la [prueba de integración](../repair-postgres-073.json), el primer intento
de reparación produjo el mismo ValueError. El host bloqueó esa generación,
entregó el diagnóstico al autor simulado y aceptó la siguiente generación
tras comprobarla. Se completaron las dos tareas y la verificación final.
Se usaron el controlador instalado, PostgreSQL aislado, el host Python y el
ejecutor real. VS Code y las respuestas de los agentes se simularon.
