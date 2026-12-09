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
