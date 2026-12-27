# Interfaz local de skills v1 · Propuesta para ambos equipos

El registro publica candidatas y entrega versiones. SDD_v4 interpreta la tarea, decide el conjunto mínimo, verifica y compone el mensaje. El agente de recuperación reside en SDD_v4. El registro desconoce el prompt y no tiene acceso al worktree.

## Convenciones

HTTP con JSON UTF-8 sobre loopback, URL configurable, credencial de servicio externa mediante Bearer vinculada a proyectos y operaciones permitidas. Validar el proyecto contra la credencial en cada operación. SDD_v4 solo puede descubrir, leer y aportar evidencia. No recibe acceso SQL ni permisos editoriales. Todos los ejemplos de [intercambios.json](intercambios.json) son datos sintéticos, sin secretos. Cada par define los campos obligatorios de esa operación. Los identificadores son cadenas opacas, la revisión es un entero positivo y los costes son enteros no negativos. Las listas vacías son válidas. Aceptar campos adicionales informativos. Cambios incompatibles requieren otra versión de ruta y pruebas de ambos equipos.

## 1. POST /v1/candidates

Una petición por conjunto de necesidades de la sesión. Enviar proyecto, nodo, fase, tokenizador versionado, necesidades por dominio y términos breves. Las fases iniciales son requirements, planning, execution y testing. Los dominios iniciales son frontend, backend, databricks, powerbi y transversal. Usar transversal si se desconoce el dominio. No enviar el requisito completo ni el historial. Omitir revision para consultar la activa o suministrarla para reproducir. Sin necesidades, SDD_v4 puede omitir la llamada.

El servidor aplica permisos, publicación, revocación y alcance por combinación de nodo, fase y dominio. Devuelve HTTP 200, revisión fija y metadatos de las coincidencias exactas y de hasta diez coincidencias textuales adicionales por necesidad. Incluir dependencias transitivas elegibles aunque no coincidan con la consulta. Excluir candidatas con dependencias inaccesibles. El campo match admite exact, text y dependency. La prioridad es exact, text y dependency si concurren. score es relevancia entre 0 y 1 dentro de la consulta. Ordenar por puntuación descendente e ID ascendente. Los identificadores de versión son únicos. Las relaciones usan esos identificadores. No exponer relaciones privadas ajenas al conjunto visible. El coste es del cuerpo para el tokenizador solicitado. Un coste desconocido se representa con null y el consumidor descarta esa versión. Una búsqueda válida sin resultados devuelve items vacío. Ninguna respuesta de búsqueda incluye el cuerpo.

## 2. POST /v1/documents

El cliente solicita exactamente los versionId elegidos en la revisión fijada y repite el ámbito de consulta. El registro revalida permisos, alcance, dependencias, conflictos y revocaciones en la lectura. Devuelve HTTP 200 con el lote completo o un error sin cuerpos. La retirada respeta consultas ya fijadas y la revocación prevalece sobre cualquier revisión. El digest de intercambio es SHA-256 hexadecimal de los bytes UTF-8 del cuerpo exacto, sin normalización adicional. Es distinto de la huella editorial que incluye metadatos. El cliente compara cada cuerpo con el digest obtenido en candidates, verifica igualdad de conjuntos sin duplicados y cuenta tokens del bloque final. Una discrepancia de integridad bloquea el lanzamiento. No existe alternativa automática a otra versión.

## 3. POST /v1/outcomes

SDD_v4 envía un evento sanitizado por decisión finalizada, incluso si el conjunto es vacío. revision puede ser null si no hubo consulta. status admite selected, none, unresolved, unavailable o blocked. delivery distingue skipped, simulated, confirmed y failed. result admite PASS, FAIL, BLOCKED o NOT_RUN. evidenceRefs contiene identificadores autorizados, nunca archivos, prompts o credenciales. Para evaluación en observación usar simulated. La primera recepción devuelve 201. Repetir el mismo eventId y contenido devuelve 200 con el mismo recibo. Reutilizar la clave con contenido diferente devuelve 409. El registro conserva eventos sin modificar publicaciones. La falta de recibo no relanza una tarea.

## 4. Fallos y aceptación cruzada

| Respuesta | Acción del consumidor |
|---|---|
| 400 invalid_request, 401 unauthenticated, 403 forbidden, 404 unknown_version | Bloquear la integración de esa invocación, registrar código y corregir configuración o contrato |
| 409 revision_conflict, invalid_bundle o event_conflict | No cambiar de revisión silenciosamente. Resolver el conflicto antes de repetir la operación afectada |
| 410 revoked | Bloquear la entrega y descartar copias locales |
| 503 unavailable o timeout | Degradación explícita. Para resultados, guardar en cola local y reenviar con el mismo eventId |

Los errores llevan code y requestId. Usar timeout total inicial de un segundo para la resolución. La política del host decide si permite continuar sin guías ante indisponibilidad. En modo observación ningún error de integración afecta a la sesión real.

El productor ejecutará los ejemplos contra un registro sembrado y el consumidor contra un servidor simulado. Verificar adicionalmente lista vacía, dependencia ausente, digest manipulado, credencial de otro proyecto, revocación entre llamadas y repetición de evento. Antes del piloto ejecutar las mismas pruebas con ambos componentes reales. Toda modificación de v1 se distribuye con ejemplos idénticos en los dos paquetes.
