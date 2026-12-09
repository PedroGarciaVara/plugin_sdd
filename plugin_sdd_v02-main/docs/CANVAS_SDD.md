# Canvas SDD

La versión VSIX 0.0.37 transforma el webview existente en una superficie de
consulta del flujo requisito → especificación → plan → tarea. Agent Plugin
0.0.26 mantiene los cuatro roles. El canvas pertenece a la extensión de VS Code;
no implementa ni depende de una API de Canvases de la aplicación Copilot.

## Diseño y uso

Desde **Flujo SDD**, selecciona el proyecto y el cambio. Las cuatro etapas
conservan visibles sus relaciones mientras inspeccionas un artefacto. Puedes
usar Enter/espacio para seleccionar y las flechas para recorrer las filas.
Buscar y filtrar afecta a las listas cargadas; los indicadores cuentan el
alcance completo cargado, incluso cuando un filtro oculta filas.

Los requisitos corresponden al cambio; las specs al requisito seleccionado;
los planes y tareas a la spec seleccionada. El tablero agrupa las tareas por
estado comunicado por MCP-SDD. Una tarea completada no implica que el cambio
haya superado la validación final humana. Los estados desconocidos se muestran
literalmente y se agrupan con los pendientes.

**Actualizar** relee los datos y restaura la ruta si los IDs siguen existiendo.
Al cambiar de proyecto/cambio se descartan las selecciones anteriores. No hay
sondeo automático ni ejecución del modelo al navegar. Se guardan solo IDs y
preferencias mediante getState/setState; el contenido y sus estados permanecen
en MCP-SDD. El cierre del panel o el reinicio de VS Code no reabre la vista de
forma automática. La fecha de actualización corresponde a la lectura de
requisitos; cada etapa presenta su propio estado de carga/error.

**Revisión humana…** abre el flujo existente del host. Este flujo solicita el
proyecto/cambio y muestra el snapshot antes de confirmar. El botón no concede
aprobación ni transfiere IDs no verificados desde el webview.

## Seguridad y fiabilidad

- CSP con nonce distinto por documento, sin scripts externos, conexiones ni
  imágenes, y sin acceso a recursos locales o enlaces de comandos.
- Mensajes entrantes validados; operaciones limitadas a lecturas y al comando
  interactivo de revisión. No se aceptan comandos arbitrarios.
- Texto de requisitos como texto literal. Markdown con escape en el host y
  reconstrucción mediante una lista limitada de elementos/atributos en la UI.
- Handshake antes de la primera carga; generaciones independientes descartan
  respuestas tardías y los errores se mantienen en su sección.
- El cliente comprueba que el ID de detalle coincide con el solicitado, separa
  la caché por cambio y rechaza envelopes MCP marcados isError.
- Sin drag-and-drop que cambie estados o aprobaciones implícitas.

## Validación

Con Node 22 y Chromium de Playwright instalado:

```sh
npm run compile
node --test tests/requirementsMcpClient.test.js tests/sddRequirementsView.test.js tests/requirementsLauncher.test.js tests/sddCanvasHost.test.js tests/sddCanvasUi.test.js
```

La prueba de integración opcional de `sddRequirementsView.test.js` requiere
`MCP_SDD_TEST_DATABASE_URL` con una base `mcp_sdd_test_*` y
`SDD_CRUD_FIXTURE_PATH` apuntando a IDs existentes de un proyecto/cambio. Solo
realiza lecturas MCP. `tests/realCanvasReview.cjs` permite una revisión viva con
Copilot autenticado: un subagente puede leer el código y ejecutar exclusivamente
la suite fija mediante una herramienta del host. No habilita shell ni escrituras.

## Referencias y decisiones

El artículo de GitHub propone estados visibles, progreso persistente y puntos
de intervención humana en una superficie compartida:
[How canvases make agentic workflows visible, steerable, and cost-efficient](https://github.blog/ai-and-ml/github-copilot/how-canvases-make-agentic-workflows-visible-steerable-and-cost-efficient/)
(17 de agosto de 2026). Aquí se adopta ese patrón sobre el webview y MCP-SDD
existentes. No se afirma una mejora de coste medida.

Las restricciones del webview siguen la
[guía oficial de VS Code](https://code.visualstudio.com/api/extension-guides/webview).

## Proyectos nuevos (0.0.38)

Si el workspace todavía no está registrado en MCP-SDD, **Flujo SDD** abre el
canvas con una pantalla de preparación. También se muestra cuando un proyecto
registrado no tiene cambios. El runtime se comprueba antes de identificar estos
estados; los fallos de disponibilidad siguen siendo errores.

La pantalla ofrece un texto para iniciar el flujo con `@sdd` y un botón que
abre el chat de Copilot sin enviar mensajes. Pide registrar el proyecto con la
ruta real y definir conjuntamente el primer cambio y sus requisitos. No crea
registros, no inventa IDs ni aprueba decisiones. **Actualizar** vuelve a
consultar los cambios y abre el selector cuando ya existen.

## Validación de specs y tareas

Selecciona una spec para **Validar spec y crear tareas**, o **Crear o continuar plan
y tareas** si ya está aprobada. El host aplica la validación automática, delega
la planificación y comprueba los artefactos persistidos antes de lanzar el
scheduler. Consulta **Sesiones de agentes** para ver al planificador y cada worker.
Durante la ejecución se actualizan las tareas de la spec seleccionada.

El tablero presenta No iniciada, En curso, Pendiente validación, Validada,
test NO OK y Rechazada. La validación corresponde a los checks del host y no abre
un gate humano por tarea. Rechazar requiere explicar por qué ya no es necesaria;
un fallo de tests usa test NO OK. Una dependencia rechazada no habilita a sus
consumidoras: se necesita revisar la planificación. La aceptación final del
cambio sigue disponible mediante la revisión humana existente.
