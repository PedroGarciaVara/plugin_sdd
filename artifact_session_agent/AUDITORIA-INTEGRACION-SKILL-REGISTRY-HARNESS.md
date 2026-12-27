# Auditoría de integración Skill Registry y `test_harness_4`

## Resultado

La arquitectura vigente separa dos agentes SDK. `context-builder-agent` recibe contexto del proyecto y objetivo de etapa, consulta `codebase-memory-mcp` con herramientas de lectura y construye un resumen. `skill-registry-agent`, sin herramientas MCP, recibe ese resumen, el objetivo y hasta 40 candidatos de varias áreas y elige de cero a tres IDs. El backend valida que los IDs estén en el pool, junto con presupuesto, dependencias y conflictos. Después lee los documentos fijados por revisión, aplica scope y digest, y entrega cuerpos usando el rol `sdd_registry_delivery`. El adaptador de Copilot incorpora resumen y skills elegidas a la sesión del agente de fase. El texto de tarea enviado al executor no contiene cuerpos de skills duplicados.

La confirmación `delivery=confirmed` se guarda cuando el catálogo temporal del agente recibe el documento. El runtime fixture conserva `delivery=simulated` y no se presenta como prueba de canal Copilot.

## Ejercicio

El fixture `skill-harness-v1.json` define el proyecto `test_harness_4` y cinco skills de fase: requirements, planning, execution, testing y documentation. Cada una tiene `Cuándo usar` con la frase `Siempre en el skill registry`.

El E2E crea un proyecto aislado, registra y valida el requisito, inicia LangGraph, verifica `spec.md`, `task_plan.md`, implementación, README, pruebas y llegada al gate de aprobación humana. No aprueba ni fusiona automáticamente.

## Canal de entrega

1. `SkillResolver` determina capacidades y versiones desde el snapshot publicado.
2. `postgresSkillDocumentDelivery` vuelve a comprobar revisión, proyecto, fase, nodo, dominio, digest, dependencias y revocación antes de recuperar cuerpos.
3. `AgentRuntime` añade los documentos al archivo temporal `.github/agents/<agent>.agent.md` bajo `Instrucciones fijadas de skill_registry`.
4. Copilot CLI recibe ese catálogo temporal junto con `--agent <agent>` y el prompt de tarea por `-p`.
5. Si la lectura o escritura del catálogo falla, la entrega se marca `unavailable` y no se declara confirmada.

Las instrucciones de custom agent son el canal de sistema disponible para Copilot CLI en este runtime. No se afirma que exista un campo `system` separado en la solicitud `-p`.

## Verificaciones ejecutadas

- `npm run typecheck`: correcto.
- `npm run build`: correcto.
- `npm test`: 63 pruebas backend y 11 de dominio correctas.
- `npm run test:registry`: 5 pruebas, incluyendo el recorrido de cinco skills con rol de entrega, correctas.
- E2E aislado `test_harness_4`: 1 prueba correcta, incluyendo las aprobaciones independientes de SPEC y plan y el gate humano final.
- `git diff --check` sobre los archivos de este cambio: correcto.

## Límites

El E2E `test_harness_4` usa `SDD_MCP_TEST_MODE=1` y los agentes fixture para no contactar Copilot ni MCP canónico. La prueba de Postgres sí ejecuta catálogo, selección y recuperación con el rol de entrega real del esquema local desechable. La inyección a la definición temporal de Copilot se cubre en una prueba unitaria; no se ejecutó una llamada facturable a Copilot.

## Verificación posterior en una sesión real de Copilot

Después de esa suite se inspeccionó la base E2E: todas las sesiones del proyecto `test_harness_4` tenían `runtime=fixture`, sin `skillDecision`. Por tanto, en el E2E original no se añadió ninguna skill a Copilot.

Se ejecutó una sesión Copilot aislada con una skill objetivo seleccionada (`web.calculator.testing`, revisión 902) y entrega confirmada. La respuesta final de Copilot fue `SKILL_REGISTRY_SYSTEM_CHANNEL_7B4C`, un marcador presente solo en las instrucciones de sistema del agente temporal. IDs: sesión SDD `c481eb50-fa26-4dda-ba8b-95684ae502e5`, sesión Copilot `1e259588-4c79-47db-8ac3-19e23e933147`.

También se ejecutó el nuevo flujo completo del agente de contexto con dos candidatos. Consideró `calculator-testing-v1` y `api-pagination-v1`, eligió solo `calculator-testing-v1`, construyó un resumen de etapa y entregó la skill al agente de fase. Copilot respondió `CALCULATOR_SKILL_CONTEXT_AGENT_903`, marcador presente solo en las instrucciones de sistema de la skill elegida. Sesión SDD `ca1de9e0-f7ee-4797-9a36-1b846d32e59a`, sesión de selección `4f9d6e93-7ddf-4879-b0c2-c0e8a88df3c1`, sesión Copilot de fase `ac16818e-9591-4fa8-9a25-85e51a17df5a`. Es una verificación real del selector y canal, con catálogo de prueba inyectado; el E2E completo del proyecto aún usa fixtures.

## Validación E2E real iniciada

Se añadió `npm run test:e2e:real-skills`, que levanta un PostgreSQL efímero, publica una skill para cada fase, inicia un backend Playwright aislado y usa MCP fixture junto con agentes Copilot reales. La configuración informa el runtime efectivo en `/api/health`; el test exige `runtime=copilot`, selector `skill-registry-agent`, IDs separados para las sesiones de contexto y skills, revisión publicada, versión esperada y `delivery=confirmed`.

La primera corrida llegó a las cinco fases reales y produjo artefactos con marcadores únicos en SPEC, plan, implementación, testing y documentación. La verificación falló porque el proyecto generado dependía de Playwright 1.57 y no estaba instalado su Chromium build 1200. Se instaló esa versión y se volvió a ejecutar `npm test` sobre el worktree real: 10 pruebas de lógica y 9 de navegador pasaron.

Una corrida posterior del E2E recorrió Copilot real por las cinco skills. En el proyecto generado, una prueba de teclado esperaba `sqrt(9` mientras la interfaz producía la expresión equilibrada `sqrt(9)`. El verificador marcó la suite como bloqueada y LangGraph inició el ciclo de corrección; la prueba E2E excedió su timeout de 20 minutos durante esa repetición. Se ajustó la skill de testing del fixture para establecer esta expectativa observada. Aún falta una corrida E2E completa que termine en el gate humano y escriba el reporte JSON de éxito.

El sandbox también se ajustó para permitir que Copilot registre estado de sesión en `~/.copilot`, manteniendo el worktree como área de trabajo del agente. PostgreSQL, typecheck y pruebas unitarias del repositorio pasan después de estos cambios.
