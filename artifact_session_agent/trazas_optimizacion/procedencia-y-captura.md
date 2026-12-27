# Procedencia y captura de evidencia para optimización

## Resultado de la revisión del código

La captura existente aporta buena correlación por requisito, sesión y ciclo, pero la vista previa inicial **no era suficiente** para evaluar una skill ni consolidar las tres fuentes solicitadas. Se implementó `collectOptimizationEvidence()` y el endpoint de vista previa ahora integra sesiones, `verificationAttempts`, rechazos y pasos de refinamiento. La cobertura se marca `partial` o `interrupted` cuando faltan fuentes o están truncadas. Sigue sin ser una evaluación causal de skills.

| Fuente SDD v4 | Evidencia que existe | Uso correcto en el análisis | Falta para una traza completa |
|---|---|---|---|
| Sesión `execute-agent` | `AgentSession`: ID, requirement/project, agente/fase, estado, attempt, task ID/key, timestamps, `skillDecision`, tool trace y truncado. | Evaluación de sesión y asociación con tarea/intento; el host declara `completed`, `blocked` o `error`. `skillDecision` prueba resolución/entrega y versión/digest, no obediencia ni uso causal. | Distinguir `selected`, `delivered` y `observed_use`; la última no se deduce de la primera. Enlazar la evaluación a pruebas posteriores y a artefactos protegidos por digest. |
| Sesiones de test-agent | Sesiones `phase=testing`, tareas y marcas de sesión; `testAuthors()` las relaciona con tareas. | Identificar quién añadió/ejecutó pruebas y qué tarea cubrían. | Un ID de sesión no acredita que una prueba pase: usar el verificador determinista del host. |
| Test no superado | `GraphState.verificationAttempts` aporta attempt, árbol, rubric, `FAIL/PASS` y disposition; `checks` aporta node, conclusión, code, summary y hora. `verificationOutput` conserva salida agregada en el checkpoint. | El colector crea `test_run_failed`/`test_run_passed`, extrae identificadores de formatos TAP, pytest, unittest y Jest solo del último output, y guarda digest del output. Los intentos anteriores mantienen detalle `unavailable`. | `VerificationAttempt` no tiene test-case IDs ni diagnósticos por caso. La extracción por regex es orientativa y no sustituye un artefacto estructurado sanitizado del runner. Si no se extrae, se registra `failedCaseDetails=unavailable`; no se inventan casos. |
| Corrección/rechazo del usuario | `RequirementWorkflowService.reject()` requiere feedback, LangGraph lo conserva en `rejectionReason` y agrega un evento de aprobación/rechazo. Los rechazos de SPEC/plan también guardan motivo. | Vincular el feedback al gate, artefacto y siguiente intento de `execute-agent`; mantener el texto como entrada del usuario, separado del diagnóstico del agente. | La ruta local `/api/requirements/:id/reject` no guarda un actor/principal autenticado en el evento. Su identidad no se puede afirmar como Pedro a partir del campo `feedback`; hoy solo se sabe que llegó por el host mono-usuario. |
| Ampliación de requisito | En el refinamiento, `RefinementHistory/Step` conserva sesión, intento, iteración, hallazgos, pregunta, adición, decisión, versión/revisión y estado. El límite MCP usa `HostPrincipal`, digest de snapshot y registra decisión/actor; una aprobación crea el requisito de ampliación y actualiza la aprobación de requisitos. | El colector registra los pasos con pregunta, decisión, versión/revisión y resumen sanitizado. | Conservar también referencias estables a IDs de findings y eventos canónicos MCP; la proyección local de refinamiento contiene listas de texto y no basta como única fuente de verdad. El actor proyectado se marca `unverified`. |
| Outcome hacia skill_registry | La cola tiene idempotencia, hash, entrega/reintentos. | Entrega técnica de eventos resumidos después de construir un outcome correcto. | El recorder actual fija `used=false`, `simulated=true`, `delivery=simulated`, `evidenceRefs=[]`; pone `NOT_RUN` para sesión completada y `BLOCKED` para otros estados. No usar esos campos como evaluación de skill/test ni como prueba de entrega/uso. |

## Contrato de evento optimizado

Cada evento es una proyección mínima y sanitizada del origen. No se copian prompts, output completo, argumentos de herramientas, cadenas de entorno ni rutas privadas. El registro conserva referencias y digests para recuperar detalle bajo controles del host.

```json
{
  "schema": "sdd.skill-optimization-evidence.v1",
  "eventId": "sha256-derived-id",
  "kind": "agent_session_evaluated | test_run_failed | test_run_passed | test_run_not_run | user_feedback | requirement_amendment",
  "source": {
    "system": "agent-session | langgraph-checkpoint | mcp-sdd",
    "recordId": "source-record-id",
    "fieldPath": "typed-field-or-artifact-reference",
    "observedBy": "host | mcp-host",
    "contentDigest": "sha256:..."
  },
  "correlation": {
    "projectId": "...",
    "requirementId": "...",
    "changeId": "...",
    "runId": "...",
    "attempt": 2,
    "taskId": "...",
    "taskKey": "...",
    "sessionId": "...",
    "phase": "execution | testing | ..."
  },
  "skillResolution": {
    "status": "selected | none | unresolved | unavailable",
    "delivery": "confirmed | simulated | unavailable",
    "revision": 17,
    "versions": [{"id":"...","digest":"..."}],
    "observedUse": "not_proven"
  },
  "facts": {},
  "sensitivity": "sanitized-summary | restricted-reference"
}
```

`facts` depende de `kind`:

- `agent_session_evaluated`: sesión, phase, agentName, status, intento/tarea, timestamps, capture completeness, conteos de llamadas por tipo/resultado, `toolTraceTruncated`; no incluir texto de prompt/output. Evaluación del run va en un objeto aparte y sus señales se etiquetan como observación o hipótesis.
- `test_run_failed`/`test_run_passed`/`test_run_not_run`: check/ref estable, intento, árbol de trabajo (digest), rubric, disposition, resultado, tests/casos fallidos estructurados si disponibles, digest/ref del informe de test y método de extracción.
- `user_feedback`: evento de rechazo/corrección, gate y artefacto afectado, summary sanitizado y referencia/digest del feedback bajo acceso controlado. `actorStatus` debe decir `authenticated` o `unverified`; no completar actor por inferencia.
- `requirement_amendment`: proposal/question ID, snapshot digest visto, actor emitido por MCP, approve/reject/pending, ID de ampliación, spec/task versions y revisiones anteriores/nuevas, y texto agregado como referencia protegida.

## Reglas para evaluación y enlace causal

1. Los hechos del host y MCP se guardan separados de las evaluaciones de agentes. Un agente puede proponer la clase de error; no puede cambiar resultado, actor, fase ni decisión canónica.
2. No afirmar `skill_used` solo porque se resolvió o entregó una skill. Usar `skill_resolved` y `skill_delivered`; `observed_use` queda `not_proven` salvo evidencia independiente definida por el runtime.
3. Una sesión `execute-agent` se enlaza por `sessionId + requirementId + taskId + attempt + phase`, luego con `verificationAttempt`/check del mismo árbol o con feedback que originó el reintento.
4. El fallo y la corrección deben conservar IDs distintos. Orden causal esperado: verificación FAIL → decisión/feedback o ampliación de usuario → sesión de ejecución nueva → verificación posterior. Si faltan IDs u orden temporal, se muestra correlación parcial.
5. El test no superado solo se atribuye a un caso concreto cuando el host lo puede extraer y referenciar. Si el resultado disponible es agregado, se registra el agregado y queda `failedCaseDetails=unavailable`.
6. El mismo evento fuente genera el mismo ID idempotente. Si un ID ya existe con digest distinto, se marca conflicto y no se sobrescribe.
7. El análisis de si la skill contribuyó al fallo es hipótesis con evidencia a favor/en contra, no un hecho. Para medir mejora, ejecutar base y candidata con tareas y verificadores equivalentes.
8. Cobertura por run declara sesiones esperadas/recibidas, intentos esperados/recibidos, feedback/amendment incorporados, truncados y referencias ausentes. Cualquier ausencia limita la conclusión.

## Proyección y acceso

El colector corre en el host y lee almacenamiento interno (sesiones SQLite/checkpoint) más la proyección de refinamiento disponible. No debe usar el endpoint público de sesiones como fuente completa: `humanSessionView()` elimina `prompt` y `output`, y la ruta de tool-traces solo proyecta llamadas resumidas. El colector construye una proyección sanitizada que sí conserva IDs, hashes y estado de captura. La ruta de vista previa exige sesión terminada, valida proyecto/requisito y permanece tras la bandera `SDD_SKILL_OPTIMIZATION_PREVIEW`.

La vista previa existente se sustituyó por agregación de estas fuentes. Una cobertura `complete` solo indica que las fuentes locales esperadas están presentes; no significa que el uso de skill esté probado. El campo `observedUse` permanece `not_proven`. El endpoint tampoco envía correo ni publica resultados: devuelve una vista previa local para revisión.

## Referencias de implementación revisadas

- `packages/domain/src/index.ts`: `AgentSession`, `SkillDecision`, `VerificationAttempt`, `CheckReceipt`, `RefinementHistory/Step`.
- `packages/backend/src/agents/sessions-traces/tool-trace.ts`: categorías de herramienta y resultado, sin parámetros/output.
- `packages/backend/src/factory_software/orchestration/nodes/verify.ts`: resultado determinista y salida agregada del verificador.
- `packages/backend/src/flow_sdd/application/requirement-workflow-service.ts`: rechazo y sincronización de checkpoint.
- `packages/backend/src/agents/adapters/refinement/backend.py` y `python-bridge.ts`: proyección limitada de pasos de refinamiento.
- `packages/backend/src/agents/adapters/refinement/mcp_scope.py`: decisión de host autenticada y snapshot digest de la ampliación.
- `packages/backend/src/factory_software/http/observability-routes.ts`: vista previa actual incompleta y exposición resumida de tool-traces.
- `packages/backend/src/skill-registry/outcome-runtime.ts`: los outcome-event actuales no son evaluación real de sesión/skill.
