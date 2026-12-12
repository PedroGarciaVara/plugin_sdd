# Contrato de tareas independientes · 11 de diciembre de 2026

Autenticación: la CLI efectiva usaba una cuenta Free distinta de la cuenta de
trabajo indicada por el usuario. Tras autorización oficial por dispositivo,
CLI y getAuthStatus del runtime empaquetado confirman la cuenta de trabajo;
la consulta mínima devuelve DISPONIBLE. Los nombres de cuenta quedan solo en
las evidencias locales excluidas de Git. No cambia la cuenta de GitHub CLI.

## Ciclo GUI 018

Requisito nuevo creado por Copilot y aprobado desde el diálogo humano de VSCode.
Spec aprobada y plan con dos tareas ready. Se detectó una dependencia interna
incompatible con la independencia explícita. Al desactivar el harness, la primera
observación tenía cero tests y cero runs; la comprobación posterior descubrió que
callbacks tardíos reactivaron el flujo y completaron dos tareas, seis tests y un
run. Por tanto, este ciclo no acredita ni la independencia ni una parada efectiva.
No se editaron artefactos canónicos para arreglarlo. La reactivación involuntaria
se incorpora al contrato como regresión de ciclo de vida pendiente de corrección
y nueva validación GUI.

## Corrección delegada

Copilot implementó en worktrees aislados el contrato booleano opcional
metadata_json.execution_contract.tasks_independent. La revisión de Codex devolvió
una prohibición cross-spec no solicitada y dos tests con errores de transacción
y digest; Copilot corrigió ambos. El contrato solo prohíbe aristas internas de
una spec que lo fija en true. Ausencia/false conservan comportamiento histórico;
null y otros tipos inválidos se rechazan. Actualizar metadata válido puede reparar
contratos históricos inválidos.

API de dependencias, verificación del plan, preparación privada y adquisición de
ejecución impiden eludir el contrato. No se necesita migración SQL. Los prompts
conservan independencia explícita y separan test final de dependencia de producto.

## Validación antes de integrar

- 305 tests backend aprobados, 1 omitido, en PostgreSQL desechable y basetemp único.
- 12 nuevos casos focalizados aprobados por Copilot; 9 tests afectados del plugin.
- Codex repitió independientemente la suite backend: 305 aprobados, 1 omitido.
- Compilación Node22, 9 tests plugin y Ruff correctos.
- Revisión por AST confirma que el formateo no alteró métodos ajenos al cambio.

La integración se publica como plugin 0.0.64, Agent Plugin 0.0.48 y MCP-SDD 0.1.12.
El nuevo ciclo GUI se registra al terminar; estas fixtures no sustituyen esa prueba.
Evidencias locales: plugin_sdd_v02-main/test-results/runners-gui-20261211/.

## Ciclo GUI 019 sobre 0.0.64

Copilot creó el requisito nuevo; aprobación humana registrada desde VSCode.
Spec aprobada v3 con tasks_independent=true, expected_task_count=2 y
expected_final_test_count=1. Plan con exactamente dos tareas ready y cero aristas.
Catálogo: tres revisiones python_unittest, dos de tarea y una final conjunta
asociada a ambos IDs. Dos sesiones independientes de autoría entregaron tres
archivos; el host registró fallos funcionales iniciales antes de adquirir el run.
Dos ejecutores implementaron las tareas y el host las marcó done. Run completado
con dos reservas y cinco receipts: dos comprobaciones de tarea y tres finales.
La GUI muestra cero sesiones activas y ambas tareas validadas por checks del host.
No se realizó aceptación final humana.

Limitación encontrada: el prompt heredado añadió al plan y al catálogo la falsa
regla «solo 0+0 produce 0». Se documenta y se corrige en un worktree delegado;
este ciclo acredita independencia y ejecución, pero no cierra la validación del
contenido matemático. Se exige repetir con un requisito nuevo tras la corrección.

## Corrección de ciclo de vida para 0.0.65

Implementación delegada a Copilot y revisada por Codex en worktrees aislados.
El host invalida el ciclo al parar; los callbacks y resultados tardíos no pueden
activar fases nuevas. Reinicio explícito reserva una generación antes del primer
await. Limpieza, scopes, activity y scheduler conservan ownership para que una
operación vieja no altere la nueva. Autor y ejecutor comprueban la generación tras
inspeccionar capacidades y antes de enviar el encargo. No añade aprobación humana
de tareas o tests ni promete revertir herramientas ya confirmadas antes de parar.

Codex repitió 29 pruebas focalizadas, incluyendo controlador real con SDK/VSCode
simulados y awaits diferidos. La suite completa integrada con PostgreSQL desechable
y Chromium real termina con 228 aprobadas, 3 omitidas y cero fallos. La nueva
comprobación GUI de parada/reinicio y el ciclo con oráculo corregido siguen
pendientes; las pruebas de desarrollo no sustituyen esa evidencia.

## Resultado posterior del ciclo GUI 020

Se comprobó la parada durante activación en 0.0.65 y el reinicio explícito. Una
segunda parada ocurrió entre la spec aprobada y la planificación: quedaron cero
planes, tareas, tests y runs; el snapshot permaneció estable durante 78 segundos.
La GUI mostró Interrumpido. Tras activar explícitamente y continuar desde la spec
del Canvas, Copilot generó dos tareas independientes, tres tests y dos preparaciones
previas; ambas tareas terminaron done y los cinco receipts del host pasaron.
No se realizó aceptación final humana.

La revisión del catálogo detectó que los ejemplos grandes rebasaban signed64 pero
no una magnitud de 64 bits. Se corrigieron los prompts y agentes en 0.0.66 / Agent
Plugin 0.0.49, con 229 tests de desarrollo aprobados y tres omitidos. La nueva
comprobación parte de una petición exclusivamente funcional, sin dictar cantidades
de artefactos, siguiendo la corrección de metodología solicitada por el usuario.

El caso HTML 021 quedó con spec y tarea, pero sin catálogo: la generación coincidió
con el scheduler de otro cambio y el host la bloqueó. Conserva sus artefactos para
diagnóstico; no constituye prueba GUI del runner Playwright.
