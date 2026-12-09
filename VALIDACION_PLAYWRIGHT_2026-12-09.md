# Runner de HTML estático · 9 de diciembre de 2026

Implementado en plugin 0.0.63, Agent Plugin 0.0.47 y MCP-SDD 0.1.11.
Catálogo `mode=script`, `runner=playwright_html`; Python mantiene `python_unittest`
y compatibilidad con revisiones históricas sin runner. No hay migración SQL.

El autor independiente entrega un manifest JSON versionado dentro de tests/sdd,
con target limitado a expected_outputs y assertions declarativas de título exacto,
texto contenido en body, visibilidad CSS y conteo CSS. No recibe permiso para
comandos, código de test arbitrario, mounts, runtime ni red. HTML ausente/assertions
rojas son resultados funcionales iniciales; errores de infraestructura, artefactos
inválidos o capacidad no configurada bloquean. Backend valida/sella el manifest y
vincula runner, revisión, digest, sesión autora y configuración. Los checks siguen
el cierre de tarea y la fase final con las reservas/fences existentes.

El host fija Node 22, Playwright/Core y el árbol completo de Chromium mediante
rutas/versiones/hashes fuera del workspace; revalida antes y después. Bubblewrap
monta workspace/runtime en lectura, sin HOME del usuario, secretos ni red. El
browser solo puede navegar al HTML autorizado; recursos externos bloqueados.
No se admiten servidores de aplicación ni computer-use. agent_review sigue pendiente.

## Validación de desarrollo

- 211 tests del plugin aprobados, 3 omitidos: fixtures CRUD externas y Windows.
- 293 tests backend aprobados y 1 omitido, en PostgreSQL desechable
  mcp_sdd_test_runners_20261209; Ruff y git diff --check correctos.
- Chromium real dentro de Bubblewrap: HTML ausente rojo, DOM verde/rojo,
  symlinks rechazados y servidor HTTP local real que recibe cero solicitudes.
- Prueba de flujo con autoría de manifest previa a implementar el HTML de fixture,
  sellado del resultado inicial rojo, ejecución y comprobaciones task/final verdes.
- Backend: rechazo de target ajeno, esquema/código/assertions inválidos,
  certificado por runner y obsolescencia tras alterar el artefacto.
- Replay de definición histórica sin runner conserva ID y contenido originales;
  runner desconocido y runner ejecutable en agent_review rechazados.
- El prototipo inicial de Copilot tenía fallos de probe Bubblewrap, regex, extensión,
  scope de manifest, recursos del navegador y ubicación del ajuste. Se corrigieron
  antes de integrar; Copilot continuó bloqueado por cuota y Codex completó el trabajo.

## Despliegue y límites de la evidencia

Runtime persistente instalado fuera del proyecto y configuración de usuario fijada
por hash. Copia de seguridad del ajuste previo en
~/.local/share/plugin-sdd-backups/playwright-20261209/ (permisos privados).
Prueba adicional con ese runtime persistente y Chromium real; recibo local en
plugin_sdd_v02-main/test-results/playwright-html-20261209/.

Estas pruebas son fixtures de desarrollo: NO equivalen a un ciclo GUI con agentes
creando los artefactos canónicos. Copilot CLI sigue devolviendo cuota mensual
agotada. La prueba GUI de requisito nuevo y la ejecución integral por los agentes
quedan pendientes; no se fabrican datos de negocio para sustituirlas. Los ciclos
Python anteriores no se presentan como evidencia GUI de este runner.

Confirmación GUI: tras instalar y reiniciar 0.0.63, harness activo con 5 agentes,
1 skill y 70 tools MCP. Solicitud humana nueva GUI-RUNNERS-20261209-017 enviada;
SDK respondió cuota mensual agotada en seis segundos. Consulta de solo lectura:
0 cambios con esa clave. Captura local gui-quota-017.png. Fuente/VSIX instalado
y plugin nativo coinciden por hash. No se registra una validación integral exitosa.

Endurecimiento final: tipos malformados de runner/assertion se rechazan con error
explícito, sin excepción no controlada. Las 36 pruebas de preparación/catálogo
pasan tras esa corrección; Ruff correcto.
