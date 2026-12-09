# Siguiente runner: propuesta de GitHub Copilot

Estado: diseño revisado; implementación parcial interrumpida por cuota mensual de
Copilot CLI. NO integrada ni validada en GUI. Copias de trabajo en ramas locales
`runners-playwright`, con respaldo privado en
`~/.local/share/plugin-sdd-backups/playwright-partial-20261209/`.
La primera propuesta se devolvió para corregir mode y validación humana de tareas;
la siguiente es la propuesta corregida de Copilot, aún sujeta a revisión del diff
implementado y a pruebas reales. Codex supervisa; se prioriza delegar el trabajo a
Copilot cuando su cuenta vuelva a tener capacidad.

**Diseño corregido:** añadir Playwright como runner tipado dentro de `mode: "script"`; no introducir otro `mode`. El catálogo conserva `script | agent_review`. En este incremento solo se ejecutan scripts Python existentes y el nuevo runner Playwright; `agent_review` y computer-use siguen sin runner disponible. El host prepara los artefactos, ejecuta las pruebas iniciales y los checks posteriores/finales automáticamente. La única aceptación humana es la del cambio completo.

**Archivos a cambiar**
- Plugin: `src/runtime/preparedTestRunner.ts` (selección por runner y resultado inicial normalizado); `src/runtime/testArtifactAuthor.ts` (ruta/extensión reservada por runner, sin rutas del agente); `src/runtime/testPreparationScheduler.ts` (preparación, ejecución inicial y sellado tipados); `src/runtime/isolatedCheckBroker.ts` (perfil de sandbox Playwright controlado por host); `src/runtime/executionScheduler.ts` (vincular recibos a runner, revisión, hash y fence).
- Plugin, archivo nuevo: `src/runtime/playwrightHtmlRunner.ts`. Recibe un manifiesto declarativo acotado escrito por agent-test antes de implementar, carga el HTML objetivo mediante `file://` desde una ruta de salida permitida y evalúa aserciones acotadas; no ejecuta código de test arbitrario ni inicia servidores.
- MCP: `src/mcp_sdd/test_catalog.py` (campo opcional `runner`, default compatible `python_unittest`; `playwright_html` permitido solo con `mode=script`); `src/mcp_sdd/test_preparation.py` (validación por runner y evidencia inicial); `src/mcp_sdd/execution.py` (validación y persistencia de recibos task/final).
- Pruebas: plugin `tests/preparedTestRunner.test.js`, `tests/isolatedCheckBroker.test.js`, `tests/testPreparationScheduler.test.js`, `tests/executionScheduler.test.js` y nueva `tests/playwrightHtmlRunner.test.js`; MCP `tests/test_test_catalog.py`, `tests/test_test_preparation.py` y `tests/test_execution.py`.

**Contratos y límites:** las definiciones históricas sin `runner` siguen siendo Python; las rutas `.py` y el comportamiento actual no cambian. Playwright usa un esquema de manifiesto versionado y `.json`, solo apunta a `expected_outputs` autorizados. Node, paquete Playwright, navegador, versiones, hashes y opciones de lanzamiento son fijados por el host e incluidos en `configurationDigest`; el agente solo selecciona el check configurado. El sandbox mantiene entorno limpio, HOME temporal, workspace/runtime de solo lectura y sin red; no recibe credenciales ni HOME real. Un fallo de aserción inicial produce resultado funcional rojo y permite preparar/sellar; fallo de infraestructura, artefacto inválido o cero aserciones bloquea. Los recibos iniciales vinculan revisión/hash, snapshot y configuración, más `preparation_id/generation`; los task/final vinculan además el fence de ejecución. Se conserva `origin: host_script` y se añade el runner explícito.

**Aceptación negativa:** rechazar mode tercero, runner desconocido o runner no compatible con `script`; rechazar `agent_review` en preparación; traversal, symlinks, salida fuera de alcance, manifiesto vacío/malformado y artefacto alterado; impedir accesos HTTP/HTTPS —incluido localhost—, recursos externos y arranque de servidor; rechazar recibos con revisión/hash/snapshot/configuración/fence ausentes, discrepantes o reutilizados. No ejecuté comandos ni usé MCP/DB.


## Actualización: incremento integrado en 0.0.63

Copilot siguió bloqueado por cuota mensual al reintentar. Codex completó y revisó
el prototipo: corrigió la prueba de capacidad de Bubblewrap, regex y extensiones,
montaje de recursos de Chromium, scope del manifest, ubicación del ajuste y sellado
backend. Implementados manifiestos de HTML estático, hashes del árbol del runtime
comprobados antes/después, rechazo de runtime dentro del workspace y compatibilidad
con revisiones antiguas sin runner. Pruebas reales de Chromium para DOM verde/rojo,
HTML ausente, symlinks y un servidor HTTP local que no recibe solicitudes.
Flujo de desarrollo prepara/seal antes de implementar y repite checks al cierre y
al final. No equivale a validación GUI con agentes; esa prueba sigue bloqueada por
la cuota. Servidores web, agent_review y computer-use siguen pendientes.
