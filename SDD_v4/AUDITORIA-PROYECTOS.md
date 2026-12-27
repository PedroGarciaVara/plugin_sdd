# Ciclo de proyectos de SDD v4 · 20 de diciembre de 2026

## Resultado

El alta, la incorporación de un repositorio y la baja lógica se verificaron en
entornos aislados. El archivo retira el proyecto de la lista activa de MCP-SDD
y de SDD v4. Mantiene el código y la trazabilidad. No se modificaron proyectos
reales del usuario ni se ejecutó una purga física.

## Qué ocurrió con la calculadora

Las [trazas de la calculadora](TRAZAS-CALCULADORA.md) proceden de una lectura
de `packages/backend/.data/sdd-v4.sqlite`. Hay 11 sesiones. Dos verificaciones
fallaron al buscar `package.json`. En el ciclo posterior pasaron 88 pruebas y
el evento de commit registró la integración a las 19:11:48 UTC. El estado
local `completed` por sí solo no acredita el archivo del cambio en PostgreSQL.

La auditoría inicial centrada en código y pruebas simuladas quedó consolidada
en este documento después de incorporar la base del backend y distinguir la
ejecución real de la simulada. Las sesiones históricas sin campo de origen se
muestran como «Sin registrar».

## Correcciones aplicadas

- El alta distingue la creación de la importación, comprueba la raíz Git y
  coteja nombre y ruta con MCP-SDD. Un fallo de registro admite reintento.
- La baja valida la confirmación y la identidad canónica, bloquea operaciones
  concurrentes y comprueba cambios de otros clientes. La transacción del host
  archiva el proyecto y añade una entrada de auditoría. SQLite se actualiza
  después. Si se interrumpe la respuesta se puede repetir la baja.
- Los nuevos ciclos conservan los worktrees anteriores y generan especificación
  y plan para el requisito actual. El agente recibe el diagnóstico del último
  fallo cuando vuelve a implementar.
- La verificación admite módulos de Node sin paquete ni página HTML. Se comprueba
  la presencia de código, pruebas y documentos SDD. Una validación de integridad
  fallida deja el flujo bloqueado.
- Copilot recibe una copia temporal de las definiciones de agentes. Las sesiones
  tienen límite de tiempo y distinguen la simulación de la CLI real.

## Evidencia de esta revisión

| Comprobación | Resultado |
| --- | --- |
| npm run typecheck y npm run build | Correctos |
| npm test | 20 pruebas de backend y 2 de dominio superadas |
| npm run test:e2e | 8 escenarios de Playwright superados con MCP y agentes simulados |
| bash scripts/test-project-mcp.sh | MCP-SDD real y PostgreSQL 16 temporal. Identidad equivocada y cambio abierto rechazados. Dos bajas dejaron un solo evento. El alta posterior fue rechazada. |
| AgentRuntime con Copilot CLI real | requirements-agent escribió spec.md en un directorio temporal para el criterio 2 + 3 = 5 |
| Módulo de suma sin package.json | node --test superado. Integridad bloqueada antes de añadir los documentos SDD y aceptada después. |

La prueba PostgreSQL prepara un cambio directamente en el clúster temporal para
aislar las condiciones de cierre. No reproduce la aprobación humana completa.
La comprobación real con Copilot se limitó a la especificación. La ejecución
completa con rechazo, corrección, aprobación y commit se reprodujo en Playwright.
La implementación y las pruebas las realizan agentes. Las decisiones humanas
de validación, integración y cierre permanecen activas.

## Límites operativos

El puente privado depende de los modelos y la sesión del repositorio MCP-SDD.
El rol host necesita permisos para bloquear las filas de proyecto y cambio,
actualizar el estado y la fecha del proyecto y escribir la auditoría. La prueba
de integración muestra los permisos usados en la base temporal. No se cambiaron
permisos en la base habitual. El registro admite proyectos Git de distintos
lenguajes, pero el verificador integrado se ha probado con Node.js.
Los reintentos conservan worktrees y ramas que pueden ocupar espacio.
