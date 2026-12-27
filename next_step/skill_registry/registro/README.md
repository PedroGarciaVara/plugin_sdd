# REG-001 · Registro local de skills en PostgreSQL

Borrador v0.3 · Equipo skill_registry · 23 de diciembre de 2026

## 1. Objetivo y límites

Entregar un servicio local que permita mantener procedimientos revisados, encontrar versiones aplicables a una etapa y dominio, y obtener únicamente los cuerpos solicitados. Un consumidor debe poder reproducir qué versión estaba disponible, consultar sus evidencias y proponer mejoras sin alterar sesiones en curso.

El equipo mantiene PostgreSQL, taxonomía, publicación, búsqueda, integridad, acceso y recepción de resultados. La interpretación del objetivo, elección del conjunto mínimo, gestión del presupuesto y composición del prompt corresponden al consumidor. La aceptación del servicio se realiza con un cliente de prueba sin instalar SDD_v4, LangGraph ni Copilot.

### REG-DB-01 · Conexión local de pruebas

El servicio, las migraciones y las pruebas de integración leerán las variables de entorno de PostgreSQL. La conexión de referencia es `psql -h 127.0.0.1 -U skill_registry_user -d skill_registry` en el puerto 5432. La base y el rol ya existen en el entorno de desarrollo inicial. No recrearlos al iniciar las pruebas.

| Variable | Configuración de pruebas |
|---|---|
| PGHOST | 127.0.0.1 |
| PGPORT | 5432 |
| PGDATABASE | skill_registry |
| PGUSER | skill_registry_user |
| PGPASSWORD | Contraseña temporal guardada únicamente en el entorno local como texto, conservando el cero inicial |

En una instalación nueva, desde el directorio de este entregable, crear el archivo con `install -m 600 .env.example .env` solo si aún no existe. Completar la contraseña en el editor local. El [asistente de conexión](psql-local.sh) carga el archivo de confianza con Bash y exporta las variables únicamente para el proceso de conexión. Usar sintaxis compatible con Bash y comillas simples para valores literales. No cargar archivos de terceros. La [plantilla](.env.example) se distribuye sin contraseña. Excluir el archivo real de Git, paquetes, logs, informes y procesos de SDD_v4.

Comprobar el destino con `./psql-local.sh -c 'SELECT current_database(), current_user, inet_server_addr(), inet_server_port()'`. Para abrir una sesión interactiva ejecutar `./psql-local.sh`. El servicio deberá aceptar estas mismas variables inyectadas por su entorno sin depender del script.

**Rotación tras las pruebas.** Para el mismo rol, abrir la sesión interactiva y ejecutar `\password` para cambiar la clave en PostgreSQL. Si cambia el usuario, provisionar primero el nuevo rol con los permisos necesarios. Actualizar PGUSER y PGPASSWORD en el entorno local, reiniciar los procesos que mantengan conexiones y repetir la comprobación. Editar el archivo por sí solo no modifica credenciales en PostgreSQL.

## 2. Interfaz pública

Implementar el [contrato v1](contrato-v1.md) y reproducir los [intercambios de referencia](intercambios.json). Las operaciones de gestión se ofrecen por CLI local con credenciales distintas. Mantener el vocabulario de nodos como datos configurables. Sembrar inicialmente enrichDraft y parse_spec para requirements, create_task_plan para planning, implement para execution y testing para testing. Cada nueva combinación requiere habilitación explícita.

## 3. Autoría y modelo lógico en PostgreSQL

**REG-03.** Un autor podrá crear, importar, validar, previsualizar, buscar, comparar, exportar y proponer versiones mediante API local o CLI. Un revisor podrá aprobar, publicar, retirar, revocar y restaurar una versión previa con motivo. Un operador podrá simular una búsqueda y consultar los motivos de filtrado. La primera entrega no requiere interfaz gráfica.

| Relación propuesta | Campos y restricciones esenciales |
|---|---|
| skill | UUID, slug estable único por ámbito, responsable, fecha de alta y ámbito global o proyecto. Ningún acceso entre proyectos privados |
| skill_version | UUID, skill_id, versión semántica única por skill, título, descripción corta, cuándo usar, cuándo evitar, documento Markdown original, cuerpo inyectable, idioma, origen, licencia o condición de uso, autor, fecha, resumen de cambios, SHA-256 del contenido y metadatos de selección |
| taxonomy y version_scope | Vocabularios de fase, nodo, dominio, capacidad, etiqueta y alias. Filas de aplicabilidad por combinación válida de versión, fase, nodo y dominio. Evitar productos cartesianos accidentales |
| version_capability y version_tag | Relaciones muchos a muchos, capacidades concretas que aporta, señales de activación y exclusión estructuradas, etiquetas normalizadas e índice textual |
| version_relation | Origen y destino versionados, tipo requires, conflicts o equivalent. Conflictos simétricos, dependencias sin ciclos |
| publication y catalog_revision | Revisión inmutable con versiones activas, estado, revisor, fecha y motivo. Una versión por skill y revisión. Revocaciones de seguridad consultables incluso para revisiones fijadas |
| token_count | Versión, contador y revisión del tokenizador, coste del cuerpo. El consumidor calcula el bloque final con separadores |
| outcome_event | ID de evento único por proyecto, decisión externa, sesión, revisión, versiones, estado de entrega, resultado, referencias sanitizadas y recibo |
| proposal | Decisión, versiones afectadas, evidencia referenciada, resultado, clasificación del fallo, propuesta, comparación y resolución humana |

**REG-04.** Dominios iniciales `frontend`, `backend`, `databricks`, `powerbi` y `transversal`. Admitir extensiones sin cambiar el grafo. Normalizar mayúsculas, espacios y alias como Power BI y PowerBI. Conservar tecnología, versión y operación como señales distintas. Una etiqueta como SQL admite búsqueda en varios dominios. Una capacidad como `delta.merge.idempotent` describe una operación verificable. Una skill transversal requiere evidencia positiva como cualquier otra. Si falta dominio solo podrán competir transversales justificadas. En tareas mixtas asociar cada necesidad a su dominio.

**REG-05.** Importar y exportar [SKILL.md](https://agentskills.io/specification) conservando nombre, descripción, cuerpo y metadatos originales. Completar en el registro los campos SDD ausentes. Rechazar publicación sin alcance explícito, capacidad, ejemplo positivo y negativo cercano, responsable, procedencia, contenido válido y coste calculable. Mostrar diferencias y duplicados por digest. Una reimportación idéntica será idempotente. El MVP admite instrucciones autocontenidas. Si requieren recursos ausentes, scripts o enlaces para funcionar, dejar en borrador y explicar la dependencia.

**REG-06.** Flujo de borrador a revisión y publicación transaccional. Tras publicar, todo cambio de cuerpo, alcance o disparadores crea versión. Rechazar dependencias inexistentes, incompatibles o contradictorias. Retirar afecta nuevas decisiones. Revocar impide nuevas entregas, invalida cachés y genera alerta para sesiones afectadas. Restaurar crea otra revisión sin borrar historia. Probar concurrencia entre publicación y lectura.

**REG-07.** Instancia local mediante socket o loopback, secretos externos, consultas parametrizadas y permisos separados para lectura, publicación y escritura de eventos. Migraciones reproducibles y prueba de copia y restauración con verificación de digests. Índices B-tree para identificadores y alcance, GIN para búsqueda de texto sobre título, alias, descripción, capacidades y etiquetas. Probar términos técnicos y consultas en español e inglés. El cuerpo queda fuera de las consultas de descubrimiento. Evaluar pgvector solo ante omisiones semánticas medidas.

## 4. Comportamiento del servicio

**REG-08. Descubrimiento.** Resolver alias por idioma, intersectar restricciones de ámbito y después ordenar por capacidad, título, descripción y tags. Mantener separado el conjunto de coincidencias exactas de las sugerencias por texto. Documentar pesos, reglas de desempate y revisión del algoritmo. El operador podrá explicar una búsqueda solo dentro de su ámbito. Nunca devolver todas las skills del proyecto por defecto.

**REG-09. Lectura.** Fijar la revisión de catálogo desde la primera consulta. Comprobar el lote completo en una transacción. Si se solicita una guía retirada desde una revisión anterior aún válida, servir esa versión salvo revocación. Una versión revocada invalida el lote. Mantener referencias auditables aunque ya no se permita descargar el contenido.

**REG-10. Evidencia y mejora.** Recibir resultados idempotentes, validando pertenencia de las versiones al proyecto y revisión. Permitir agrupar por versión, resultado y entrega, distinguiendo simulaciones. Una persona revisora puede abrir una propuesta y vincular evidencias, hipótesis, comparación, cambio y decisión. Solicitar evidencia comparativa aportada por el consumidor antes de promover una optimización. No inferir causalidad de un PASS o FAIL aislado. Retener eventos operativos 30 días inicialmente, con plazo configurable y auditoría editorial separada.

## 5. Aceptación independiente

Usar PostgreSQL local real, un cliente HTTP de prueba y datos sintéticos. Sembrar la revisión 42 del ejemplo con el cuerpo y digest suministrados. El tokenizador fixture-v1 asigna 20 tokens a ese cuerpo por convenio de prueba. Los siguientes umbrales son propuestas para el piloto.

| ID | Prueba | Resultado exigido |
|---|---|---|
| REG-A0 | Conectar con el entorno de pruebas y repetir tras rotación en un entorno de ensayo | Destino e identidad correctos sin modificar código. Las credenciales ausentes generan un error sin revelar valores |
| REG-A1 | Instalar en limpio, importar dos veces, exportar, editar y publicar | Una sola versión inicial, conservación del original, nueva versión inmutable y diferencias visibles |
| REG-A2 | Consultar Power BI, PowerBI y DAX desde implement y después desde testing | Misma guía de ejecución para los alias. Ningún cuerpo en búsquedas y ninguna guía de ejecución en testing sin alcance explícito |
| REG-A3 | Combinar nodos y dominios de filas diferentes, probar proyecto ajeno y consulta sin coincidencias | Cero filtraciones o combinaciones indebidas. La consulta válida vacía responde 200 |
| REG-A4 | Probar ciclo, dependencia ausente, conflicto y revocación entre búsqueda y lectura | Rechazo de publicación inválida o lote completo rechazado según corresponda |
| REG-A5 | Publicar durante lectura, restaurar revisión previa y recuperar copia en otra instancia | Igualdad de versiones, digests y orden al repetir la misma búsqueda fijada |
| REG-A6 | Repetir resultado, alterar evento con misma clave y abrir propuesta | Un recibo, conflicto 409 para contenido distinto y catálogo intacto hasta aprobación |
| REG-A7 | Banco reservado de consultas con necesidades anotadas y alternativas válidas | Al menos 95 % de casos positivos incluyen entre las candidatas una solución completa. Informar por fase y dominio |
| REG-A8 | 1.000 versiones activas, cinco clientes y 1.000 ciclos de descubrimiento y lectura tras calentamiento | Propuesta de p95 ≤ 150 ms para ambas llamadas locales juntas. Publicar hardware, arranque en frío y errores |

Para REG-A7 construir al menos 160 consultas equilibradas por fase y dominio, con negativos cercanos, dependencias, alias y distractores. El cliente de prueba suministra las capacidades esperadas. Se mide disponibilidad de candidatas antes de cualquier decisión del consumidor.

## 6. Secuencia y definición de terminado

1. Entregar migraciones, roles, taxonomía inicial y comandos reproducibles de instalación, copia y restauración.
2. Entregar CLI de autoría y revisión, publicación transaccional y pruebas de aislamiento.
3. Entregar operaciones v1, cliente de prueba, catálogo semilla y medición de búsqueda.
4. Entregar recepción de resultados, consulta de evidencias, procedimiento de reversión e informe REG-A0 a REG-A8.

El equipo puede cerrar su entrega cuando otra persona instale el servicio desde cero y repita estas pruebas sin un agente real. La prueba conjunta posterior valida compatibilidad de despliegue.

## 7. Referencias de diseño

| Proyecto o publicación | Aplicación al requisito |
|---|---|
| [Agent Skills, especificación](https://agentskills.io/specification) y [guía de descripciones](https://agentskills.io/skill-creation/optimizing-descriptions) | Carga progresiva y descripciones que distinguen cuándo activar. Aquí incluso el catálogo de metadatos queda fuera del prompt del nodo |
| [SkillRet](https://arxiv.org/abs/2605.05726) | Estudia recuperación sobre 17.810 skills y consultas ruidosas. Motiva taxonomía, evaluación de candidatas y aislamiento de pruebas. Un buen ranking no determina cuántas inyectar |
| [PostgreSQL, índices de texto](https://www.postgresql.org/docs/current/textsearch-indexes.html) y [pgvector](https://github.com/pgvector/pgvector) | Empezar con búsqueda textual indexada. Si se ensaya búsqueda vectorial, comparar primero búsqueda exacta con la base léxica bajo los mismos filtros y coste |
