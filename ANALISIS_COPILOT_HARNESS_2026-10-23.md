# Harness SDD: revisión de Copilot y primer incremento

Fecha: 23 de octubre de 2026. Fuente local: extensión 0.0.31 y Agent Plugin
0.0.23; incremento preparado: 0.0.32 / 0.0.24. No se ha actualizado el SDK
ni se ha modificado la BD operativa o instalado los paquetes en el perfil.

## Novedades verificadas y decisión

| Capacidad actual | Aplicación a SDD |
| --- | --- |
| Sesiones con varios chats, cada chat con historial propio, workspace compartido | Pasar encargos autocontenidos con IDs/versiones; un chat adicional no aísla código ni hereda contexto. |
| Coordinación entre sesiones: enumerar, crear, consultar contexto y enviar seguimientos en harness compatibles | Evaluar después de disponer de reserva atómica y recuperación. No incorporarlo a la allowlist por defecto. |
| Agentes personalizados y subagentes; herramientas y controles dependen del harness | Mantener coordinador y tres roles existentes; verificar cada adaptador por separado. |
| Handoffs documentados para Local | No usarlos como motor de automatización del harness Copilot. |
| Hooks por agente en Copilot, con limitación de conversión de agentes aportados por plugins en VS Code | Mantener gates reales del controlador SDK y backend; no basar garantías en hooks declarativos del plugin. |
| Agent Plugins y customizaciones por harness | Mantener identidad y distribución actuales; no añadir otro servidor MCP duplicado. |

Fuentes primarias consultadas:
- [Sesiones y chats](https://code.visualstudio.com/docs/agents/concepts/sessions).
- [Agentes personalizados](https://code.visualstudio.com/docs/agent-customization/custom-agents).
- [Subagentes](https://code.visualstudio.com/docs/agents/run/subagents).
- [Referencia de agentes y hooks aportados por plugins](https://code.visualstudio.com/docs/agents/reference/custom-agent-file-reference).
- [Agent Plugins](https://code.visualstudio.com/docs/agent-customization/agent-plugins).
- [Hooks](https://code.visualstudio.com/docs/agent-customization/hooks).

Las capacidades de la documentación de VS Code no prueban que el SDK fijado
exponga las mismas APIs. La migración a AHP y la actualización del SDK siguen
requiriendo un experimento y las pruebas de frontera del plan anterior.

## Flujo configurado

Usuario y requirements-agent concretan y persisten requisitos → usuario aprueba
el conjunto versionado en el host → requirements-agent crea/promueve specs →
task-plan crea tareas, dependencias y verificaciones/promueve planes →
coordinador consulta get_next_task → execute-agent realiza UNA tarea →
coordinador relee estado/evidencia → siguiente tarea → validación final humana.

MCP-SDD mantiene IDs, versiones y estados canónicos. La respuesta de un agente
es un informe, no una transición confirmada. Los conflictos de versión, falta de
evidencia y repetición sin progreso detienen la rama afectada. NO_READY_TASK
exige inspeccionar todas las tareas: no equivale a finalización. El backend
considera done/skipped al evaluar dependencias; las omisiones deben quedar
visibles y no se presentan como implementadas.

## Cambios del incremento

- Protocolo de delegación, relectura, continuidad y reanudación en el coordinador.
- Tools nativas get_next_task/get_task_context para el coordinador.
- Tools nativas create_task_dependency/create_verification_step para planificación.
- Contrato de tarea única, versiones y evidencia en ejecución; lectura nativa de
  get_verification_context. Eliminadas del ejecutor nativo create_verification_step
  y record_risk, que no pertenecían a su allowlist SDK.
- README con arranque y límites. Nuevas versiones de ambos paquetes y lockfile.

## Trabajo necesario para el objetivo operativo completo

1. Verificar preflight y roles de BD del host en la instalación real. Los bloqueos
   históricos de permisos/autenticación se describen en el README; no se han
   revalidado aquí y no se asumen resueltos.
2. Probar en BD desechable el recorrido requisito → aprobación de prueba → specs
   → planes con dependencias → dos o más tareas con checks → informe. Conservar
   IDs de sesión, llamadas MCP y relecturas. Separar esa evidencia de las pruebas GUI.
3. Añadir reserva atómica de tarea (owner/run, vencimiento, versión), liberación
   y reconciliación tras cancelación/reinicio antes de permitir varios coordinadores.
   get_next_task actual solo lee; expected_version evita ciertas carreras de escritura,
   pero no constituye una reserva durable.
4. Implementar y probar un scheduler del host que use las transiciones canónicas,
   persista cursores/intentos y detenga ciclos sin progreso. El prompt actual guía
   el bucle del modelo; no garantiza ejecución desatendida después de reiniciar.
5. Completar recibos confiables, snapshot de código y candidato final inmutable
   previstos en PLAN_FASES_HARNESS_SDD_2026-10-01.md. El cierre done actual comprueba
   transiciones y hallazgos críticos; no prueba por sí mismo que pasaron los tests.
6. Instalar los dos paquetes y probar por separado @sdd SDK y Agent Plugin nativo
   en GUI autenticada. El broker de checks pertenece al SDK; no se presume que el
   plugin nativo pueda usarlo. No declarar completado el objetivo hasta ese recorrido.

## Verificación realizada

- TypeScript: typecheck y compilación correctos.
- Suite Node 22.23.3: 136 casos, 133 correctos, 3 omitidos, 0 fallos.
- Primer intento bajo Node 18: Playwright rechazó la versión del runtime;
  se repitió la suite con el Node 22 disponible, sin cambiar dependencias.
- ZIP Agent Plugin 0.0.24 generado.
- VSIX 0.0.32 generado y verificado: integridad de release y carga desde el
  paquete de MCP SDK 1.31.0, Copilot SDK 1.0.14 y sql.js 1.14.2 correctas.
- No se ejecutó el recorrido real Copilot/PostgreSQL ni la prueba GUI. Los
  tests locales no acreditan recuperación durable, aislamiento entre sesiones
  ni ejecución de todas las tareas del proyecto.

## Estado tras ejecutar los pendientes

La implementación, instalación y verificación nuevas se recogen en
[VERIFICACION_HARNESS_2026-10-23.md](VERIFICACION_HARNESS_2026-10-23.md).
El scheduler del host, reservas y candidatos ya están implementados; los límites
del incremento 0.0.32 describen el estado anterior. Permanecen explícitos el
bloqueo administrativo de roles productivos, la configuración de checks por
proyecto y los límites de aislamiento/cuotas OS de la arquitectura original.
