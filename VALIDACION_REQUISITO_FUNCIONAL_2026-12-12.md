# Validación con requisito exclusivamente funcional

Petición introducida en una sesión nueva de `@sdd`:

> Para plugin_sdd, crea un requisito nuevo: quiero dos utilidades de consola en Python, una que muestre Hola mundo y otra que sume dos numeros enteros. Guardalas en una carpeta nueva.

La petición no indica cantidades de especificaciones, tareas o tests, ni fases,
runners, metadatos o instrucciones de validación del harness. Codex introduce la
petición y registra la aprobación humana del requisito desde el diálogo de VSCode;
Copilot y el host generan los artefactos y ejecutan las etapas restantes.

## Ciclo GUI-RUNNERS-20261212-022 · versión 0.0.66

Resultado observado automáticamente: un requisito, una especificación aprobada,
un plan aprobado, dos tareas ready sin dependencias y siete tests de catálogo.
La spec solo referencia al requisito en metadata; no contiene un contrato de
cantidades solicitado desde el chat.

El agente de tests terminó, pero el host rechazó el catálogo con
`TEST_COVERAGE_INCOMPLETE: TASK-CLI-HOLA-01`. Faltaba cubrir literalmente el criterio
de ubicación en los tests cuya tarea primaria era saludo. Un test final propiedad
de suma que incluye saludo en additional_task_ids no cubre los criterios primarios
de saludo. También debe respetarse la cobertura primaria de cada tarea para los
criterios de cardinalidad compartidos.

El flujo quedó bloqueado con cero preparaciones, cero evidencias de autoría y cero
runs. Los archivos de producto seguían sin existir. No hubo falso éxito ni
implementación con cobertura incompleta.

Corrección implementada para 0.0.67 / Agent Plugin 0.0.50: precisar la asociación primaria en los agentes e introducir
reparaciones automáticas acotadas, autorizadas únicamente por el diagnóstico de
cobertura del host. Cada intento usa una delegación nueva y se vuelve a verificar;
no se cambian criterios ni políticas y se conservan IDs e historial de revisiones.
La cancelación del host debe impedir nuevos intentos y preservar el estado UI.

La revisión de Codex ajustó la clasificación al mensaje real del backend
(`TEST_COVERAGE_INCOMPLETE: <task_key>`), eliminó estados de respuesta inexistentes,
conservó el diagnóstico de intentos fallidos y comprobó que un error del SDK no
autoriza reparaciones. Se prueban cancelación durante verificación y entre intentos,
delegación fresca obligatoria, agotamiento del límite y estado verifying del
controlador real antes de la decisión del host. Suite completa: 237 aprobadas,
tres omitidas y cero fallos, con backend desechable y Chromium real.

Evidencias locales excluidas de Git:
`plugin_sdd_v02-main/test-results/functional-only-20261212/`.
Se conservan petición, diálogo de aprobación, snapshots canónicos, metadatos SDK
filtrados y captura de la GUI bloqueada; no se guardan razonamientos privados SDK.
