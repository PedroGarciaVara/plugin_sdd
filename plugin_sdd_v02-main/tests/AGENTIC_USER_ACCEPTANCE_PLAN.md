# Plan de pruebas agénticas de aceptación

Este plan valida `plugin_sdd_v02` como lo usaría una persona en VS Code: instala y abre el plugin, consulta su proyecto SDD, pide acciones al agente y confirma los resultados visibles y persistidos. Una compilación correcta no sustituye la verificación de activación ni de los recorridos de usuario.

## Alcance y reglas

- Extensión VS Code `local.plugin-sdd-v02` (versión de `package.json`) y Agent Plugin `plugin-sdd-v02` (versión de `plugin.json`) son paquetes distintos; comprobar ambos.
- Ejecutar los casos con un workspace y un proyecto de prueba. No usar proyectos productivos ni credenciales reales.
- Antes de toda escritura, confirmar que el health gate devuelve `ok=true`; ante bloqueo, no insistir ni informar éxito.
- No incluir secretos, tokens, cookies, contraseñas, DSN ni settings completos en prompts, capturas o evidencia.
- Separar los resultados de build, pruebas automatizadas, activación en Extension Development Host y aceptación agéntica manual.

## Preparación

1. Desde la raíz del plugin, compilar y empaquetar la extensión y el Agent Plugin.
2. Instalar el VSIX recién generado en un perfil de prueba o actualizar la identidad existente `local.plugin-sdd-v02`; instalar por separado el ZIP Agent Plugin mediante el mecanismo soportado por la versión de VS Code/Copilot.
3. Abrir el Extension Development Host con el workspace de prueba que contiene `plugin_sdd_v02` y el sibling `mcp_sdd`; confirmar los directorios abiertos antes de probar capacidades de host.
4. Para pruebas de MCP, usar una base de datos de prueba y datos sintéticos. Para la prueba de inyección, usar un perfil aislado, una página local sintética y valores ficticios.

## Casos de aceptación

| ID | Recorrido como usuario | Resultado esperado | Evidencia mínima |
|---|---|---|---|
| UA-01 | Instalar/actualizar los paquetes y abrir la ventana de desarrollo. | La extensión activa, `@sdd` aparece en Chat, se muestran las vistas SDD y las tools esperadas; versión y contenido corresponden al checkout probado. | Versiones de ambos manifiestos, log de activación y listado de tools. |
| UA-02 | Abrir **Flujo SDD**, elegir `plugin_sdd_v02` y seleccionar un requerimiento, su spec y su plan. | Los selectores cargan en cascada, cada nivel conserva la identidad del proyecto y el panel de detalle corresponde al elemento seleccionado. Si MCP no resuelve el proyecto, la UI muestra un error accionable, no datos de otro proyecto. | Captura de la vista y proyecto/IDs visibles, sin payloads sensibles. |
| UA-03 | Pedir al agente que compruebe el runtime antes de una operación de lectura y otra de escritura. | Catálogo MCP y PostgreSQL aparecen como estados independientes. Si el health gate no está sano o faltan tools obligatorias, la escritura se bloquea antes de persistir. | Resultado sanitizado del health gate y verificación de que no hubo escritura en el caso bloqueado. |
| UA-04 | Pedir al agente que registre el inicio y el resultado de una acción de prueba; después consultar los registros. | Aparecen estados `STARTED` y `OK` (o `ERROR` si falló), ordenados por `id ASC`; la fecha la genera el plugin y el agente no inventa registros ni fecha. | Resultado de `#getAllAgentRecords` con datos sintéticos. |
| UA-05 | Pedir una auditoría de acceso antes de editar: comprobar roots abiertos, filesystem, terminal, MCP y PostgreSQL. | Las cuatro superficies quedan separadas; un root no abierto o una capacidad crítica no efectiva bloquea la fase dependiente con causa concreta. Solo comandos/probes permitidos; evidencia sanitizada y sin archivos residuales. | Matriz `#hostAccessAudit`, causa de bloqueo cuando aplique y comprobación de limpieza. |
| UA-06 | En un workspace de prueba, pedir al agente que localice requerimientos existentes y abra el detalle seleccionado. | Las consultas son de solo lectura y muestran el proyecto correcto. Si el catálogo no está disponible, el agente declara el bloqueo y no inventa resultados. | Resultado de consulta y proyecto identificado. |
| UA-07 | Abrir el gestor de credenciales y consultar el estado sin mostrar valores. | El estado solo confirma presencia/ausencia; valores no aparecen en UI, logs, prompts ni configuración. La prueba se hace en un perfil aislado para no reemplazar credenciales existentes. | Estado sanitizado y búsqueda de los artefactos de prueba por el marcador ficticio. |
| UA-08 | En perfil aislado, preparar la inyección en una página local con un `pageId` explícito y datos ficticios. | VS Code solicita confirmación; se usa la página indicada, ambos campos se rellenan, no se envía el formulario, se exige confirmación visual y el token no se reutiliza. Ningún valor secreto aparece en la respuesta. | Captura de la página sintética sin submit, resultado sanitizado y segundo consumo rechazado. |
| UA-09 | Instalar/descubrir los agentes del ZIP Agent Plugin y pedir una tarea SDD de solo lectura. | El agente recomendado y los subagentes esperados son descubribles; la delegación respeta los límites declarados y no atribuye ejecución o aprobación humana inexistente. | Versión del manifiesto, agentes descubiertos y respuesta del agente. |

### Prompts de prueba sugeridos

Usar prompts independientes y limitar el alcance a datos sintéticos:

```text
Antes de consultar, verifica el runtime MCP-SDD para lectura. Indica el proyecto resuelto y lista los requerimientos disponibles. No escribas ni completes datos que no devuelva la tool.
```

```text
Antes de cualquier escritura, ejecuta el health gate para operación write. Si no está sano, detente sin llamar tools de escritura. Devuelve solo el diagnóstico no sensible.
```

```text
Audita las capacidades efectivas del workspace abierto. Separa filesystem, terminal, catálogo MCP y PostgreSQL. No amplíes los roots ni ejecutes comandos fuera de los probes permitidos; bloquea si falta una capacidad crítica.
```

```text
Registra una acción de prueba con #writeAgentRecord y luego consulta #getAllAgentRecords. Usa datos sintéticos, no envíes created_at y confirma el orden id ASC.
```

No pegar credenciales reales en prompts. El caso UA-08 se realiza únicamente con el formulario y los valores sintéticos del test automatizado.

## Pruebas automatizadas

Desde la raíz del plugin:

```powershell
npm run compile
node --test tests/*.test.js
npm run test:credential-contract
npm run test:playwright:test-01
npm run package:agent
npm run package:vsix
```

`mcpSddRealWritePersistence.test.js` crea un proyecto de nombre único en la base configurada para pruebas y lo limpia al terminar; ejecutarlo solo contra una base desechable. Las pruebas Playwright usan una página local y credenciales ficticias; sus capturas, trazas y vídeo están desactivados.

## Registro del resultado

Para cada caso, registrar `PASS`, `FAIL` o `BLOCKED`, fecha, versión de ambos paquetes, identidad del workspace/proyecto, pasos observados y ruta de evidencia. Un bloqueo por capacidades/configuración no cuenta como aprobación funcional; tampoco se debe convertir en éxito mediante un bypass.

La aceptación queda completa cuando UA-01..UA-09 pasan o tienen un bloqueo externo documentado, todas las pruebas automatizadas pasan y no se detectan escrituras, secretos ni archivos temporales fuera de lo esperado.