# Arquitectura objetivo del harness SDD

Definida tras la reauditoría por el subagente de arquitectura GPT-6 Astra y contrastada con la investigación de GPT-6 Luna high. Es un contrato de implementación y aceptación; las capacidades pendientes no se presentan como entregadas.

## Vía principal y límites

La vía principal es `@sdd` en la extensión VS Code. Su controlador crea sesiones Copilot SDK por conversación, compone agentes/instrucciones/skills/plugins/MCP, delega por rol y reconstruye el mismo contrato al reanudar. MCP-SDD es el estado canónico de proyecto, artefactos, versiones y transiciones. El Agent Plugin de VS Code es otro adaptador de host: comparte las reglas de backend, pero sus permisos, sandbox, ciclo de vida y pruebas son independientes de `@sdd`. Codex es un tercer host distinto.

El flujo gobernado es:

```text
preflight → requisitos versionados → decisión humana 1 → spec/plan automáticos
→ edición y checks en ejecutor aislado → candidato final inmutable
→ decisión humana 2 → archivo del candidato aceptado
```

Solo el puente del editor puede solicitar las decisiones humanas. `MCP_SDD_HOST_USER_ID` identifica a quien el host ya autenticó, pero no autentica al proceso que lo envía. El diseño necesita credenciales PostgreSQL distintas para host, MCP y migraciones, además de impedir que el proceso agente lea las credenciales del host o invoque el puente. El rol MCP no debe poder modificar `core.human_validation_event` ni asumir un rol que sí pueda hacerlo. Dos tipos de decisión no significan que una aprobación obsoleta sea válida: una nueva versión requiere repetir la decisión correspondiente.

## Política de capacidades

`CapabilityPolicy` fija `sessionAllowedTools`, `roleAllowedTools`, `explicitDenials`, roots reales del workspace, bindings de MCP/plugins y un digest de la política. Una llamada solo es ejecutable si está en el máximo de sesión y en el conjunto del rol, pasa las guardas de proyecto/fase y no está denegada. El máximo de sesión debe incluir capacidades que los hijos puedan usar aunque el coordinador no pueda ejecutarlas directamente.

El SDK debe recibir `availableTools` y herramientas MCP explícitas; los agentes mantienen sus listas de rol. Descubrir un plugin o una skill no concede permiso de ejecución. El inventario distingue **descubierto**, **admitido** y **activado**. Una tool externa exige admisión por nombre/procedencia. Una skill remota exige origen y ámbito, versión, digest de bytes y recursos, materialización inmutable de `SKILL.md` y política de colisiones que reserve las identidades SDD. La reanudación utiliza exactamente la versión fijada.

La creación y reanudación ejecutan el mismo verificador de agente activo, cuatro agentes y sus tools, skill requerida con ruta/`pluginName`/hash, plugin/version, catálogo y binding MCP, política de permisos y roots. Cuando el SDK no exponga una allowlist efectiva, la aceptación exige instrumentar un intento prohibido y ver su rechazo en la frontera real. Un listado configurado no basta.

## Ejecución técnica

El shell SDK actual permanece bloqueado: un probe de escritura fuera del workspace tuvo éxito aunque se configuró sandbox. `getEnforcementStatus()` del SDK solo comunica si la política administrada exige sandbox y si falló; no prueba que esté activo ni sus límites. Para ejecutar checks sin más aprobaciones humanas se propone un broker aislado fuera del proceso del modelo:

```text
execute_check(task_id, check_id, workspace_revision, idempotency_key) → run_id
get_execution(run_id) → resultado observado + referencias de evidencia
```

El agente no elige montajes, rutas del host, credenciales ni opciones para desactivar aislamiento. El broker ejecuta dentro de un filesystem y red restringidos; escribe el recibo fuera de ese entorno. El backend distingue ese recibo de una afirmación narrativa del modelo. La validación final debe ligar contenido de código, artefactos SDD, checks requeridos y recibos a un candidato inmutable.

## Orden y aceptación

| Prioridad | Entrega | Prueba mínima |
| --- | --- | --- |
| P0 | Máximo global/por rol/MCP y admisión explícita de externos | Intento real de tool ajena al rol y plugin externo rechazado sin efectos |
| P0 | Verificador único al crear/reanudar | Rechaza skill sombreada, tools alteradas y cambio de roots; nueva delegación tras `resumeSession` lee workspace y MCP |
| P1 | Roles y credenciales separados para host/MCP/migración | El rol MCP no puede insertar decisiones; el ejecutor no lee secreto del host |
| P1 | Broker aislado y evidencia técnica | Probes de escritura exterior, secretos, symlinks, hijos, red y cancelación fallan; check permitido pasa |
| P1 | Candidato final y skills remotas fijados | Cambio de cualquier contenido cubierto invalida decisión/reanudación |
| P1 | Computer use en ambos hosts | `@sdd` y Agent Plugin instalados y operativos desde sesiones independientes; resultados separados |

No se acredita presencia humana mediante clics automatizados: los tests del puente usan una base descartable y un principal sintético para comprobar lógica, versiones y permisos. La GUI de producción solo se verifica sin pulsar las dos decisiones.

Fuentes primarias consultadas: [Copilot SDK Node](https://github.com/github/copilot-sdk/blob/main/nodejs/README.md), [hooks SDK](https://github.com/github/copilot-sdk/blob/main/docs/features/hooks.md), [aprobaciones de VS Code](https://code.visualstudio.com/docs/agents/run/approvals), [sandbox de agente](https://code.visualstudio.com/docs/agents/run/agent-sandboxing), [Agent Plugins](https://code.visualstudio.com/docs/agent-customization/agent-plugins), [Agent Skills](https://code.visualstudio.com/docs/agent-customization/agent-skills).
