# Implementación del catálogo independiente de pruebas

Fecha: 2 de diciembre de 2026.

## Comportamiento implementado

Tras aprobar los requisitos, el flujo existente genera y verifica la spec y el
plan. Después delega en `agent-test`, en una sesión nueva, para registrar el
catálogo de pruebas por tarea. El host relee MCP y comprueba cobertura obligatoria,
versiones/digests y asociación. No acepta como evidencia la respuesta textual del
modelo ni una lista Markdown sin persistencia.

El agente de catálogo tiene lectura del proyecto y escritura de propuestas por
MCP; no dispone de edición de producto, shell ni cambios de estado de tareas.
`execute-agent` no puede escribir el catálogo. Las definiciones admiten script
(preferente) o revisión por agente con justificación de no automatización,
procedimiento específico y resultado esperado.

La etapa `task` corresponde a comprobaciones propias; las comprobaciones
conjuntas usan `final` y declaran tareas adicionales. Cada tarea necesita al
menos un test obligatorio propio. Las revisiones son inmutables y las claves
idempotentes conservan sus IDs, incluyendo las anteriores al campo de etapa.

El plan debe contener salidas con rutas relativas válidas. Cuando la spec fija
`metadata_json.execution_contract.expected_task_count`, el host verifica esa
cantidad. La preparación de pruebas no agrega tareas de producto ni dependencias
entre los dos scripts independientes.

## Límite operativo explícito

El catálogo no acredita archivos de prueba ni ejecuciones satisfactorias. El
plugin comprueba `execution_readiness` antes de iniciar o relanzar tareas. El
backend del catálogo devuelve actualmente `not_prepared`; por ello el controlador
bloquea con `TEST_ARTIFACTS_NOT_PREPARED`, sin iniciar implementación. Esta barrera
se observó en la GUI del ciclo 3.

Siguen pendientes los archivos generados por `agent-test`, sus reservas y hashes,
la preparación del runner, la ejecución inicial y posterior, la barrera de
reservas autoritativa del backend y el cierre con esos resultados. Tampoco se
acredita aún computer-use o Playwright para una aplicación web. Estos ciclos
validan generación de plan y catálogo, no el flujo completo de implementación.

## Bucles reales en GUI

Se usaron ventanas y conversaciones nuevas de VS Code, con GitHub Copilot SDK y
MCP operativos. Codex introdujo el requisito de hola mundo y suma de enteros y
accionó las validaciones del humano; los agentes crearon los artefactos. Las
consultas SQL fueron de observación, sin suplir requisitos, specs, tareas o tests.
Las specs se aprobaron automáticamente según el flujo previo del producto.

| Ciclo | Resultado observado | Corrección |
| --- | --- | --- |
| 001 / 0.0.46 | Una spec, dos tareas independientes, ocho tests; algunos exigían el archivo de la tarea hermana | Etapas task/final, relaciones explícitas y comprobación propia obligatoria |
| 002 / 0.0.47 | El planificador creó cuatro tareas: dos catálogos y dos implementaciones; sin rutas de salida estructuradas | Separación de fases, cardinalidad fijada en spec y rutas exigidas por el host; ciclo detenido en GUI |
| 003 / 0.0.48 | Una spec con cantidad 2, dos tareas con rutas y sin dependencias; cuatro tests; bloqueo explícito de implementación | Se rechazó la suficiencia del catálogo: suma válida solo 2+3. Añadidas clases de entrada y fronteras desde la spec |
| 004 / 0.0.49 | Spec con casos concretos; el delegado recibió un UUID de proyecto mal copiado y no creó plan | Scope de MCP vinculado por el host y sesiones de fase nuevas |
| 005 / 0.0.50 | En observación | Comprobar todo el recorrido con los localizadores vinculados por el host |

El ciclo 3 requirió corregir el requisito antes de aprobar: el agente conservó
su ID y lo elevó a v2 al explicitar una única spec. El diálogo del host aprobó
esa versión. Se conservan los ciclos fallidos como evidencia; no se borraron ni
se hicieron pasar por validaciones satisfactorias.

El contrato de cada hallazgo y su siguiente bucle está en
`CONTRATO_BUCLES_AGENT_TEST_2026-12-02.md`.

## Validación y despliegue

- Plugin: 188 pruebas superadas, tres omitidas; compilación correcta con Node 22.
- Backend: 268 pruebas superadas en PostgreSQL desechable; Ruff de cambios correcto.
- Incluye concurrencia, idempotencia, historial inmutable, scope, cobertura,
  etapas, obsolescencia, cantidad de tareas y rutas Windows/POSIX.
- Migración 0023 comprobada desde cero y mediante downgrade/upgrade desechable.
  Se corrigió el DDL histórico de 0019, que importaba el ORM actual y duplicaba
  snapshot_paths al llegar a 0022.
- Migración operativa aplicada tras backup y reaplicación de permisos MCP/host.
- Instalados VSIX 0.0.50, Agent Plugin 0.0.34 y backend 0.1.5; esquema 0023.
- Manifiestos de fuente, VSIX instalado y plugin nativo contrastados por hash.

Backup: `~/.local/share/plugin-sdd-backups/agent-test-20261202/`, con dump anterior
a 0023, plugin anterior y snapshot de fuentes 0.0.49. Evidencias y snapshots de
los ciclos en `plugin_sdd_v02-main/test-results/agent-test-gui-20261202/`.


Actualización del 8 de diciembre: versiones instaladas 0.0.52 / Agent Plugin
0.0.36 / backend 0.1.6. Evidencia y límites actuales en
[VALIDACION_AGENT_TEST_2026-12-08.md](VALIDACION_AGENT_TEST_2026-12-08.md).
El catálogo está validado; la creación y ejecución de archivos de prueba sigue
pendiente. La última repetición conserva cuatro tests y añade una revisión de
cobertura, sin iniciar implementación.


Actualización del 9 de diciembre: preparación ejecutable Python y flujo completo
contrastados en GUI-PREP-20261209-010 y GUI-PREP-20261209-011. Versión final
instalada 0.0.57 / Agent Plugin 0.0.41 / backend 0.1.8 / esquema 0024.
Estado actual, evidencias y límites en
[VALIDACION_PREPARACION_TESTS_2026-12-09.md](VALIDACION_PREPARACION_TESTS_2026-12-09.md).
Esta actualización sustituye las notas anteriores que dejaban archivos y runner
Python pendientes; otros runners y la UI detallada siguen como trabajo posterior.
