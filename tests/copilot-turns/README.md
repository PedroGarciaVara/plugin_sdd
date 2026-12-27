# Dos turnos de execute-agent

> Compatibilidad histórica: la implementación productiva vive en
> `agent_session/adapters/refinement/`. Los módulos antiguos bajo
> este directorio son loaders de compatibilidad para pruebas y no son la fuente
> de runtime.

Para preparar el runtime productivo usa:

```bash
npm run refinement:setup -w @sdd-v4/backend
```

El backend mantiene el flujo habitual por defecto. RF-16 permite activar el subgrafo Python por requerimiento.

1. El primer turno recibe la tarea, el objetivo, los criterios de aceptación, el intento y el diagnóstico previo. El agente lee la especificación y el plan del repositorio temporal.
2. El host recoge `git diff --stat` y `git status --short`. La segunda llamada usa el mismo objeto de sesión. El informe incluye resumen, puntos completados, debilidades e inconsistencias. Un hook deniega las herramientas durante el informe.
3. El host elimina la sesión y ejecuta el comando de control configurado fuera del modelo. Solo este nodo actualiza `gate_ok`. Los intentos fallidos consumen una sesión nueva hasta alcanzar el límite y pasar a revisión humana.

El ejemplo incluye una contradicción intencional entre la especificación y una nota antigua del plan. El identificador de tarea es aleatorio y aparece únicamente en el primer mensaje. La prueba comprueba que la segunda respuesta lo recuerda y que el identificador de sesión desaparece del listado del SDK tras la limpieza.

## Ejecución desde SDD_v4 con Python 3.12

```bash
python3 -m venv .data/two-turn/venv
.data/two-turn/venv/bin/python -m pip install -r ../tests/copilot-turns/requirements.txt
.data/two-turn/venv/bin/python -B -m unittest discover -s ../tests/copilot-turns -v
```

La prueba real requiere una cuenta de Copilot autenticada y consume uso del modelo. Instala el CLI compatible en una carpeta local y úsalo solo para esta invocación.

```bash
npm install --prefix .data/two-turn/cli @github/copilot@1.0.112 --no-audit --no-fund
PATH="$PWD/.data/two-turn/cli/node_modules/.bin:$PATH" \
  .data/two-turn/venv/bin/python -B ../tests/copilot-turns/live.py
```

El control externo ejecuta `python3 -B -m unittest test_nombre`. La telemetría distingue el contrato JSON válido de un bloque recuperado de Markdown y de un informe de reserva. Los puntos del resumen son apreciaciones del agente. La salida del control y los cambios de Git se obtienen directamente del repositorio.

## Refinamiento de un hallazgo

El subgrafo experimental de `refinement.py` mantiene abierto el ejecutor para las
revisiones técnicas. Cada ejecución de `run_refinement` es propietaria de su sesión.
`gate_ok` refleja exclusivamente el resultado del control técnico. Para interpretar
el resultado consulta también `reason` y `needs_human`. Un control correcto puede
coexistir con una ampliación pendiente de aprobación.

El caso de prueba exige conservar dos espacios interiores. En la primera iteración
se omite esa prueba deliberadamente. El revisor confirma el hallazgo y el agente de
refinamiento propone el nuevo criterio. El ejecutor añade la prueba en el tercer
turno y entrega un segundo informe en el cuarto. El host prueba que una versión
defectuosa que colapsa espacios falla en el nuevo caso.

```bash
PATH="$PWD/.data/two-turn/cli/node_modules/.bin:$PATH" \
  .data/two-turn/venv/bin/python -B ../tests/copilot-turns/live_refinement.py --advisors
```

Con `--advisors` se usan tres sesiones de solo lectura independientes, dos para
revisar y una para proponer la corrección. Sin esa opción, el host usa respuestas
predefinidas para ambos roles y el ejecutor sigue usando Copilot real. Se puede
elegir un modelo disponible con `--model`. El ejemplo solo proporciona a Copilot
los cuatro archivos del repositorio temporal.

- Los defectos y las pruebas ausentes permiten una revisión técnica.
- Una mejora opcional o externa al alcance se incorpora al backlog del resultado.
- Las ambigüedades, contradicciones, debilidades y cuestiones de seguridad se escalan.
- Si se repiten categoría y evidencia sin cambios en el conjunto activo, el nodo
  conserva los identificadores observados y se detiene con `no_progress`. La
  comparación es textual y conserva mayúsculas y espacios interiores. Dos hallazgos
  simultáneos con la misma referencia requieren aclaración.
- Si se agotan los intentos o las iteraciones, el flujo deriva a revisión humana.

El resultado de referencia se encuentra en
[la evidencia del ciclo con tres roles](../../evidencia/execute-agent-revision-independiente.json).

## Ampliaciones locales en SQLite

Si el revisor confirma únicamente hallazgos de tipo `missing_requirement`, el
subgrafo puede generar una propuesta con las diferencias de SPEC y tarea, versiones
de origen y destino, criterios y pruebas afectadas. Requiere `spec_version`,
`task_revision` y `task_text` en el estado. El host proporciona `propose_scope`
(por ejemplo, `advisors.propose_scope`) y un `DecisionStore` SQLite externo al
worktree en `configurable`. Sin estos datos el grafo solicita revisión humana.

El callback opcional `on_proposal` recibe una copia de la propuesta. Su retorno
no tiene autoridad. El host debe registrar una decisión con
`store.decide(proposal_id, "approve" o "reject", actor)` después de identificar
al responsable. La decisión está vinculada al contenido exacto y es inmutable.
Se admite como máximo una aprobación por workspace, tarea y par de versiones
de origen. Sin una aprobación registrada, la revisión no llega al ejecutor.
La prueba simula al responsable y aplica las nuevas versiones al estado del
subgrafo. Los documentos del proyecto y las versiones canónicas de MCP-SDD
permanecen intactos. La reanudación diferida queda para RF-14.

## RF-13 · Ampliaciones canónicas en PostgreSQL

El host experimental puede proporcionar `mcp_register=host.register` en
`configurable`, con `host = ScopeHost(engine, project_id, change_id)`. Esta
ruta tiene prioridad sobre SQLite. Requiere el identificador UUID de la tarea,
la raíz registrada del proyecto, el objetivo actual como `task_text`, una
SPEC aprobada con texto y un plan verificado contra esa versión.

1. El subgrafo registra los hallazgos y la propuesta como pregunta abierta de
   MCP-SDD. Se detiene con `mcp_approval_required`, conserva `mcp_pending`
   y libera la sesión. Si falla el registro, devuelve `mcp_registration_failed`.
2. El host privado llama a `preview(question_id)` y debe mostrar el conjunto
   completo de requisitos, el texto final `markdown`, el objetivo de tarea,
   los criterios, las pruebas y las versiones de origen. Las versiones de
   destino del borrador son estimaciones. MCP-SDD asigna las definitivas.
3. Tras autenticar al responsable y recoger su decisión, el host llama a
   `decide(question_id, displayed_digest, decision, principal)`. La prueba
   utiliza una identidad sintética. El proceso de Copilot debe quedar sin
   acceso al motor, las credenciales del host y el método de decisión.
4. El rechazo responde a la pregunta sin modificar el alcance. Una aprobación
   registra el requisito y la validación del conjunto completo, actualiza la
   SPEC y revisa el plan y el catálogo en una transacción. Cualquier fallo
   revierte la operación. Las preparaciones anteriores quedan obsoletas.
   Las tareas terminadas conservan su estado y requieren revalidación.

Solo se admite una pregunta pendiente por cambio en este adaptador. La
repetición del registro devuelve la misma pregunta abierta. Una segunda
decisión se rechaza. Si hay una ejecución, debe estar bloqueada y sin reserva
activa para revisar el plan. RF-14 permite reanudar el ejecutor. La decisión sigue siendo privada del host.

### Prueba reproducible

Desde SDD_v4, con el entorno Python anterior, PostgreSQL, pgvector y un checkout
de MCP-SDD con su entorno de desarrollo Python 3.12 en `.venv`, ejecutar

```bash
# El modo --scope usa las utilidades de prueba del repositorio hermano mcp_sdd.
# El intérprete del host necesita pytest, además de las dependencias de MCP.
MCP_SDD_REPO_PATH=../../mcp_sdd bash ../tests/scripts/test-task-closure.sh --scope
```

El script crea un clúster temporal sin TCP, migra el esquema, separa los
roles de ejecución y host y elimina el clúster al terminar. Las pruebas usan
los servicios Python y las fixtures de MCP-SDD, con un ejecutor simulado.
`npm run test:closure` verifica por separado el flujo actual de la API y
después la interfaz en localhost mediante Playwright.

## Presupuestos

En `configurable`, `total_timeout_s` limita la ejecución completa (600 segundos
por defecto). `max_sdk_cost` y `max_context_ratio` son opcionales. El primero
suma el campo `cost` de los eventos del SDK para los tres roles, en unidades
del SDK. El segundo limita la fracción de contexto de cada sesión (por ejemplo
`0.75`). La medición utiliza eventos del SDK. Se comprueba antes y después de
cada llamada. Una llamada en curso puede rebasar el presupuesto. Si un límite
está activo y no hay medición, se escala sin autorizar otro turno. El campo
`usage` incluye el total y el desglose por rol.

La ejecución de referencia utilizó `--advisors --model mai-code-2-flash`.
El escenario inyecta el hallazgo inicial F-1 para probar su tratamiento.
La detección de una omisión que el ejecutor no comunicó se prueba por separado
con respuestas simuladas en `test_refinement.py`.

## RF-14 · Reanudar una ejecución interrumpida

El modo experimental `run_durable` usa el guardado síncrono de LangGraph.
Reinstalar las dependencias de `requirements.txt` para incorporar
`langgraph-checkpoint-sqlite`. El host Linux asigna un fichero privado por
ejecución en un directorio de confianza fuera del repositorio y mantiene un
único ejecutor por worktree. El bloqueo local impide que dos procesos escriban
simultáneamente en el mismo fichero.

```python
from recovery import run_durable

# El host crea la ejecución una sola vez.
result = await run_durable(checkpoint_path, host, config, initial_state)

# Tras una interrupción o una decisión privada del host, incluso en otro proceso.
result = await run_durable(checkpoint_path, host, config)
```

El estado inicial incluye los campos de RF-13, el modelo, las rutas de skills
y los límites. El host reconstruye el cliente y los callbacks de revisión
al reanudar. SQLite guarda el avance, la evidencia y el historial de la tarea.
Proteger el fichero con los mismos permisos que los artefactos del proyecto.
MCP-SDD conserva la autoridad sobre la aprobación y la vigencia de la tarea.

- Si se pierde la respuesta al registro, se busca la pregunta por el contenido
  de la propuesta. La espera devuelve `mcp_approval_required` sin abrir sesión.
- El rechazo detiene el ciclo. La aprobación exige verificar el evento del host,
  la pregunta, las versiones y los criterios aplicados. La nueva sesión recibe
  el alcance actualizado y repite el control y la revisión.
- Un intento interrumpido consume su reserva. Si hay margen, el siguiente
  inspecciona el trabajo parcial en una sesión nueva. Con límite de coste y
  consumo desconocido, el ciclo se detiene. El tiempo acumulado contabiliza los
  nodos guardados y excluye la espera humana. Una terminación forzada puede
  impedir medir el último nodo y liberar una sesión remota.
- Un resultado terminal se consulta sin ejecutar otra vez el agente.
  Una tarea ya cerrada, una versión obsoleta o un cambio inesperado del
  directorio tras el control impiden reutilizar la evidencia.
- `review_passed` describe la revisión del subgrafo. El cierre y la emisión de
  recibos siguen a cargo de MCP-SDD. RF-16 conecta el ejecutor con el backend.

Ejecutar `bash ../tests/scripts/test-task-closure.sh --scope` para probar la recuperación
con PostgreSQL aislado, sesiones simuladas y una interrupción real de un
proceso Python después del control de pruebas.

## RF-16 · Activación por requerimiento

El modo experimental requiere los entornos de Python 3.12 y el CLI local
descritos arriba, un checkout de MCP-SDD en `MCP_SDD_REPO_PATH` con su
`.venv`, la conexión de ejecución `DATABASE_URL` y la conexión privada del
host configurada en la aplicación o en `MCP_SDD_HOST_DATABASE_URL`.
`SDD_REFINEMENT_MODEL` permite elegir el modelo de Copilot. El valor
predeterminado es `auto`. La ejecución real consume uso del modelo.

Después de validar el requerimiento, marca **Refinamiento experimental por
tarea** antes de iniciar. Por API, envía `{"refinement":true}` en el primer
`POST /api/requirements/:id/start`. Omitir el campo al iniciar conserva
el modo habitual. Para reanudar, usa el mismo endpoint con `{}`. El modo
queda fijado en el checkpoint de LangGraph.

El backend comprueba la pertenencia del cambio al proyecto y al requerimiento,
la rama, el worktree registrado en Git y el plan de MCP-SDD. En cada tarea
comprueba los archivos declarados y analiza la sintaxis de los entregables
Python antes de la revisión. El plan debe declarar entregables concretos.
La suite de proyecto y los controles de publicación se ejecutan después.

| Respuesta al inicio | Comportamiento |
|---|---|
| 202 y `refinement.questionId` | Espera una decisión del host. La consulta de la misma pregunta no abre otra sesión. |
| 503 y `refinement.status=retry` | El puente no completó la operación. Conserva el checkpoint para reintentar tras corregir el problema. |
| 409 y `REFINEMENT_BLOCKED` | El subgrafo detuvo la tarea. No se autorizó el cierre. |
| 200 y `awaiting_approval` | La implementación llegó a la revisión humana del cambio. |

Para revisar una ampliación, el host privado reconstruye `ScopeHost` con
los UUID del proyecto y cambio MCP-SDD, `worktree`, `requirement_id` local y
`branch` del requerimiento. Debe aplicar el protocolo de `preview` y `decide`
de RF-13. El botón de aprobación final de la aplicación no resuelve preguntas
de alcance.

### Pruebas desde SDD_v4

```bash
bash ../tests/scripts/test-task-closure.sh --scope
bash ../tests/scripts/test-task-closure.sh --refinement
npm run test:closure
npm run test:e2e
```

El segundo comando ejecuta primero la API y después Playwright en localhost.
Usa una base temporal, sesiones de agente simuladas e identidad de prueba.
Comprueba el reintento tras perder la respuesta de registro, la consulta
mediante el puente Python, la aprobación y el rechazo. También verifica los
[controles de cierre RF-17](../closure/RF-17.md) y el archivo idempotente. El tercer comando comprueba el cierre completo del modo habitual.

### Historial de refinamiento y validación de RF-18 a RF-20

Con «Refinamiento experimental por tarea» activado, consulta «Turnos y
decisiones» en Flujo SDD, Canvas Req → Test o LangGraph Studio. Canvas agrupa
los historiales del proyecto por requisito. Studio muestra el requisito del
selector de ejecución. Cada entrada identifica la sesión, el intento y la
iteración. Los turnos indican las llamadas de ejecución e informe de ese ciclo.
El resumen lo redacta el agente. El resultado del control procede del host.

El puente guarda una proyección del checkpoint en SQLite al recibir un
resultado de espera, bloqueo o revisión superada. Reconsultar la misma tarea
actualiza esa proyección sin duplicarla. La API la expone en
`GET /api/requirements` dentro de `refinementHistory`. No reconstruye los
turnos de ejecuciones históricas que carecen de telemetría. Las decisiones
tomadas en el host se reflejan al reanudar el flujo. Las versiones mostradas
proceden del estado de MCP-SDD y pueden avanzar varios números.

El comando con `--refinement` retira un entregable en dos intentos consecutivos
para comprobar que se escala a revisión humana sin una tercera sesión ni
archivo. También compara las versiones con la decisión del host. Tras pasar
la API, Playwright crea otro proyecto, comprueba la espera y reanuda el flujo
tras la aprobación sintética del host. Verifica el archivo, compara las vistas
después de recargar y prueba el formulario contra SQLite tras reiniciar Python.
Las capturas y resultados quedan en el directorio que imprime el comando.
