# Contrato de tareas independientes · 11 de diciembre de 2026

Autenticación: la CLI efectiva usaba una cuenta Free distinta de la cuenta de
trabajo indicada por el usuario. Tras autorización oficial por dispositivo,
CLI y getAuthStatus del runtime empaquetado confirman la cuenta de trabajo;
la consulta mínima devuelve DISPONIBLE. Los nombres de cuenta quedan solo en
las evidencias locales excluidas de Git. No cambia la cuenta de GitHub CLI.

## Ciclo GUI 018

Requisito nuevo creado por Copilot y aprobado desde el diálogo humano de VSCode.
Spec aprobada y plan con dos tareas ready. Se detectó una dependencia interna
incompatible con la independencia explícita; se detuvo el harness con cero tests
y cero runs de implementación. No se editaron artefactos canónicos para arreglarlo.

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
