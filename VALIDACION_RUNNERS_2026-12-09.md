# Runners de integración final · 9 de diciembre de 2026

Se han creado repositorios privados en la cuenta `PedroGarciaVara`:
[plugin_sdd](https://github.com/PedroGarciaVara/plugin_sdd) y
[mcp_sdd](https://github.com/PedroGarciaVara/mcp_sdd). La raíz del repositorio del
plugin conserva el proyecto registrado en MCP-SDD; su extensión está en
`plugin_sdd_v02-main/`. Ambos tienen rama `main` y remoto `origin`.

## Implementación

La extensión 0.0.62, Agent Plugin 0.0.46 y MCP-SDD 0.1.10 incorporan el runner
Python de integración final. Los archivos `unittest` se crean y comprueban antes
de implementar, con hashes y sesión de autoría fijados por el host. Las salidas
relacionadas se incluyen en el snapshot. Las pruebas finales quedan fuera del
cierre individual y son obligatorias en la comprobación conjunta del cambio.
Una integración fallida impide validar el cambio; el relanzamiento no repite las
implementaciones terminadas. No se modifica el esquema PostgreSQL 0024.

Playwright y revisión por agente continúan pendientes y bloqueados explícitamente.
Esta entrega no presenta la validación Python como evidencia de esos runners.

## Regresión y despliegue

- Plugin: 207 pruebas aprobadas, 3 omitidas (fixtures externas/entorno Windows).
- MCP-SDD: 290 aprobadas, 1 omitida; PostgreSQL desechable
  `mcp_sdd_test_runners_20261209`, migrado a head.
- Casos nuevos: integración preparada antes de implementar; asociación y snapshot
  de salidas relacionadas; rechazo de tareas relacionadas ausentes/rechazadas;
  fallo final y relanzamiento sin reimplementar; cierre individual sin integración;
  rechazo de cierre final con recibos incompletos.
- Regresión de delegación: solicitud literal sin mutación, aislamiento por sesión,
  retirada al acabar la petición y preservación de denegaciones anteriores.
- Ruff de archivos Python modificados y `git diff --check`: correctos.
- VSIX instalado mediante `code --install-extension --force`. Hashes de módulos
  instalados/fuente y manifiesto coinciden; plugin nativo sincronizado. Harness
  activo con 5 agentes y 70 herramientas MCP.

## Validación GUI

Evidencias locales en
`plugin_sdd_v02-main/test-results/runners-final-20261209/` (excluidas de Git).
No se guardan razonamientos ni conversaciones privadas como evidencia.

Ciclo 012 (`GUI-RUNNERS-20261209-012`): creado y aprobado el requisito desde la
GUI. El coordinador omitió «exactamente DOS tareas» al resumir la petición para
el delegado; el requisito solo conservó el número de scripts y la spec negó que
hubiera cardinalidad de tareas. Se interrumpió el ciclo con una spec y cero tareas.
El contrato registra este fallo. El host ahora adjunta la solicitud literal a la
delegación; el agente conserva las restricciones explícitas aunque falten en el
resumen, sin saltarse la fase actual.

Ciclo 013 (`GUI-RUNNERS-20261209-013`): requisito nuevo creado por el agente;
Codex verificó la cardinalidad literal y lo aprobó mediante el diálogo humano.
La spec conservó expected_task_count=2 y el plan creó exactamente dos tareas ready
sin dependencias. El catálogo quedó bloqueado con siete casos individuales: el
coordinador interpretó una regla condicional como una prohibición canónica de
integración inexistente. No hubo implementación. Se registra el fallo en el
contrato y se corrige transmitiendo una política booleana efectiva releída de la
spec, sin inferirla de ejemplos textuales. La documentación empaquetada se
actualiza para anunciar el soporte real de integración final.

Ciclo 014 (`GUI-RUNNERS-20261209-014`): requisito nuevo generado por el agente,
cardinalidad y política explícita false verificadas antes de la aprobación humana.
Se observa el resto del flujo con consultas de solo lectura y metadatos filtrados.
El resultado final se añade al terminar el ciclo.

El ciclo 014 sufrió timeout de planificación sin plan persistido. Se recuperó
mediante el botón de continuar la spec, con sesión nueva: un plan, dos ready sin
dependencias. La revisión detectó que AC-09 no llegó a acceptance_checks y un
oráculo ambiguo para cero; se detuvo con dos casos de catálogo y cero runs.
Se añadió expected_final_test_count: el backend exige el número exacto de casos
finales obligatorios por spec y rechaza omisión, opcionalidad o exceso. Los prompts
conservan el criterio funcional conjunto bajo su propietaria y explicitan 0+n=n.

El ciclo 015 repetirá requisito, aprobación GUI y ejecución automática con conteo
final fijado a 1. La regresión automatizada cubre los nuevos rechazos del contrato.


Ciclo 015: se preservó el criterio final y se registraron tres revisiones de tests
parametrizados, una final. La preparación quedó bloqueada por stderr truncado:
unittest emitió quince diagnósticos de producto ausente y superó 16 KiB. No hubo
implementación ni evidencia preparada sellada. La 0.0.62 acota a doce diagnósticos
con límites en bytes UTF-8 y conserva el resumen completo. Regresión del broker:
50 subtests fallidos con mensajes Unicode, recibo sin truncar y clasificación
funcional roja. Se mantiene el rechazo de recibos truncados.

Delegación adicional a Copilot: diseño Playwright corregido y prototipo en copias
independientes. El proceso salió con `You have exceeded your monthly quota`;
no se integran los cambios incompletos. Respaldados fuera de Git y descritos en
`PLAN_PLAYWRIGHT_COPILOT_2026-12-09.md`. La última corrección mínima se completó
con Codex ante ese bloqueo. Pendiente comprobar la GUI con requisito nuevo.


Ciclo 016: nueva solicitud humana enviada desde la GUI con la versión 0.0.62.
El harness devolvió `You have exceeded your monthly quota` en seis segundos;
no se llegó a persistir cambio ni requisito. Este resultado confirma que el
bloqueo externo afecta también al SDK de la GUI, además de Copilot CLI.
La validación integral del runner final queda PENDIENTE: no se declara éxito ni
se crean artefactos sintéticos para sustituir al agente. Instalación 0.0.62 y
hashes de fuente/paquete/instalado comprobados. Regresión completa: 207 pasan,
3 omitidas; tras endurecer límites UTF-8, 21 tests de runner/scheduler pasan.
Backend: 290 pasan, 1 omitida; 15 tests de catálogo pasan tras ampliar el caso
que rechaza integración opcional. Repositorios actualizados en main.

Pendientes: repetir ciclo completo nuevo cuando Copilot tenga capacidad; revisar,
completar y probar el prototipo Playwright antes de integrarlo; después runner de
revisión por agente y computer-use. Las pruebas Python 010/011 previas no se
reutilizan como prueba de los nuevos runners.

Actualización posterior: runner Playwright HTML estático integrado en 0.0.63,
Agent Plugin 0.0.47 y MCP-SDD 0.1.11, con Chromium real y runtime persistente
comprobados. Ver VALIDACION_PLAYWRIGHT_2026-12-09.md para alcance y resultados.
El intento GUI nuevo 017 sigue bloqueado por cuota antes de crear el requisito.
