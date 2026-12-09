# Revisión y mejora del webview de plugin_sdd

Fecha: 23 de octubre de 2026. Versión inicial del canvas: VSIX **0.0.37** y Agent Plugin **0.0.26**.
Actualización instalada: VSIX **0.0.38**, Agent Plugin **0.0.27** (ver corrección al final).
Backend MCP-SDD **0.1.2**, sin cambios de código en esta revisión.

## Resultado

El webview existente es ahora **Canvas SDD**. Se abre desde **Flujo SDD** al
seleccionar un proyecto del workspace y un cambio registrado en MCP-SDD.
Conserva las etapas requisito → especificación → plan → tarea, con detalle
lateral, ruta seleccionada, indicadores por alcance, filtros y tablero de tareas.
La selección y preferencias se restauran al actualizar mientras los IDs sigan
existiendo. El contenido canónico sigue en MCP-SDD.

Inspiración: [artículo de GitHub sobre Canvases](https://github.blog/ai-and-ml/github-copilot/how-canvases-make-agentic-workflows-visible-steerable-and-cost-efficient/),
publicado el 17 de agosto de 2026. Se adoptan estados visibles, relaciones
persistentes y revisión humana explícita. Esta implementación usa el webview de
VS Code; no depende de una API nativa de Canvases de Copilot. No se midió ahorro
de créditos ni se afirma una mejora de coste.

## Hallazgos corregidos

| Problema anterior | Cambio aplicado |
| --- | --- |
| La carga inicial podía llegar antes del listener del documento | Handshake `ready` antes de consultar y enviar datos |
| Actualizar podía dejar entrar un detalle antiguo | Invalidación de generación de detalle y cascadas |
| Excepciones de cascada dejaban secciones cargando | Error por sección, con recuperación mediante Actualizar |
| Sin CSP ni límites explícitos de recursos | Nonces por documento, recursos locales y enlaces de comandos deshabilitados |
| Mensajes sin validación suficiente | Objetos, tipos, tamaños e IDs de petición validados |
| Selección poco visible y navegación dependiente del ratón | Filas seleccionadas, breadcrumbs, Enter/espacio/flechas y foco conservado |
| Contexto perdido al refrescar | IDs y preferencias con getState/setState, separados por proyecto/cambio |
| Detalle potencialmente incoherente con el ID pedido | Cliente comprueba ID de respuesta y rechaza `isError` antes de deserializar contenido |
| Caché de resolución compartida entre cambios | Clave de caché incluye el cambio |

El Markdown se escapa en el host y se reconstruye con una lista limitada de
etiquetas y atributos en la UI. Los requisitos se muestran como texto literal.
**Revisión humana…** invoca el flujo interactivo del host, que selecciona
proyecto/cambio y muestra el snapshot antes de confirmar. Los tests no aprobaron
requisitos, no aceptaron cambios ni escribieron artefactos en producción.

## Evidencia de validación

- Suite completa con Node 22.23.3: **150 pasan, 0 fallan, 3 omitidas**. Las
  omitidas requieren datos PostgreSQL desechables o un entorno Windows.
- Integración posterior con una base desechable: **6 pasan, 0 omitidas**.
  Lecturas MCP reales de un requisito, dos specs y tres tareas por spec.
- Playwright: filtros, indicadores sin confundir alcance filtrado y cargado,
  tablero, teclado, restauración, cambio de ámbito, respuestas tardías, errores
  independientes, CSP y contenido hostil. Capturas a 1440 px y 430 px.
- Copilot SDK delegó a `canvas-reviewer`, sesión
  `e16cc1f0-b2e3-4d65-8394-acb72209bd12`. El subagente leyó las fuentes y ejecutó
  una herramienta del host limitada a la suite fija: 33 pasan y 1 omitida.
  Detectó pérdida de foco al reemplazar filas. Se corrigió y se añadieron
  aserciones sobre foco con Enter/espacio y tarjetas; la suite final volvió a
  pasar. No se habilitaron shell ni escrituras MCP para esta revisión.
- VS Code real con el VSIX instalado: lectura inicial, selección de requisito,
  selección de spec, planes, tareas y cambio a tablero. Ventana temporal cerrada
  al terminar. Sin recargar la ventana de trabajo del usuario.
- Paquete VSIX validado por el verificador existente: integridad y carga de
  dependencias correctas. El JS instalado y los manifiestos coinciden con los
  archivos validados.

La base histórica de pruebas `mcp_sdd_test_plugin_crud_final_20261001` se migró
hasta `20261023_0020` para que también pasara el preflight real del editor.
La base operativa `mcp_sdd` no fue modificada por las pruebas del canvas.

## Archivos y capturas

- [Guía del Canvas](plugin_sdd_v02-main/docs/CANVAS_SDD.md).
- [Render del canvas](plugin_sdd_v02-main/src/ui/requirementsCanvas.ts).
- [Controlador del webview](plugin_sdd_v02-main/src/ui/sddRequirementsView.ts).
- [Cliente MCP](plugin_sdd_v02-main/src/mcp/requirementsMcpClient.ts).
- [Evidencia estructurada](plugin_sdd_v02-main/test-results/sdd-canvas-verification-20261023.json).
- [Revisión viva de Copilot](plugin_sdd_v02-main/test-results/sdd-canvas-copilot-review.json).
- [Vista de escritorio](plugin_sdd_v02-main/test-results/sdd-canvas-desktop.png).
- [Vista estrecha](plugin_sdd_v02-main/test-results/sdd-canvas-mobile.png).
- [Canvas en VS Code](plugin_sdd_v02-main/test-results/sdd-canvas-vscode.png).
- [Tablero en VS Code](plugin_sdd_v02-main/test-results/sdd-canvas-vscode-tasks.png).

Backup del Agent Plugin anterior:
`~/.local/share/plugin-sdd-backups/agent-plugin-before-canvas-20261023`.

## Uso y límites actuales

Recarga la ventana habitual mediante **Developer: Reload Window** y abre
**Flujo SDD**, seleccionando proyecto y cambio. Si continúas con `@sdd` tras
cambiar la versión del harness, utiliza una conversación nueva.

La actualización de datos es manual. No hay suscripción a eventos del servidor,
edición inline ni cambios de estado mediante arrastre. Los indicadores resumen
solo el cambio/requisito/spec cargados, no todo el proyecto. No se reabre el
panel automáticamente tras reiniciar VS Code. No se ha probado la GUI en Windows
ni la confirmación de una aprobación humana real en esta revisión.

## Corrección al abrir Flujo SDD (0.0.38)

El preflight operativo confirmaba `verified_healthy`, pero `resolve_project`
respondía `PROJECT_NOT_FOUND`. La base operativa no tenía proyectos registrados.
La vista convertía ese estado de dominio en un error genérico del runtime.

El cliente distingue ahora el error tipado de proyecto no registrado sin
mostrar texto arbitrario del backend. El selector abre el canvas de preparación
tanto para proyectos ausentes como para proyectos registrados sin cambios.
Los fallos reales del runtime siguen mostrándose como errores. La pantalla no
crea proyectos, no inventa cambios ni solicita detalles sin contexto.
**Actualizar** vuelve al selector de cambios. **Abrir chat de Copilot** abre el
chat sin enviar mensajes, con instrucciones visibles para iniciar el proyecto.

Validado con **156 pruebas que pasan, 0 fallos y 3 omisiones**. Incluye seis
regresiones nuevas para error tipado, ausencia de cambios, fallo real de runtime,
modo preparación del host y recuperación del DOM a datos existentes.

Comprobación viva adicional: cliente MCP devolvió el error tipado esperado y
VS Code instalado 0.0.38 abrió correctamente el canvas de preparación sobre la
configuración operativa. El botón abrió el chat sin enviar mensajes. Captura:
[Preparación en VS Code](plugin_sdd_v02-main/test-results/sdd-canvas-setup-vscode.png).
La ventana temporal se cerró después de validar. La base operativa sigue sin
registros de proyecto: no se crearon requisitos ni aprobaciones de prueba.

Para usarlo: recarga la ventana habitual y ejecuta **SDD: Abrir Flujo SDD**.
Tras registrar con `@sdd` el proyecto y el primer cambio, pulsa **Actualizar**.
