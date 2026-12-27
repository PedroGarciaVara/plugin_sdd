# Auditoría FACTORY-COPILOT — SDD_v4

> Diagnóstico inicial anterior a la implementación. Consulta [el estado actualizado](SOFTWARE-FACTORY.md).

## Riesgos concretos
1. **Enriquecimiento débil de requisitos:** `validateRequirementText()` solo exige >=10 caracteres; `"Como"`, `CUANDO` y `DEBERÁ` son advertencias no bloqueantes. Un requisito incompleto puede producir spec y plan plausibles (`packages/domain/src/index.ts`, `packages/backend/src/validation-nodes.ts`).
2. **No existe edición/amendment incremental:** crear/validar/iniciar son los únicos cambios de requisito visibles; no hay endpoint PUT ni estado de enmienda. Cambiar texto tras crear requiere reemplazar el run o modificar datos fuera de API (`packages/backend/src/server.ts`).
3. **Spec puede sustituir por silencio:** `parse_spec` pide al agente sustituir cualquier spec anterior y `readArtifact` acepta un único archivo encontrado. No hay diff semántico previo ni verificación de FR/AC conservados (`packages/backend/src/workflow-graph.ts`, `packages/backend/src/agent-runtime.ts`).
4. **Validación de requisito desconectada del spec:** `validate_requirement` valida `requirementText`, no que el `spec.md` generado conserve objetivos, actores o restricciones. Los warnings pueden desaparecer sin bloquear (`validation-nodes.ts`, `domain/src/index.ts`).
5. **Task-plan derivado sin contrato estructurado:** `materializeTasks()` interpreta Markdown; cambios de formato pueden perder tareas, checks o dependencias sin fallo temprano (`mcp-traceability.ts`, `artifact-generator.ts`).
6. **Verificador dependiente de texto TAP-like:** cuenta pruebas mediante patrones `# pass/# fail`, `passing/failing` o `tests:`. Jest/Vitest u otros runners válidos pueden dar cero conteos y bloquear; un runner puede imprimir texto engañoso y pasar (`git-adapter.ts:verifyWorktree`).
7. **Verificador no cubre tipos/build/lint:** solo ejecuta `npm test` o `node --test`; no usa manifest, build, typecheck ni chequeo por tarea. Es posible pasar tests pero no compilar (`git-adapter.ts`, `validation-manifest.mjs`).
8. **Integridad superficial:** exige 3 archivos, un módulo fuente y un módulo test; no valida que los tests prueben el spec ni que `test-results.md` coincida con la salida real (`release-integrity.mjs`).
9. **Max retries puede reescribir el mismo worktree:** cada ejecución en `implement` incrementa `attempt` y verifica; tras agotar, bloquea. No hay snapshot del diff por intento ni rollback limpio de cambios parciales (`workflow-graph.ts`, `validation-nodes.ts`).
10. **Reintento con feedback humano limitado:** el feedback entra en el prompt de ejecución, pero no dispara edición de spec/task-plan ni clasificación de NC. Solo puede influir en implementación (`human_approval` route).
11. **Worktree desde HEAD no recoge cambios locales:** `setupWorktree` usa el repositorio tal cual en HEAD; cambios no committeados en el proyecto principal no forman parte del test/implementación incremental (`git-adapter.ts:setupWorktree`).
12. **Merge/commit de todo el worktree:** `commitWorktree` usa `git add -A`; un agente puede añadir artefactos no previstos. `merge --ff-only` fusiona la rama completa sin segunda comprobación post-merge (`git-adapter.ts:commitWorktree/mergeApprovedWorktree`).
13. **Sandbox de agente incompleto:** `shell(git:*)`, `shell(npm:*)` y `write` están permitidos; solo se niegan push y `rm -rf`. Git `reset --hard`, `clean`, checkout o scripts npm destructivos no están prohibidos por política (`agent-runtime.ts`).
14. **Filtración de entorno amplia:** solo se eliminan `DATABASE_URL`, `MCP_SDD_*` y `NODE_TEST_CONTEXT`; pueden quedar otras claves/variables sensibles en el proceso Copilot (`agent-runtime.ts:runCopilotProcess`).
15. **Reanudación puede quedar desfasada:** `start` detecta stale por ausencia de `projectId/worktreePath`, pero no compara requisito/texto/spec con el checkpoint. Reanudar tras editar texto o cambiar worktree puede mezclar estado antiguo (`server.ts:/start`, `workflow-graph.ts:initialGraphState`).
16. **MCP es autoridad externa en un flujo local:** create/approval/sync puede fallar o devolver trazas obsoletas; un fallback local puede mostrar canvas distinto y el run puede quedar bloqueado/recuperable (`mcp-traceability.ts`, `server.ts:/mcp/*`).

## Nodos críticos
- `bootstrap` → `validate_runtime` → `validate_host`
- `setup_worktree` → `parse_spec` → `validate_requirement`
- `create_task_plan` → `prepare_validation_manifest`
- `implement` → `testing` → `verify` → `validate_release_integrity`
- `human_approval` → `commit`/`implement`

## Tests recomendados
- Brief/draft en tres niveles: vacío, histórico sin AC, especificación completa; verificar bloqueo solo por defectos de requisito, no texto de ejemplo.
- Enmienda: cambio B altera AC, cambio C solo plan, cambio A solo decisión; comprobar que no se pierde FR/AC ni se committea sin re-gate.
- Rebuild incremental sobre repo con cambios no committeados y con cambios previos no relacionados; comprobar base esperada y no pérdida.
- Runners reales: Node TAP, npm test con Jest/Vitest, salida sin conteos, tests 0, fallos 1, artefactos falsos.
- Task-plan: tabla con tareas, Markdown incompleto, dependencia circular, `acceptanceChecks` vacío y materialización MCP.
- Reintentos: fallo 1/2/2, rechazo humano, reanudación tras reinicio SQLite e interrupt ID estable.
- Agente: intenta `git reset --hard`, `git clean`, `git checkout`, variables secretas y acceso fuera del worktree; debe bloquearse o auditarse.
- Release: source/test ocultos, archivo `.zip`, spec/plan vacíos, test-results incoherente y diff sin cambio.
- Commit: archivo generado no previsto, merge no ff, aprobación doble, rechazo sin feedback y aprobación tras reinicio.

## Referencias principales
- `packages/domain/src/index.ts`
- `packages/backend/src/validation-nodes.ts`
- `packages/backend/src/workflow-graph.ts`
- `packages/backend/src/workflow-topology.ts`
- `packages/backend/src/agent-runtime.ts`
- `packages/backend/src/git-adapter.ts`
- `packages/backend/src/server.ts`
- `packages/backend/src/mcp-traceability.ts`
- `packages/backend/scripts/validation-manifest.mjs`
- `packages/backend/scripts/release-integrity.mjs`
