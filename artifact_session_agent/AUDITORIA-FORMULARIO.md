# Auditoría del flujo SDD del 22 de diciembre de 2026

## Revalidación tras integrar el cierre por tarea

El nuevo recorrido de dos tareas terminó con las dos en `done`, cuatro recibos
satisfactorios, nueve fases completas y un archivo. El auditor no encontró
discrepancias. La prueba de fallo registró `test_failed` y bloqueó el archivo.
La API y Playwright rechazaron un HTML modificado después de la verificación.
La segunda aceptación por API conservó el mismo identificador de archivo.
El navegador confirmó el estado tras recargar y la persistencia tras reiniciar Python.

Se ejecutó `npm run test:closure` con MCP-SDD y PostgreSQL reales, reproduciendo
las respuestas de agentes desde el ejemplo mediante un ejecutable de prueba.
El campo `runtime` de estas sesiones identifica al adaptador CLI.
Los resultados iniciales que siguen se conservaron como evidencia histórica.

[Resultados y recibos del cierre](evidencia/cierre-tareas.json) · [Canvas](evidencia/cierre-canvas.png) · [Formulario](evidencia/cierre-form.png)

## Ejecución inicial antes de la corrección

**El recorrido local terminó y se recuperó de dos interrupciones. El cierre de tareas en MCP-SDD quedó incompleto.**

Se creó el proyecto «Formulario SQLite 2212» con REQ-001 en un Git nuevo, SQLite de SDD independiente y PostgreSQL aislado para MCP-SDD. Se utilizó el CLI real de GitHub Copilot. Las decisiones de aprobación y aceptación se simularon mediante la API del entorno de prueba. El proyecto de prueba no se incorporó al catálogo habitual. Se detuvieron los servicios aislados tras guardar las evidencias.

## Qué ocurrió

1. El agente de requisitos generó una especificación. Se interrumpió deliberadamente el primer proceso de planificación con SIGTERM. Su sesión quedó bloqueada. El requisito indicaba todavía bootstrap, mientras que LangGraph ya esperaba create_task_plan.
2. Tras reiniciar y revalidar se retomó la planificación. No se repitió la especificación. Se creó una tarea vertical y se ejecutaron los agentes de implementación y pruebas. Las cinco sesiones tienen identificador único y fecha de cierre. Cuatro terminaron correctamente y una quedó bloqueada.
3. En human_approval se reinició de nuevo el backend. La respuesta completa del inspector fue idéntica antes y después, con 17 checkpoints y 98 escrituras. La aprobación produjo el commit 657b262b9dc7e9c226efd332cbe845a3e8615202. El SHA coincidió en Git y en el registro de archivo de PostgreSQL.
4. El grafo terminó sin nodos pendientes, con 20 checkpoints y 114 escrituras. Los 18 eventos de ejecución coinciden en etapa y hora con el historial del grafo. Con inicio y fin se visitaron 20 nodos y 19 aristas. Las otras siete aristas corresponden a bloqueos, reintento y rechazo. Los tests del grafo cotejaron las 26 aristas compiladas y ejercitaron las 13 decisiones condicionales mediante estados de prueba. La calculadora cubrió además el rechazo y la repetición. El formulario no recorrió todas las ramas de error.
5. El cambio terminó archivado con sus nueve fases completas e informe passed. La tarea T-01-c425e29b continuó en ready. Se registró una revisión de prueba. El ejecutor de SDD_v4 verifica en el worktree y publica un informe agregado. MCP-SDD requiere recibos del ejecutor de confianza para completar la tarea. Falta integrar ese protocolo de reserva, validación y cierre por tarea antes del archivo. No se modificaron manualmente los estados.

## Correcciones y comprobaciones

- Se añadió soporte para unittest y artefactos Python. El verificador rechaza suites vacías, totalmente omitidas o fallidas. El informe de MCP usa resultados de la ejecución y el archivo conserva el SHA real.
- Se actualiza el requisito conforme avanza el grafo y se publican los eventos en directo. Se registra el cierre fallido de sesiones. Consultar el requisito conserva el estado bloqueado.
- El plan debe producir tareas ejecutables. La aceptación busca el informe del requisito exacto y la aplicación advierte si MCP no confirma las tareas. La advertencia permite el archivo y deja constancia de la discrepancia.
- Las mejoras posteriores a la ejecución real se comprobaron con pruebas de regresión. No se reescribió la traza original. El informe original de MCP incluía la salida detallada del verificador. Las nuevas ejecuciones envían los totales.
- Se superaron la comprobación de tipos, la compilación, 36 pruebas unitarias de SDD, 11 de extremo a extremo y siete de Python. Chromium comprobó dos respuestas 400 sin inserción, una creación 201 y una única fila leída directamente desde SQLite. El registro se recuperó al reiniciar Python, el nombre se mostró como texto literal y la URL de la base devolvió 404.

## Reproducción desde SDD_v4

Con Python 3, Node con node:sqlite y las dependencias de desarrollo y Chromium instalados se puede ejecutar el ejemplo y repetir las pruebas.

```sh
(cd examples/formulario-sqlite && python3 -B -m unittest discover -s tests)
node scripts/test-form-smoke.mjs
npm run typecheck
npm run build
npm test
npm run test:e2e
```

Para inspeccionar otra ejecución terminada con MCP-SDD real y el backend activo, usar `node scripts/audit-run.mjs ID_DEL_REQUISITO PUERTO`. El script consulta la API local sin escribir datos. El código 1 indica fallo de consulta o de las aserciones del grafo y el 2 señala discrepancias de cierre en MCP. Esta ejecución devolvió 2.

- [Ejecución, aristas, sesiones, fases y tareas](evidencia/formulario-sqlite.json)
- [Requisito, interrupción, reinicio, SHA y navegador](evidencia/formulario-reinicio.json)
- [Aplicación y arranque](examples/formulario-sqlite/README.md)
