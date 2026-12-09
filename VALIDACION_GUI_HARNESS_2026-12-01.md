# Validación real del harness en la GUI

Fecha: 1 de diciembre de 2026, aproximadamente 19:20–19:33 (Europe/Madrid).
Resultado: **NO superado de extremo a extremo; bloqueado antes de ejecutar tareas**.

Se usó VS Code real en una ventana separada con los mismos proyectos, el
participante `@sdd`, el Canvas y la vista de sesiones. Se observaron y capturaron
los controles y diálogos de la aplicación mediante el escritorio. No se usó un
HTML simulado, un seed de PostgreSQL ni un script que sustituyera al harness.
Versiones: extensión 0.0.44, Agent Plugin 0.0.28, backend 0.1.3, Copilot SDK 1.0.14.

## Alcance e intervención

Se solicitó un nuevo cambio `GUI-E2E-20261201-001` para `plugin_sdd`, con un
requisito, una spec y exactamente dos tareas independientes:

1. `gui_smoke_20261201/hola_mundo.py`: imprime `Hola mundo` y termina con código 0.
2. `gui_smoke_20261201/suma_enteros.py`: suma dos argumentos enteros, incluidos
   negativos y cero; las entradas inválidas producen stderr y código no cero.

Codex únicamente preparó el acceso a la GUI, activó el harness, envió la petición
de creación del requisito —con un segundo intento dirigido al agente correcto—,
revisó/aprobó requisitos en el diálogo nativo y revisó/accionó la spec desde el
Canvas. El resto de acciones fueron observación y guardado de evidencias.
**No se crearon specs, planes, tareas ni scripts directamente desde Codex. No se
configuraron checks ni se ejecutaron los scripts o sus tests desde Codex.**
La aceptación final no se realizó.

## Recorrido observado

| Paso | Resultado real |
| --- | --- |
| Primer envío a `@sdd` | Harness desactivado; la UI pidió activarlo. No creó datos. |
| Activación desde GUI | 4 agentes, 1 skill y 68 herramientas MCP disponibles. |
| Petición inicial, tras activar | El runtime delegó en `agent_plugin_sdd`; no llegó a `sdd-requirements`. Terminó afirmando no tener herramientas para crear requisito/cambio. No persistió nada. |
| Segundo intento de iniciar el requisito | Se indicó delegación directa a `sdd-requirements`. Creó y releyó el cambio y el único requisito. Confirmó aprobación pendiente y no generó artefactos posteriores. |
| Revisión humana de requisitos | Se leyó el snapshot v1 y se pulsó **Aprobar requisitos** en el diálogo de VS Code. El host registró el evento y abrió automáticamente otra sesión para specs. |
| Spec automática | `sdd-requirements` creó la spec, completó su Markdown, la aprobó y la releyó en v3. No se pidió otro gate humano. |
| Primera planificación automática | `sdd-task-plan` se negó a escribir porque el digest completo esperado no podía contrastarse mediante MCP. El host comprobó que no existía plan y bloqueó el flujo. |
| Acción de la spec en Canvas | Tras revisar su contenido, se pulsó **Crear o continuar plan y tareas**. Abrió una sesión nueva; no se cambió el prompt, el código o la configuración. |
| Segunda planificación | `sdd-task-plan` creó/aprobó un plan y persistió exactamente dos tareas `ready`, sin dependencias. El host releyó y verificó los contratos y fijó el digest de la spec al plan. |
| Inicio automático de ejecución | El host se bloqueó con **«El scheduler requiere checks configurados por el host.»**. No abrió workers ni reservó tareas. |

## Artefactos finales

| Artefacto | ID | Estado |
| --- | --- | --- |
| Cambio | `3928e6ea-eb59-4bab-90b9-e3e19c6dba86` | `GUI-E2E-20261201-001`, v1 |
| Requisito | `26c602ca-026c-4364-bd98-2ecc5fbe8a02` | v1, validado por el host |
| Spec | `19b666f7-7443-467c-aeb2-8bf821ecd2b2` | v3, `approved` |
| Plan | `41860d95-265e-4f17-a55a-12e2b0d1bc40` | v3, `approved`; v2 del agente más fijación de digest por el host |
| Tarea hola mundo | `301bef0b-50c1-470c-bf17-5ea6e5f4838d` | v1, `ready` / **No iniciada** |
| Tarea suma | `0ac9a86b-0621-4a43-95e0-b64148830446` | v1, `ready` / **No iniciada** |

El evento de aprobación de requisitos es
`11ef4062-4aad-45cc-a2e7-5f084510ea76`. Se comprobó en BD que existe un único
requisito, una spec, un plan y dos tareas. Ambas tareas tienen objetivo acotado,
inputs, outputs y criterios verificables; trazan los criterios de la spec.
No se persistieron dependencias, conforme al requisito de independencia.
El digest fijado por el host coincide con el de la spec actual.

**Cero runs, cero workers de ejecución observados, cero recibos y cero candidatos
finales. Los dos archivos de implementación no existen.** No se acredita el
comportamiento de `execute-agent`, los estados En curso/Pendiente validación/
Validada/test NO OK, ni la corrección funcional de scripts que no se ejecutaron.
La UI terminó con cero sesiones activas y el workflow bloqueado.

## Evaluación del comportamiento

**Lo que funcionó:** la aprobación humana no se inventó desde un agente; el
agente esperó su registro y no creó specs antes de ella. Tras ella hubo delegación real,
persistencia y relectura de spec y plan. Los agentes corrigieron errores de
argumentos sin intervención de Codex y las restricciones evitaron escrituras
malformadas. El host rechazó la ausencia de plan y no declaró tareas ejecutadas
sin checks. La GUI distingue la planificación completada de la ejecución bloqueada.

**Fallo 1 — enrutado inicial.** Una solicitud ordinaria de crear requisitos fue
encaminada a otro coordinador y terminó alegando falta de herramientas, aunque
`sdd-requirements` estaba disponible. Solo la indicación explícita de delegar
directamente en él consiguió iniciar el caso. Hace falta corregir y probar el
enrutado de la petición inicial con el toolset efectivo del SDK.

**Fallo 2 — contrato de digest ambiguo.** Una planificación se bloqueó porque el
modelo interpretó el digest del host como una comprobación que debía resolver,
pero MCP no expone esa huella completa. El siguiente intento, sin cambiar el
código, persistió el plan y dejó esa comprobación al host. Este resultado variable
no es un contrato fiable. Hay que hacer explícita la autoridad del host sobre
ese digest, o exponer una operación MCP de lectura compatible; no retirar el
control de versión/digest que el host sí verificó.

**Bloqueo 3 — ejecución no preparada.** Faltan checks configurados por el host.
El runtime se activa y genera artefactos, pero no puede iniciar ejecución.
Esa condición debería aparecer en el preflight como capacidad de ejecución
bloqueada, con una configuración de checks por proyecto concreta y revisable.
No se debe sustituir por marcar tareas como validadas ni por ejecutar pruebas
manualmente desde Codex durante esta evaluación.

**Fallo 4 — estado genérico del chat.** La primera petición se presentó como
«Completado» aunque su respuesta decía que no pudo crear nada. En la cadena de
planificación sí se mostró Bloqueado correctamente, pero con un mensaje técnico
en inglés («One automatically approved current plan is required per specification»)
que ocultaba la causa comunicada por el planificador: el digest no consultable.
Conviene distinguir final de conversación, resultado de negocio y causa original.

Hubo errores recuperados `INVALID_TOOL_INPUT`: claves de idempotencia ausentes,
`spec_key`/`specification_id`/`task_plan_id` omitidos y `expected_outputs` con
strings en lugar de objetos. Son evidencia de autocorrección, pero también de
contratos de tools insuficientemente precisos para evitar llamadas inválidas.

Los eventos observaron `gpt-6-luna` en coordinador/requisitos iniciales y
planificador, y `claude-sonnet-4.6` en la generación de spec. Son los modelos
reportados por Copilot; no se asume que el selector del chat fije todos los modelos
del runtime SDK.

## Evidencias y conservación

En `plugin_sdd_v02-main/test-results/gui-e2e-20261201/`:

- `summary.json`: veredicto, versiones, intervención, conteos y archivos ausentes.
- `db-state.json`: lectura de PostgreSQL, incluyendo contenido de spec y contratos
  de tareas, decisiones humanas y ausencia de runs/recibos/candidatos.
- `observed-sdk-events.json`: eventos filtrados de cuatro sesiones reales, llamadas
  de tools, resultados de API y respuestas visibles; sin razonamiento privado.
- `04-requirement-routing-blocked.png`: fallo del primer enrutado.
- `07-human-requirement-approval.png`: diálogo de aprobación real.
- `10-automatic-planning-session.png`: continuidad automática tras la spec.
- `12-automatic-planning-blocked.png`: primer bloqueo de planificación.
- `16-plan-verified-execution-blocked.png`: plan verificado y scheduler bloqueado.
- `18-canvas-plan-two-tasks.png`: requisito, spec, plan y dos tareas No iniciada.

Sesiones: `b15fbc42-8b6c-4e13-b937-933379e3aaa6` (creación),
`bedd3992-8378-4a0e-b4b5-ddb3f9277c3d` (spec),
`26be426c-25db-4e21-9907-5ea565a10a06` (plan bloqueado) y
`61d263dc-baf5-4318-80ec-a3f9616dc6e3` (plan persistido).

El nuevo cambio queda conservado para reproducir o continuar la prueba. El
cambio anterior `TEST-NAV-001` no recibió decisiones humanas durante esta prueba.
No se modificó código del plugin/backend para forzar el resultado. Esta evidencia
GUI complementa las pruebas SDK anteriores y **no permite declarar el harness
listo para una ejecución completa autónoma**.
