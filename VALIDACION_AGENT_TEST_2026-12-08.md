# Catálogo independiente de tests: validación del 8 de diciembre de 2026

La generación de spec, plan y catálogo quedó contrastada en la GUI real con
GitHub Copilot SDK y MCP-SDD. Se realizaron seis intentos, cada uno desde un requisito nuevo,
registrando los fallos y sus correcciones en el contrato de bucles. El 8 de
diciembre se comprobó también la repetición sobre la misma spec desde una
ventana y sesiones nuevas, sin sustituir el trabajo de los agentes por SQL.

## Resultado comprobado

Cambio: `GUI-TESTS-20261203-006`, ID `72dd6b43-499b-471e-9063-21ed67480354`.

| Artefacto | Persistencia |
| --- | --- |
| Requisito | `4fecf0b4-4993-4953-a8de-bb1b526debfb`, v1, aprobación del host |
| Spec | `ed357a4d-8f4a-4ade-84eb-a3bd99b34e15`, v3, approved; expected_task_count 2 |
| Plan | `11342381-9d69-4478-946e-aba3596e3cd4`, aprobado y verificado por el host |
| Tarea saludo | `482757f9-ec61-41bb-bf74-c281815648c4`, ready, salida con ruta concreta |
| Tarea suma | `bc5bdde7-fc96-4fa9-87fe-1d6938b2bce4`, ready, salida con ruta concreta |
| Tests | Cuatro definiciones y cinco revisiones históricas: una para saludo y tres tests parametrizados para suma |
| Dependencias | Ninguna entre las dos tareas |

Los tests de suma describen diez pares válidos en su revisión vigente: cero, positivos, negativos,
signos mixtos y magnitudes grandes, con expectativas numéricas comprobadas.
Además incluyen aridad 0/1/3 y un operando no entero en cada posición. Los casos
son de etapa task y no exigen que exista la salida de la tarea hermana. El
saludo comprueba salida exacta, terminador y exit code, sin inventar una
obligación de rechazar argumentos no especificada en el requisito.

El host verifica cobertura obligatoria literal y digests vigentes. La revisión
semántica de los casos sigue siendo necesaria: contar tests no demuestra su
suficiencia. La prueba GUI observa delegaciones reales sdd-requirements,
sdd-task-plan y agent-test, en sesiones propias. execute-agent no se ha iniciado.

## Repetición y relanzamiento manual

En 0.0.51 se pulsó «Crear o continuar plan y tareas» sobre la spec existente.
La comparación completa antes/después coincidió: requisito, spec, plan, tareas,
tests, versiones, contenido y digests; sin duplicados. Se volvió a observar una
delegación completada por cada fase. El botón «Relanzar tareas pendientes»
conservó también todos los registros y no creó ningún run de implementación.

Se detectó y corrigió un banner que continuaba indicando «en curso» tras terminar
la planificación. La regresión sobre el HTML real prueba que planning=false lo
limpia y que un resultado explícito posterior sigue visible. La repetición en
la versión instalada 0.0.52 confirmó el cierre del banner y cero sesiones activas.

En esta última repetición agent-test conservó los cuatro IDs de test y creó una
segunda revisión del caso de sumas válidas: añadió un décimo par, con ambos
operandos negativos de más de 64 bits. Su resultado se comprobó por cálculo.
Por tanto, esta repetición no fue idéntica en contenido: conservó las revisiones
anteriores inmutables y añadió una mejora de cobertura. Requisito, spec, plan,
tareas y dependencias permanecieron iguales; cero runs y cero conexiones MCP
ociosas. La evidencia distingue cuatro tests de sus cinco revisiones históricas.

## Fallos corregidos durante los bucles

- Tests conjuntos que exigían la salida de la tarea hermana: etapas task/final
  y relaciones explícitas, sin dependencias artificiales.
- Tareas extra de preparación de catálogos: preparación como fase del harness;
  cantidad fijada en el contrato de spec y comprobada por el host.
- Salidas sin ruta: verificación de rutas relativas válidas, Windows/POSIX.
- Catálogo de suma reducido a un único ejemplo: criterios de entrada concretos
  desde la spec, conservados en tareas y pruebas.
- UUID de proyecto mal copiado: llamadas MCP de fase vinculadas al proyecto
  seleccionado por el host, preservando las denegaciones anteriores.
- Agotamiento de conexiones: stdio sin pools retenidos por llamada; health cierra
  sus motores y no confunde errores de conexión con discrepancia de esquema.
- Estado visual «en curso» obsoleto: corregido en 0.0.52.

El detalle de cada hallazgo y la transición al siguiente ciclo está en
`CONTRATO_BUCLES_AGENT_TEST_2026-12-02.md`.

## Validación y versión instalada

- Extensión 0.0.52; Agent Plugin 0.0.36; backend 0.1.6; esquema 0023.
- Plugin: 189 pruebas superadas y tres omitidas; compilación correcta con Node 22.
- Backend: 271 pruebas superadas en un PostgreSQL desechable nuevo.
- Incluye 30 llamadas reales al adaptador MCP que dejan cero conexiones retenidas,
  cierre de motores propios, idempotencia, scopes, obsolescencia y rutas.
- El probe del VSIX instalado 0.0.52 confirmó verified_healthy, 70 tools y ningún
  bloqueo.
- La migración desde cero volvió a pasar en el clúster desechable del día 8.

## Límite del incremento

Se ha validado la creación del catálogo; no se han generado todavía archivos de
prueba ni se han ejecutado pruebas contra una implementación de estos scripts.
El backend devuelve execution_readiness=not_prepared y el controlador bloquea
inicio y relanzamiento con TEST_ARTIFACTS_NOT_PREPARED. No se registra una tarea
como validada por existir su catálogo. Ambos scripts siguen sin implementarse y
el cambio permanece pendiente, sin aceptación final.

Siguen pendientes: autoría de archivos de prueba, reservas de preparación,
runner y ejecución inicial, barrera autoritativa en las reservas del backend,
verificaciones posteriores y cierre con sus evidencias. No se acredita todavía
Playwright/computer-use de una webapp ni un flujo completo de implementación.

Evidencias actuales: `plugin_sdd_v02-main/test-results/agent-test-gui-20261208/`.
Evidencias de creación: `test-results/agent-test-gui-20261203/` y los ciclos
previos en `test-results/agent-test-gui-20261202/` del plugin.


Actualización del 9 de diciembre: preparación ejecutable Python y flujo completo
contrastados en GUI-PREP-20261209-010 y GUI-PREP-20261209-011. Versión final
instalada 0.0.57 / Agent Plugin 0.0.41 / backend 0.1.8 / esquema 0024.
Estado actual, evidencias y límites en
[VALIDACION_PREPARACION_TESTS_2026-12-09.md](VALIDACION_PREPARACION_TESTS_2026-12-09.md).
Esta actualización sustituye las notas anteriores que dejaban archivos y runner
Python pendientes; otros runners y la UI detallada siguen como trabajo posterior.
