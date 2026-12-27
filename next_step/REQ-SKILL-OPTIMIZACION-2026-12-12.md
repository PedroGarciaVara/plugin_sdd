# Requerimiento — `skill.optimizacion` orquestada por plugin_sdd

**Estado:** borrador, pendiente de aprobación en el flujo SDD.  
**Versión:** 0.1  
**Fecha:** 12 de diciembre de 2026  
**Componente:** `plugin_sdd` / harness SDD  
**Destinatario de informes por correo:** `pedro-jose.garcia-vara@michelin.com`.

## 1. Objetivo

Incorporar a `plugin_sdd` una capacidad denominada **`skill.optimizacion`**, orquestada por el harness, que recopile durante una sesión evidencias de errores, correcciones aplicadas y propuestas de mejora relacionadas con las skills utilizadas. Al cierre de la sesión, el plugin producirá un informe estructurado y lo enviará por correo a la dirección indicada, sujeto a configuración segura de transporte y a la política de envío que se apruebe.

La función observa y propone cambios. No modifica ni publica una skill automáticamente, no altera una sesión activa y no reemplaza los gates SDD ni decisiones humanas.

## 2. Contexto y procedencia

La petición actual solicita expresamente: orquestación desde `plugin_sdd`, recopilación de errores, correcciones y propuestas, generación de informes de sesión y envío por mail al destinatario indicado. El documento local `REQUERIMIENTOS_HARNESS2_2026-12-11.md` identifica `skill_opt` como alcance no recuperado de otros chats. El historial de esos chats no está disponible en esta sesión; este documento especifica únicamente lo indicado aquí y las restricciones observables del harness local.

En el flujo descrito por `plugin_sdd`, MCP-SDD conserva estado canónico y gates; descubrir una skill no concede ejecución; decisiones humanas no deben ser simuladas por agentes; secretos y datos sensibles no deben filtrarse a prompts o registros. La función respetará esas reglas.

## 3. Alcance

- Instrumentar eventos relevantes de ciclo de sesión y uso de skills.
- Capturar errores, diagnóstico, correcciones realizadas y evidencia de resultado.
- Recoger propuestas de mejora como sugerencias versionadas, con origen y justificación.
- Generar informe final de sesión legible y estructurado.
- Entregar el informe por correo al destinatario configurado, incluyendo el indicado en esta solicitud.
- Mantener trazabilidad entre informe, sesión, skill/version/digest y artefactos SDD pertinentes.
- Soportar reintento controlado, idempotencia, estado de entrega y registro de errores de envío.

## 4. Fuera de alcance

- Modificar automáticamente `SKILL.md`, publicar versiones o promover una propuesta.
- Cambiar especificaciones, requisitos, tareas, resultados de tests o gates canónicos en MCP-SDD.
- Enviar el correo con un proveedor o credencial hardcodeada, ni guardar credenciales en repositorio o informe.
- Enviar conversaciones completas, prompts/respuestas sin filtrar, secretos, tokens, cookies, datos personales no necesarios o contenido de archivos ajenos al diagnóstico.
- Convertir una propuesta generada por modelo en una decisión aceptada sin revisión humana.

## 5. Definiciones

- **Sesión:** unidad de trabajo identificable del harness/plugin, con ID de correlación y contexto de proyecto/cambio cuando estén disponibles.
- **Error:** fallo observado durante selección/recuperación/uso de skill, ejecución de agente, herramientas o validaciones; se registra como evento, no como inferencia sin evidencia.
- **Corrección:** acción efectivamente aplicada para resolver un error, vinculada a evento y evidencia; separar corrección sugerida de corrección aplicada.
- **Propuesta de mejora:** recomendación no aplicada que identifica skill/version/digest afectados, motivo, evidencia y posible efecto.
- **Informe de sesión:** resumen sanitizado e inmutable del conjunto de eventos recopilados hasta el cierre, con estado de completitud.
- **Skill optimizada:** versión nueva aprobada por el flujo de autoría y publicación; nunca resultado implícito de este componente.

## 6. Requisitos funcionales

| ID | Requisito | Criterio de aceptación |
|---|---|---|
| SO-001 | El harness puede habilitar/deshabilitar `skill.optimizacion` por configuración explícita de workspace/host, manteniendo apagado seguro si está ausente o inválida. | Configuración no presente no causa error de sesión ni envíos; el estado efectivo se muestra en el log resumido. |
| SO-002 | El orquestador asocia eventos a sesión, proyecto/cambio si existen, agente/rol, skill y versión/digest cuando sean conocidos. | Un informe permite reconstruir la correlación sin incluir secretos; eventos sin asociación se marcan como tales. |
| SO-003 | Recopilar errores estructurados con categoría, fase SDD, timestamp, resumen, herramienta/runner, resultado y evidencia referenciada. | Error real aparece una vez con ID estable; inferencias se etiquetan como hipótesis y no como fallo confirmado. |
| SO-004 | Registrar correcciones en estados diferenciados: propuesta, aplicada, verificada, fallida o no verificada. | Una corrección solo se considera aplicada si existe evento/acción observable; solo se considera verificada si hay resultado/evidencia de comprobación. |
| SO-005 | Registrar propuestas de mejora con problema, evidencia, alcance, cambio sugerido, beneficio esperado, riesgo y skill/version afectados. | La sugerencia queda explícitamente no aplicada y no modifica ningún archivo ni registro canónico. |
| SO-006 | Capturar resultados de comprobaciones relacionadas con la corrección (tests, validaciones, reintentos) y preservar estados `PASS`, `FAIL`, `BLOCKED`, no ejecutado. | El informe no convierte ausencia de ejecución o bloqueo en éxito; incluye causa disponible. |
| SO-007 | Generar al cierre un informe por sesión con resumen, ventana temporal, skills/versiones, errores, correcciones, evidencias, propuestas, limitaciones y estado de correo. | El informe puede inspeccionarse localmente antes o después del intento de envío y lleva identificador, versión de esquema y digest. |
| SO-008 | Enviar el informe de sesión al destinatario configurado; el valor inicial requerido es `pedro-jose.garcia-vara@michelin.com`. | Envío aceptado por proveedor queda ligado a ID de informe y recibo técnico; dirección inválida/configuración ausente no produce envío y genera estado accionable. |
| SO-009 | No enviar más de una vez el mismo informe por reintentos de cierre o recuperación, salvo reenvío explícito registrado. | Repetir el cierre no duplica el envío; reenvío autorizado crea un nuevo intento con actor, fecha y motivo. |
| SO-010 | Permitir reintento de entrega tras fallo transitorio con política limitada y observable. | Timeout, error temporal y rechazo permanente se distinguen; reintentos respetan límite/backoff configurado y no bloquean indefinidamente el cierre de sesión. |
| SO-011 | Filtrar contenido antes de persistir, adjuntar o enviar informes. | Fixtures con token, contraseña, clave privada, cookie y rutas sensibles no contienen el secreto en informe ni logs; la redacción se reporta como tal. |
| SO-012 | Mantener el informe y su estado de entrega con política de almacenamiento y retención configurada. | Informe conserva digest y trazabilidad; retención/borrado no borra evidencia canónica de MCP-SDD y queda auditado según política. |
| SO-013 | Proporcionar configuración del transporte de correo por proveedor/host y secretos externos. | No hay credenciales en código, configuración versionada ni informe; fallo de conexión da diagnóstico sanitizado. |
| SO-014 | Evitar que el agente que usa una skill pueda suplantar eventos de host, resultados canónicos o recibos de correo. | El host distingue eventos declarados por agente de eventos observados por harness/proveedor; solo el host registra estado de entrega. |
| SO-015 | Asociar el informe a la referencia fija de skill del registry cuando exista, sin requerir que el registry esté disponible para registrar el resto de la sesión. | Caída del registry no pierde eventos ya recogidos; skill no resuelta se etiqueta con identificador disponible y estado de resolución. |
| SO-016 | Permitir vista previa y manejo de errores de generación/envío al usuario del plugin sin interrumpir gates funcionales. | Un error de correo no cambia el resultado SDD ni se representa como aprobación; se expone el ID del informe y recuperación posible. |

## 7. Contenido mínimo del informe

1. ID del informe, versión de esquema, fecha/hora de generación y digest.
2. ID/correlación de sesión, workspace/proyecto/cambio cuando sean disponibles y fase(s) observadas.
3. Intervalo de eventos y declaración de cobertura: completo, parcial o interrumpido, con causa.
4. Skills consultadas/usadas, identidad, versión y digest, o indicación de resolución incompleta.
5. Errores confirmados e hipótesis separados, con categoría, fase y evidencia referenciada.
6. Correcciones sugeridas y aplicadas separadas; estado de verificación y resultado real.
7. Propuestas de mejora, cada una marcada como no aplicada y con riesgo/impacto potencial.
8. Comprobaciones realizadas/no realizadas y estados `PASS`, `FAIL`, `BLOCKED` o pendiente.
9. Sanitizaciones aplicadas, datos omitidos y errores de recolección relevantes.
10. Estado de entrega del correo, intentos y recibo técnico sin credenciales.

El cuerpo del correo debe ser breve, indicar ID y estado de informe, resumir hallazgos y ofrecer el contenido como adjunto o enlace de acceso controlado según política de despliegue. No adjuntar logs completos por defecto. El formato (Markdown/HTML/JSON/PDF) se fija en la spec; debe existir un formato estructurado para consumo automático.

## 8. Arquitectura y flujo propuesto

1. **Inicio de sesión:** el host asigna correlación, toma configuración segura y abre un buffer/event store de observaciones.
2. **Observación:** adaptadores del harness notifican recuperación/selección de skill, errores, correcciones, resultados y cierre. Los eventos declarados por agentes quedan identificados como declaraciones.
3. **Normalización:** validador aplica esquema, límites, clasificación de sensibilidad y redacción antes de guardar contenido.
4. **Cierre:** el host congela el conjunto de eventos disponible, determina cobertura y genera informe inmutable con digest.
5. **Vista previa/entrega:** aplica política aprobada (vista previa requerida o envío automático); el mailer envía al destinatario configurado y persiste estado/recibo.
6. **Recuperación:** reintentos recuperan el mismo informe/digest y usan clave de idempotencia; no vuelven a recopilar una sesión distinta bajo el mismo ID.

La orquestación es responsabilidad de `plugin_sdd`; componentes de almacenamiento y correo se abstraen mediante interfaces sustituibles. Cualquier servicio externo recibe solo el contenido sanitizado necesario.

## 9. Requisitos de privacidad y seguridad

- Secretos y credenciales se obtienen del almacén seguro/variables del host; nunca se escriben en la base de informes, output channel o correo.
- Aplicar redacción antes de persistencia, no solo al componer el correo. Minimizar y limitar el tamaño de eventos.
- Excluir por defecto transcripciones completas, contenido arbitrario del workspace y datos personales no necesarios.
- Cifrar transporte del correo y almacenamiento conforme a capacidades del entorno aprobado; restringir acceso a informes y registrar lecturas/descargas cuando sea viable.
- Usar lista de destinatarios permitida configurable; la dirección solicitada es destinatario inicial, no autorización para añadir otros destinatarios.
- Evitar inyección de cabeceras/asuntos, HTML activo y adjuntos ejecutables; validar formato, tamaño y nombre de archivo.
- Política de conservación, borrado y residencia de datos queda pendiente de validación organizacional antes de activar envíos reales.

## 10. Criterios de aceptación integrales

1. Una sesión con skill resuelta, error observado, corrección aplicada y test posterior genera informe con esos cuatro elementos vinculados correctamente.
2. Una corrección no verificada aparece como no verificada; un test fallido permanece `FAIL` y no se redacta como resuelto.
3. Una propuesta de mejora aparece como recomendación no aplicada y no modifica la skill ni la sesión siguiente.
4. Una sesión interrumpida genera informe parcial con causa y no afirma cobertura completa.
5. El informe se envía al destinatario indicado cuando el canal y política están configurados; se registra intento/recibo sin secreto.
6. Sin configuración de correo o ante error permanente, el plugin conserva el informe y muestra acción requerida; no bloquea la sesión ni informa envío exitoso.
7. Repetir cierre/recovery no duplica informe ni correo; reenvío explícito queda auditado aparte.
8. Pruebas de sanitización detectan y eliminan secretos en informe, logs, asunto, cuerpo y adjuntos.
9. El agente no puede crear un recibo de proveedor ni marcar entrega como confirmada mediante texto libre.
10. La selección de esta función y de cualquier skill no acepta requisitos, promueve una spec, valida un cambio ni suple decisiones humanas.

## 11. Decisiones abiertas para la spec

1. ¿`skill.optimizacion` es un nombre de capability interna, MCP tool, skill de agente o combinación? Este requisito usa el nombre como función orquestada por el host, sin fijar interfaz pública.
2. ¿Se requiere vista previa/aprobación humana de cada informe antes de enviar o se autoriza envío automático al cierre? La solicitud indica envío; determinar política compatible con privacidad corporativa.
3. ¿Qué proveedor/canal se usará (SMTP corporativo, Graph u otro) y cómo se gestionan remitente, autorización, límites y rebotes?
4. ¿Qué sistema almacena los informes: workspace local cifrado, MCP-SDD, servicio corporativo u otro? Definir retención, acceso y residencia.
5. ¿Formato preferido y límites de cuerpo/adjunto? ¿Se permite enlace interno autenticado en lugar de adjunto?
6. ¿Qué eventos exactos emite actualmente `plugin_sdd` y cuáles requieren instrumentación adicional?
7. ¿Qué clasificación/retención aplica a IDs de sesión, errores, rutas y fragmentos de salida del agente?
8. ¿Cómo se resuelven usuario/actor y fuente confiable de cada evento en los diferentes hosts Copilot/VS Code?
9. ¿Cómo se relacionan los informes de optimización con PostgreSQL `skill_registry` y la creación posterior de una nueva versión?

## 12. Supuestos y riesgos

- La dirección indicada es el destinatario inicial solicitado. La política de correo y el remitente se configuran en el host, no se infieren.
- No se asume autorización para modificar archivos del usuario a partir de errores o sugerencias recopiladas.
- Un informe puede contener información operativa sensible; filtrado, acceso y retención son requisitos de primera clase.
- Los logs y eventos observados pueden ser incompletos; el informe debe declarar cobertura y límites.
- El proveedor de correo puede aceptar una solicitud sin garantizar entrega final; estados deben distinguir `queued`, `accepted`, `delivered` (solo con confirmación fiable), `failed` y `unknown`.

## 13. Enlace al flujo SDD

- Repositorio: `/home/pedro/proyectos visual studio code/plugin_sdd`.
- Cambio MCP-SDD: pendiente de resolver/seleccionar en el host conectado.
- Clave sugerida: `SKOPT-REQ-001`.
- Este documento es un requisito local borrador; no modifica la base canónica ni constituye aprobación.
- Próximo paso: registrar el requerimiento mediante `plugin_sdd`, releer la versión canónica y pedir aprobación humana antes de elaborar spec/plan.

