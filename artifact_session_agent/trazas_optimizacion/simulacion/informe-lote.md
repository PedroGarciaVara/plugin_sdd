# Informe simulado · `mail-sim-2026-12-27-001`

**Origen:** adjuntos de correo ficticios  
**Estado global:** 4 analizados y esperando revisión · 0 en cola · 1 en cuarentena  
**Envío de correo:** `simulation_only`; no se envió ningún correo  
**Decisión humana:** pendiente de Pedro  
**Skills modificadas/publicadas:** ninguna

## Lo que vería Pedro en la página

| Traza | Fase principal | Resultado | Estado de tratamiento | Propuesta |
|---|---|---|---|---|
| `trace-001-success` | requisitos → planificación → pruebas → documentación | `PASS` | Analizada · revisión pendiente | No crear cambio aún; patrón positivo de trazabilidad de extremo a extremo |
| `trace-002-recovery` | pruebas → implementación → pruebas | `FAIL` y luego `PASS` | Analizada · revisión pendiente | `proposal-demo-001`, pendiente de aprobación |
| `trace-003-new` | implementación → pruebas | `NOT_RUN` | Analizada · revisión pendiente | Sin propuesta; falta ejecutar la verificación |
| `trace-004-invalid` | sin análisis | no evaluado | Cuarentena | Formato contiene versión de esquema no admitida |
| `trace-005-amendment` | ejecución / refinamiento | decisión MCP `approve` | Analizada · revisión pendiente | Ampliación autenticada enlazada; no se infiere cambio de skill |

## Análisis consolidado simulado

### Clave de implementación candidata

En `trace-001-success` y `trace-002-recovery`, la verificación final queda enlazada con la corrección de implementación y la skill de pruebas. Para SDD v4 conviene que cada requisito de aceptación tenga un ID y una prueba asociada antes de iniciar la verificación final. Esta clave se apoya en una traza completa y una recuperación; se presenta como candidata, no como regla aprobada.

### Propuesta `proposal-demo-001`

- **Skill afectada:** `sdd-task-planning@1.4.0`, digest `sha256:demo-a11ce002`.
- **Evidencia:** `trace-002-recovery`, `evt-021` (verificación `FAIL`, caso AC-07), `evt-022` (feedback de usuario con actor local no verificado), `evt-023` (sesión nueva de `execute-agent`) y `evt-024` (reverificación `PASS`).
- **Cambio sugerido:** añadir un paso que compruebe que cada criterio de aceptación está vinculado a una tarea o prueba, y que señale el criterio sin cubrir antes de pasar a implementación.
- **Tipo:** mejora de procedimiento; no cambia el alcance ni los gates de aprobación.
- **Validación propuesta:** un caso con criterio sin enlace debe bloquear; el mismo caso enlazado debe permitir continuar; una especificación con varios criterios conserva su correspondencia uno a uno.
- **Riesgo/contraargumento:** una traza no demuestra que la omisión sea sistemática ni que la skill seleccionada causara el fallo; buscar más ejecuciones y no publicar todavía sin la decisión de Pedro.
- **Estado:** `pending_owner_review`. El agente no ha escrito en el catálogo.

## Corrección y ampliación de requisitos

`trace-002-recovery` conserva el feedback que antecedió al reintento, pero marca `actorStatus=unverified`: la API local de rechazo no adjunta un principal autenticado al evento. `trace-005-amendment` representa el caso distinto de una ampliación aprobada por el host MCP: conserva `questionId`, `snapshotDigest`, actor autenticado, ID de ampliación y revisiones/versiones anterior/nueva. El primer registro no se atribuye a Pedro por inferencia; el segundo toma identidad de la decisión canónica MCP.

## Resultado por worker ficticio

1. `success-analyst` identificó la cadena de éxito de `trace-001-success`.
2. `error-analyst` enlazó fallo, corrección y reverificación en `trace-002-recovery`.
3. `skill-matcher` vinculó eventos a IDs, versiones y digests sin tomar decisiones editoriales.
4. `consolidator` agrupó el patrón, conservó la limitación de muestra y preparó una propuesta.
5. El host marcó las cuatro trazas válidas como `review_pending`; solo el host puede emitir esa transición.

Estos workers son roles descritos para la simulación; no son ejecuciones reales de agentes. La tercera traza sí fue analizada: al no haber verificación, no se infiere que la skill falló ni se crea propuesta. La cuarta queda en cuarentena hasta que el emisor vuelva a generar un adjunto con esquema compatible. Tras corregirla se incorpora como nueva recepción relacionada, nunca se altera en sitio el original.

## Qué ocurre después

Los dos desenlaces ficticios de Pedro están guardados en `escenarios/aprobada/` y `escenarios/rechazada/`. Son ramas independientes desde el mismo estado `pending_owner_review`; no se ejecutan juntas en producción. La aprobación crea, valida y publica `1.4.1` en un catálogo PostgreSQL temporal; la revisión 17 conserva `1.4.0`. El rechazo cierra la propuesta sin crear versión ni revisión nueva. Ambos SQL hacen `ROLLBACK`, así que no persisten en el catálogo real.
