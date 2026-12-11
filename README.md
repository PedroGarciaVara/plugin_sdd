# plugin_sdd

Harness SDD para Visual Studio Code y GitHub Copilot SDK, integrado con MCP-SDD.

El código de la extensión y el Agent Plugin se conserva en `plugin_sdd_v02-main/`.
Los contratos, planes y validaciones del proyecto están en esta raíz.

```bash
cd plugin_sdd_v02-main
npm ci
npm run compile
node --test tests/*.test.js
```

Consulta [la documentación de la extensión](plugin_sdd_v02-main/README.md) y
[la validación del flujo de tests](VALIDACION_PREPARACION_TESTS_2026-12-09.md).

Backend asociado: [mcp_sdd](https://github.com/PedroGarciaVara/mcp_sdd).
Los paquetes, dependencias, credenciales y resultados locales no se versionan.

El runner aislado Python prepara y ejecuta pruebas de tarea y de integración
final (`execution_stage=final`). Las pruebas finales se crean antes de implementar,
se comprueban inicialmente y se vuelven a ejecutar sobre el snapshot conjunto
cuando todas las tareas han terminado. Su fallo impide validar el cambio; el
relanzamiento no repite implementaciones terminadas. Playwright y revisión por
agente requieren runners específicos y todavía se bloquean explícitamente.

Repositorios: [plugin_sdd](https://github.com/PedroGarciaVara/plugin_sdd) y
[mcp_sdd](https://github.com/PedroGarciaVara/mcp_sdd).

Desde 0.0.63, `mode=script` distingue `python_unittest` y `playwright_html`.
Playwright admite HTML estático local con manifiestos declarativos, Chromium
real aislado en Bubblewrap y runtime fijado por el host. No admite servidores
web ni recursos externos. El runner de revisión por agente sigue pendiente.

El contrato `execution_contract.tasks_independent=true` impide dependencias
internas entre las tareas de una spec. El test de integración final no crea una
dependencia de implementación. Campo omitido/false conserva el comportamiento
histórico y las dependencias entre specs siguen disponibles.
