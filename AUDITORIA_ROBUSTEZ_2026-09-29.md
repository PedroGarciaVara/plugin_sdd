# Reauditoría de robustez: `plugin_sdd` + `mcp_sdd`

Fecha: 2026-09-29. Versiones examinadas: VSIX 0.0.19, Agent Plugin 0.0.11, `@github/copilot-sdk` 1.0.14 y backend `mcp_sdd` 0.1.0. Este informe distingue funcionamiento observado de garantías todavía no demostradas.

## Veredicto y alcance

La base de lectura y persistencia está operativa: `mcp_sdd` anuncia 67 tools, PostgreSQL responde, los repositorios aplican alcance de proyecto/cambio y las suites pasan. El harness **aún no debe considerarse capaz de ejecutar un flujo SDD gobernado de forma autónoma**: los agentes reciben todas las tools, y una validación supuestamente humana puede registrarse con un `actor_logical` suministrado por el propio llamador. Los checks de catálogo y las instrucciones del prompt no sustituyen esas barreras.

**Decisión de producto confirmada:** la cadena tiene exactamente dos decisiones humanas de contenido: **aprobar el requerimiento** antes de elaborar/ejecutar el resto del ciclo y **aceptar la validación final** después de la verificación. La especificación y el task plan se generan, comprueban y promueven por reglas del harness, sin pedir aprobación humana independiente. Los permisos técnicos que pueda pedir el host para leer, ejecutar o escribir son un mecanismo distinto y no cuentan como aprobación SDD.

| Paso | Decisión que desbloquea el siguiente paso | Responsable |
| --- | --- | --- |
| Requerimiento versionado | Aceptar alcance y criterios del requerimiento | Persona autenticada |
| Especificación y plan | Comprobar trazabilidad, preguntas bloqueantes y contrato de tareas | Harness/backend, con evidencia |
| Implementación y verificación | Ejecutar checks y adjuntar resultados al cambio | Agentes bajo política de tools |
| Validación final | Aceptar o rechazar los resultados de la versión verificada | Persona autenticada |

Una modificación del requerimiento aprobado revoca el gate inicial; un cambio del código o de la evidencia después de la validación final exige una nueva revisión final. La decisión humana debe referirse a un digest/versionado exacto, no a una fase genérica.

Verificación de esta reauditoría: 222 pruebas Python con PostgreSQL local, `ruff check src tests`, `npm run typecheck` y 117 pruebas de extensión (2 omitidas). `python -m mcp_sdd.server --list-tools` devolvió 67 nombres y `check_database_connection()` informó conexión sana. La integración SQLAlchemy de `tests/test_postgres_integration.py` usa transacción revertida. Ninguno de los dos directorios es un repositorio Git, de modo que no se pudo contrastar historial o diff de commits.

**Prueba viva añadida el mismo día:** [`tests/realDelegationSmoke.cjs`](plugin_sdd_v02-main/tests/realDelegationSmoke.cjs) inició el SDK 1.0.14, creó la sesión `8b0e994e-350f-4cdb-8cf8-4bee5e5b646d`, observó `subagent.started`/`subagent.completed` de `sdd-requirements`, lectura efectiva del README y ejecución efectiva de `mcp-sdd-resolve_project`. El script verifica esos eventos y falla si no se producen. La consulta de un nombre de proyecto inexistente devolvió `PROJECT_NOT_FOUND`, resultado esperado sin escritura. Tras `resumeSession`, el padre volvió a ver cuatro agentes, 67 tools MCP y la skill `sdd-session`, y repitió con éxito la lectura del workspace y la llamada MCP. El test eliminó su sesión al terminar. Esto demuestra acceso efectivo en ese recorrido de solo lectura; todavía no demuestra las barreras de aprobación ni persistencia de escritura entre fases.

**Prueba delegada en el VS Code abierto:** el selector mostró `agent_plugin_sdd` y sus subagentes; al abrir la definición, la ruta visible fue `~/.config/Code/agentPlugins/local/plugin-sdd-v02/...`. Codex apareció como pestaña propia, no como opción de ese selector. Una conversación GUI delegó realmente a `sdd-requirements`; el resultado mostró lectura de las dos raíces del workspace y llamada al health gate MCP. Ese health gate informó `RUNTIME_HEALTH_FAILED`/`runtime_contract_mismatch` y no se llegó a `resolve_project` desde la interfaz. En cambio, el probe directo del VSIX 0.0.19 instalado confirmó 67 tools, cero ausentes y PostgreSQL `verified_healthy`. La diferencia queda como problema de host/configuración cargada; no se presenta la GUI como prueba de acceso funcional a proyectos MCP. Las capturas locales de esta sesión están en `/tmp/plugin_sdd_vscode_agents_list.png`, `/tmp/plugin_sdd_agent_source_tooltip.png`, `/tmp/plugin_sdd_delegation_progress.png` y `/tmp/plugin_sdd_delegation_result.png`.

## Hallazgos priorizados

### P0-01. Los gates humanos están en las fases equivocadas y carecen de identidad confiable

El backend exige hoy `record_human_validation` para aprobar spec y plan; no ofrece una aprobación versionada del requerimiento ni un gate explícito para la validación final. Es la cadena contraria a la decisión de producto. Además, `record_human_validation` acepta `actor_logical` como dato de entrada y lo persiste tal cual; `approve_specification` y `approve_task_plan` solo comprueban que exista un evento del mismo proyecto, cambio, fase y artefacto. Una llamada MCP puede registrar un actor sintético y usar luego el ID devuelto para aprobar. El [test PostgreSQL](../mcp_sdd/tests/test_postgres_integration.py) realiza ese recorrido con `actor_logical="postgres-integration-test"`. Véanse [contrato de gobierno](../mcp_sdd/src/mcp_sdd/api/governance_tools.py), [persistencia y comprobación](../mcp_sdd/src/mcp_sdd/db/repositories/governance.py) y [controlador](plugin_sdd_v02-main/src/runtime/sddSessionController.ts). La confirmación genérica «Aprobar una vez» del permiso MCP autoriza una llamada técnica; no acredita aprobación del contenido SDD.

**Cierre:** definir `approve_requirement` y `accept_final_validation` como operaciones exclusivas del canal humano, fuera del catálogo disponible al modelo. El host debe ligar cada decisión a usuario autenticado, proyecto, cambio, artefacto, versión/digest y resultado; el backend debe verificarla y rechazar decisiones obsoletas, cruzadas o generadas por un agente. La aprobación del requerimiento debe invalidarse si cambia su contenido. Spec y plan pueden pasar a `approved` tras comprobaciones automáticas trazables, sin `human_validation_id`; sus reglas de integridad y trazabilidad siguen siendo obligatorias. Probar toda la cadena, incluidos los dos bloqueos y la imposibilidad de autoaprobarse.

### P0-02. Los roles y fases no restringen las operaciones ejecutables

[Carga de agentes](plugin_sdd_v02-main/src/runtime/sddSessionConfig.ts) establece `tools: null` en los cuatro roles, lo que en el SDK significa heredar **todas** las tools de la sesión. La configuración de `mcp-sdd` usa `tools: ['*']`; no hay `onPreToolUse` de control de fase. El [controlador](plugin_sdd_v02-main/src/runtime/sddSessionController.ts) inspecciona `agent.list()`, `skills.list()` y `mcp.listTools()` y registra selección de subagente, pero no impide que un rol invoque una tool de otro rol ni liga una invocación a una fase aprobada. Las instrucciones `Nunca apruebes` del prompt son orientación, no autorización.

**Cierre:** definir `RoleCapabilitySpec` y matriz de fases como datos versionados; asignar listas explícitas de tools a cada `customAgent`, restringir el servidor MCP por sesión y aplicar una denegación previa a cada llamada gobernada. Registrar llamadas ejecutadas y denegadas por sesión/rol. El backend debe conservar el control de las operaciones críticas incluso si el cliente omite el hook. La [documentación oficial de custom agents](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/custom-agents) confirma la semántica de `tools: null`; el [hook previo a tools](https://docs.github.com/en/copilot/how-tos/copilot-sdk/hooks/pre-tool-use) permite denegar llamadas.

### P1-03. Falta la prueba vertical de acceso efectivo durante delegación

La nueva prueba viva acredita **padre → subagente → padre**, llamada MCP y lectura del workspace en el hijo y después de `resumeSession`. Falta aún la prueba de escrituras gobernadas con aprobación humana real, roles restringidos y recuperación de persistencia entre sesiones. Además, [mcpSddRealWritePersistence.test.js](plugin_sdd_v02-main/tests/mcpSddRealWritePersistence.test.js) se omite siempre en este checkout: calcula `../../mcp_sdd` desde `plugin_sdd_v02-main/tests`, cuando la ruta real requiere `../../../mcp_sdd`. Es uno de los dos `SKIP` de la suite. Ese test crea y limpia datos, por lo que corregir su ruta sin una base desechable sería imprudente.

**Cierre:** usar una base efímera o `MCP_SDD_TEST_DATABASE_URL`, corregir el fixture y ampliar la prueba con SDK/modelo para escrituras gobernadas y resultado persistido/recuperado en ambos roles y después de reanudar. Registrar `sessionId`, `agentId`/rol, tool, fase y resultado sanitizado. El smoke de solo lectura no equivale a un E2E del flujo de aprobación.

### P1-04. El health gate acredita conexión, no compatibilidad de esquema

[check_database_connection](../mcp_sdd/src/mcp_sdd/db/health.py) ejecuta solo `SELECT 1`. El [preflight de la extensión](plugin_sdd_v02-main/src/mcp/mcpSddRuntimeContract.ts) presenta ese exit code como `verified_healthy`. Una base accesible con migraciones incompletas puede, por tanto, habilitar la sesión y fallar en la primera tool que use una tabla ausente. El catálogo mínimo tampoco incluye las cinco tools de lectura añadidas al flujo SDD; ese flujo comprueba algunas al llamarlas, pero el estado global puede aparecer sano antes del fallo.

**Cierre:** verificar revisión Alembic compatible y contratos de las tablas/operaciones obligatorias, separando `connectivity`, `schema` y `capabilities`. Hacer que el estado READY dependa del conjunto de tools de la función que se va a usar, no solo del mínimo histórico. Probar una base vacía/migración anterior y ausencia de una tool nueva.

### P1-05. La vista usa procesos MCP efímeros y un cliente JSON-RPC propio

[RequirementsMcpClient](plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts) invoca el preflight al entrar en una consulta y otra vez al resolver el proyecto; cada preflight ejecuta `tools/list` y un probe PostgreSQL, y `createStdioCaller` arranca un proceso Python nuevo por cada tool. De la estructura del código se infieren al menos seis procesos/probes para una lista que además necesita `resolve_project`; no se midió la latencia real. El parser JSON-RPC es manual y termina el hijo tras la primera respuesta. Eso introduce coste, carreras y mantenimiento de protocolo que el [cliente oficial MCP stdio](https://ts.sdk.modelcontextprotocol.io/client) ya resuelve.

**Cierre:** reutilizar una conexión MCP tipada durante la vida de la vista/sesión, aplicar un preflight con caducidad e invalidación por versión/configuración, y cerrar el transporte al desactivar. Probar timeouts, cierre prematuro, respuestas fragmentadas, reinicio y llamadas concurrentes. Medir arranques y latencia antes/después.

### P1-06. Reanudación e invalidación no fijan toda la configuración efectiva

El [hash de configuración](plugin_sdd_v02-main/src/runtime/sddSessionController.ts) incluye `config` serializado y metadatos del registry, pero no el digest del manifiesto de release, del contenido de la skill, del binario MCP o de su revisión de esquema. `SddChatParticipant` guarda en metadata de chat solo hash, workspace e ID de sesión. Si cambia una skill empaquetada o el backend manteniendo rutas/prompts, una conversación puede reanudarse con contexto viejo y hash aparentemente igual. `markStale` bloquea **nuevos** turnos, pero no aborta un turno ya en curso ni revalida la operación antes de ejecutarla.

**Cierre:** persistir un `SessionManifest` con digests y versión de todas las capacidades obligatorias, revisión de esquema, workspace real y política de permisos; comprobarlo en create/resume y antes de escrituras. Invalidar o abortar sesiones activas al cambiar un componente crítico. Pruebas de cambio de skill/backend/configuración entre turnos y mientras una tool está pendiente. La [documentación de reanudación](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/session-persistence) permite reenviar las opciones de sesión.

### P1-07. Descubrimiento y procedencia del Agent Plugin no son equivalentes en los dos hosts

El paquete instalado expone agentes para VS Code en `com.github.copilot/agents/*.agent.md`. El [Copilot SDK documenta](https://docs.github.com/en/copilot/how-tos/copilot-sdk/features/plugin-directories) agentes de plugin bajo `agents/*.md`; el controlador evita el hueco inyectando `customAgents` explícitamente. Por eso una sesión SDK externa que cargue solo el directorio del plugin puede ver el plugin y la skill sin encontrar esos agentes. El preflight actual comprueba nombres/skill de los agentes inyectados, pero no un digest de sus prompts efectivos ni la ruta del plugin cargado. No hay E2E de visibilidad/ejecución en la Agents window nativa.

**Cierre:** exportar también un layout SDK válido o declarar explícitamente que el paquete solo funciona con el controlador; comprobar procedencia, digest y prioridad de cada agente, skill y plugin extra. La prueba GUI confirmó presencia en el selector de Chat de VS Code; falta comprobar visibilidad/ejecución en la Agents window nativa y en una sesión SDK externa sin inyección de `customAgents`. Codex usa una pestaña propia en la ventana observada y no figuró como opción del selector de agentes de Copilot.

### P2-08. Algunas rutas de error muestran texto no sanitizado del backend

En [unwrap](plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts), un texto MCP no JSON se lanza íntegro como excepción. `listChanges` propaga la excepción y el [selector](plugin_sdd_v02-main/src/ui/requirementsLauncherView.ts) muestra `error.message`; el [detalle](plugin_sdd_v02-main/src/ui/sddRequirementsView.ts) también muestra errores de lectura crudos. Una reproducción de solo lectura con un DSN **ficticio** confirmó que su cadena llega a ese camino de UI. `listRequirements` sí usa `safeErrorMessage`, de modo que la política es inconsistente.

**Cierre:** normalizar envelopes MCP y códigos de error en una sola frontera, limitar tamaño y mostrar al usuario un mensaje seguro con correlación; conservar diagnósticos detallados solo en un canal local redactado. Probar errores malformados con secretos sintéticos para todos los métodos de lectura.

### P2-09. El Skill Registry descubre metadatos pero no habilidades utilizables

[registryDiscovery](plugin_sdd_v02-main/src/skills/registryDiscovery.ts) consulta listas REST/Dataiku, calcula SHA-256 del JSON recibido y ofrece `sdd_registry_search`; no descarga/verifica `SKILL.md`, no carga contenido en la sesión, ni resuelve colisiones y precedencia entre ámbitos. Esto satisface inventario, no el requisito de uso efectivo de skills de distintos ámbitos. El hash del JSON de respuesta tampoco es un digest de una skill materializada.

**Cierre:** contrato `list/get/search/health`, esquema de ámbito y procedencia, política de confianza, descarga limitada y validación de `SKILL.md`, digest/versionado del contenido y pin por sesión/rol. Probar colisiones, caída de fuente obligatoria/opcional y acceso efectivo desde subagente.

### P2-10. La integridad del release solo cubre una parte del VSIX

El [inventario](plugin_sdd_v02-main/scripts/release-assets.mjs) y [manifiesto](plugin_sdd_v02-main/scripts/build-release-manifest.mjs) hashean nueve archivos de agentes/skill/instrucciones. [verifyReleaseIntegrity](plugin_sdd_v02-main/src/runtime/releaseIntegrity.ts) no verifica `dist/*.js`, dependencias, README ni el artefacto VSIX completo. Los nueve hashes prueban coincidencia de esos recursos entre ZIP y VSIX, no integridad binaria del harness. El VSIX instalado pesa unos 107 MB e incluye dependencias opcionales Linux; la distribución a otro host no está demostrada.

**Cierre:** generar un SBOM/inventario completo, publicar hash del VSIX y ZIP y una verificación reproducible desde `npm ci`; probar instalación/arranque en las plataformas soportadas. Mantener separado el hash de contenido de una firma de procedencia del release.

### P2-11. Listados sin paginación y relación spec→requisito en JSONB

[list_specifications](../mcp_sdd/src/mcp_sdd/db/repositories/spec.py) carga todas las specs de un proyecto/cambio y filtra en Python el array `metadata_json.requirement_ids`. `list_changes`, `list_requirements`, `list_task_plans` y `list_tasks` tampoco tienen límite/cursor. Es suficiente para el volumen actual, pero el coste y tamaño de respuesta crecerán con el historial y la relación no tiene FK que el motor pueda comprobar.

**Cierre:** definir límites/cursor estables y una relación indexada/FK o consulta JSONB indexada; probar orden, páginas sin duplicados y aislamiento entre proyectos/cambios con un volumen representativo.

## Orden para continuar

1. **Bloqueo seguro:** dejar las herramientas de decisión humana fuera del alcance del modelo hasta cerrar P0-01/P0-02. Una sesión de solo lectura puede continuar.
2. **Contrato ejecutable:** implementar matriz rol/fase, gate humano del requerimiento y gate humano de validación final, vinculados a contenido versionado; promover spec/plan mediante verificaciones automáticas. Probar autoaprobación, cambios tras aprobación y tool de otro rol.
3. **Evidencia vertical:** corregir el test omitido usando DB desechable y ejecutar padre → hijo → padre + reanudación, comprobando llamadas MCP, workspace y persistencia reales.
4. **Runtime estable:** health de esquema/capacidad, cliente MCP persistente y manifiesto de sesión con invalidación ante cambios.
5. **Distribución/extensibilidad:** procedencia de agentes y skills, registry materializado, sanitización uniforme, paginación y release completo.

No elevar READY a «harness gobernado» hasta que los tres primeros pasos pasen en una instalación limpia. La documentación consultada corresponde al SDK actual; para la versión fijada 1.0.14 se contrastaron además los tipos locales. Por ejemplo, el `workingDirectory` de MCP usado por el plugin está soportado por esa versión y el cliente lo traduce a `cwd`; no se considera un defecto.
