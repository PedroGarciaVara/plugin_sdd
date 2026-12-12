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

## Ciclo GUI-RUNNERS-20261212-023 · versión 0.0.67

Sesión nueva, misma petición exclusivamente funcional y aprobación del requisito
desde el diálogo humano. El resto del flujo lo completaron Copilot y el host:

- Una spec aprobada, con execution_contract vacío, sin cantidades impuestas.
- Un plan aprobado y dos tareas independientes, sin aristas de dependencia.
- Cinco tests de catálogo con cobertura primaria completa; no hizo falta reparación
  adicional en este ciclo. El caso 022 se conserva como evidencia del fallo previo.
- Dos sesiones independientes de autoría prepararon los cinco archivos antes del
  inicio del run. Los cinco resultados iniciales fueron fallos funcionales esperados
  por ausencia de producto, sin errores de infraestructura.
- Dos workers implementaron saludo y suma. Ambas tareas terminaron done y el run
  a5ba4600-1f0f-4f57-b812-83c74e2212b9 completó sus dos reservas.
- Nueve receipts del host pasaron: cuatro checks de tarea y cinco al cierre sobre
  el snapshot final, incluida la cardinalidad conjunta de los dos scripts.
- Los cinco archivos de test conservan el SHA256 sellado antes de implementar.

La cobertura incluye stdout/salida correcta, aridad 0/1/3, operandos no enteros en
ambas posiciones, cero, signos, cancelación de opuestos y magnitudes positivas y
negativas >=2^64. Producto generado: cli_tools_req_023/hola_mundo.py y
cli_tools_req_023/suma_enteros.py. No se editaron artefactos canónicos mediante SQL.
Los cinco archivos de prueba y las dos utilidades de este ciclo fueron creados por
Copilot a través del harness.

La GUI muestra cero sesiones activas y ambas tareas validadas por checks del host.
No se realizó aceptación final humana. Los conteos anteriores son resultados
observados, no instrucciones suministradas en el requisito.

Evidencia posterior a la corrección: subdirectorio after-fix, con auditoría temporal
de preparación previa, integridad de artefactos, catálogo y receipts completos.

Evidencias locales excluidas de Git:
`plugin_sdd_v02-main/test-results/functional-only-20261212/`.
Se conservan petición, diálogo de aprobación, snapshots canónicos, metadatos SDK
filtrados y captura de la GUI bloqueada; no se guardan razonamientos privados SDK.
