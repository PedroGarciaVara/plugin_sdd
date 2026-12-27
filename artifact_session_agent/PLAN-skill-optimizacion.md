# skill.optimizacion en SDD_v4

Referencia local `SKOPT-REQ-001`. La descripción funcional consolidada está en [`docs/skill-optimization-feature.md`](docs/skill-optimization-feature.md). Debe registrarse y aprobarse como requisito canónico en MCP-SDD antes de implementar cambios que muten skills o envíen correo.

## Decisiones para revisión

- Exponer el informe desde el backend de SDD_v4, ligado a la identidad del proyecto y las referencias de sesión. El productor es el host. Las observaciones del agente conservan su origen.
- Usar las decisiones y resultados verificados de skill_registry. Guardar identificadores, estados y diagnósticos acotados. El informe excluye prompts, argumentos de herramientas, salidas sin filtrar y secretos. Las fichas de mejora quedan como propuestas.
- Mantener la función apagada si falta configuración. Guardar informes y estados de entrega en el directorio de datos de SDD_v4 con acceso del usuario de servicio. Proponer 30 días de retención configurable. La residencia sigue la instalación del host.
- Presentar la vista previa antes del envío. Requerir confirmación por informe. Representar el estado de transporte por separado del resultado SDD. Planificar reintentos limitados y conciliación de estados inciertos mediante clave idempotente.
- Probar el transporte con un adaptador simulado. El proveedor real, remitente, autorización, límites y política de la organización quedan vinculados a la configuración que apruebe el titular del proyecto.

## Piloto local

SDD_SKILL_OPTIMIZATION_PREVIEW=1 habilita la vista previa agregada para una sesión cerrada en GET /api/projects/:projectId/agent-sessions/:sessionId/optimization-preview. Declara cobertura parcial o interrumpida. El piloto incluye una cola de entrega simulada con aprobación explícita, deduplicación y espera progresiva. Sus estados solo representan simulaciones locales. El transporte real sigue sujeto a las decisiones de proveedor y autorización.

## Base externa incorporada

Se incorporó `Undertone0809/skill-optimizer` (MIT) en `third_party/skill-optimizer-upstream/`, revisión `e56210680e71fb6e91dfde497f9a10bc8af9b121`. Es referencia y materia prima para el análisis, no una integración automática con SDD v4. Adaptar su ciclo de ledger → diagnóstico → propuesta pequeña → evaluación a las trazas del host, el catálogo `skill_registry` y la aprobación exclusiva de Pedro. El benchmark upstream es sintético; validar los candidatos contra casos y verificadores de SDD v4.

## Próximos incrementos

1. Registrar `SKOPT-REQ-001` mediante plugin_sdd y obtener la versión canónica aprobada en MCP-SDD.
2. Completar captura host de uso de skill y su versión por cada fase/ciclo, vinculada a resultado de verificación y cobertura.
3. Crear la UI personal de revisión de trazas, patrones de implementación, propuestas y diffs, protegiendo mutaciones con identidad autenticada del host.
4. Añadir almacenamiento auditable de propuestas, decisiones y evaluaciones; aprobar cada patch antes de persistirlo como versión nueva.
5. Configurar el transporte corporativo de correo con lista cerrada al destinatario indicado, sanitización, idempotencia y observabilidad; sin credenciales versionadas.

## Verificación de procedencia

`trazas_optimizacion/procedencia-y-captura.md` contrasta el diseño con los registros actuales. La vista previa existente solo agrega tool calls fallidas; no debe usarse como traza completa. Para cerrar la brecha se requieren proyecciones sanitizadas desde `AgentSession`, `GraphState.verificationAttempts/checks/verificationOutput`, `rejectionReason` y eventos de workflow, además de decisiones canónicas MCP para ampliaciones. El feedback del endpoint local de rechazo no tiene actor autenticado persistido. La resolución/entrega de una skill tampoco prueba que el agente la usó.
