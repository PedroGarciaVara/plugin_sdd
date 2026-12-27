# skill_registry dentro de SDD_v4

El dominio forma parte de la misma aplicación, repositorio, compilación y ciclo de pruebas. Esta decisión sustituye la división por equipos y servicios de [REG-001](../next_step/skill_registry/registro/README.md) y [SDD-SK-001](../next_step/skill_registry/SDD_v4/README.md). El [contrato v1](../next_step/skill_registry/SDD_v4/contrato-v1.md) y sus ejemplos guían la semántica de las operaciones internas. No se despliega otro servidor HTTP ni se introduce un segundo proyecto. El seguimiento está en [TODO_next_stpes.csv](TODO_next_stpes.csv).

## Orden de entrega

1. **Fundamentos y observación.** En paralelo, preparar el esquema PostgreSQL, las reglas de intención y la selección pura. Integrarlos en el runtime TypeScript mediante un puerto interno. Probar contra un clúster vacío desechable y los 14 escenarios. La observación registra una simulación de selección por sesión, sin enviar guías al proveedor.
2. **Catálogo administrable.** Incorporar roles separados, importación de SKILL.md, revisión, publicación transaccional, retirada, revocación y restauración. Completar descubrimiento, permisos y lectura atómica. Un administrador configura el catálogo desde SDD_v4. Los agentes carecen de permisos editoriales.
3. **Requisitos.** Ejecutar NS-03 a NS-13 en paralelo al catálogo una vez estabilizados los puntos de llamada. El revisor trabaja con un borrador y solicita decisiones humanas antes de avanzar. Revisar la creación actual de SPEC en parse_spec antes de intercalar el nuevo flujo. Mantener el comportamiento de requisitos ya aprobados.
4. **Contexto y entrega.** Unificar NS-14 a NS-18 con el selector. Confirmar canal de sistema, aislamiento y contador del bloque completo antes de habilitar el modo activo por proyecto y fase. Probar recuperación por intento y refinamiento. Mantener desactivado cualquier ámbito sin verificar.
5. **Resultados y mejora.** Incorporar recibos, cola de reintentos, trazas y propuestas revisables. Vincular skill.optimizacion a versiones fijas tras la aprobación de su requisito. Mantener el correo sujeto a la política aprobada. El registro no aprueba cambios en MCP-SDD.

NS-01 y NS-20 quedan omitidas por decisión del usuario. La medición previa se conserva como histórico. Ninguna tarea depende de una ejecución de Copilot para medir consumo. El límite local de tamaño de las instrucciones sigue siendo una restricción de composición. Se excluye AC-07 y la parte de consumo de AC-08. Se mantienen las pruebas de calidad, aislamiento y rendimiento local.

## Fronteras y datos

- El dominio compartido interpreta el objetivo de la invocación, resta capacidades del perfil y ordena soluciones completas por cantidad de guías, tamaño, relevancia y orden estable. Un conjunto vacío es válido. No se consulta el registro desde gates, verificaciones deterministas o commits.
- El backend controla el ámbito del proyecto. Solo el adaptador de catálogo consulta PostgreSQL. SQLite conserva sesiones, checkpoints y decisiones. El grafo usa enrichDraft, parse_spec, create_task_plan, implement y testing como operaciones distintas. La rama Python de refinamiento queda fuera de esta primera entrega.
- La búsqueda recibe capacidades y dominios, fase, nodo, proyecto y tokenizador. No recibe el prompt, el historial ni el worktree. El modo de observación usa metadatos exactos y el tamaño declarado del cuerpo. La lectura, la verificación final de integridad, el cómputo de separadores y la entrega pertenecen a la fase activa.
- PostgreSQL es autoridad para versiones y revisiones. Una retirada cambia la revisión vigente. Una revocación prevalece incluso al recuperar una anterior. La entrega exige el lote exacto, sin duplicados, con digest SHA-256 de los bytes UTF-8. Un fallo de integridad bloquea la entrega activa. La observación nunca bloquea el trabajo.
- La promoción requiere evidencia de permisos, alcance, no contaminación y calidad. Un resultado positivo del agente no confirma el uso de una guía. Las propuestas de mejora requieren revisión humana.

## Administración en desarrollo

Aplicar 002-roles.sql tras 001-registry.sql en la base del catálogo. Asignar sdd_registry_reader al usuario de observación y sdd_registry_editor al de revisión. El rol sdd_registry_evidence queda preparado para la migración de resultados. La prueba `npm run test:registry` instala ambos esquemas en un clúster aislado, comprueba privilegios y compara digests después de una restauración.

El comando `npm run registry:review -- publish ID REVISOR MOTIVO` crea una revisión con una versión ya registrada. También acepta withdraw con ID de skill, revoke con ID de versión y restore con número de revisión. Usar SDD_SKILL_EDITOR_DATABASE_URL en el proceso de administración. La importación guarda un borrador versionado y conserva el Markdown original. Repetirla con los mismos datos devuelve el mismo identificador. Cambiar los datos exige una nueva versión.

```bash
npm run --silent registry:author -- import SKILL.md metadatos.json
npm run --silent registry:author -- export ID > SKILL.exportado.md
```

El JSON requiere version, author, origin, license, whenToUse, whenToAvoid, scope con objetos phase, node y domain, capabilities y cost con tokenizer y tokens. projectId es opcional para skills globales.

La comparación devuelve los valores anteriores y posteriores de Markdown, alcance, capacidades y recuentos declarados cuando cambian.

```bash
npm run --silent registry:author -- compare ID_ANTERIOR ID_NUEVO
```

El JSON de importación admite relations con targetId y kind. Los tipos disponibles son requires, conflicts y equivalent. La publicación comprueba que las dependencias transitivas sean compatibles con el ámbito del proyecto y las combinaciones de fase, nodo y dominio. Las dependencias deben existir en la revisión y su conjunto debe estar libre de ciclos y conflictos.

La prueba aislada también verifica que la credencial anterior falla tras la rotación y que la nueva permite consultar el catálogo.

La migración 003-document-role.sql incorpora el rol sdd_registry_delivery para el puerto de lectura de un lote fijado en una revisión. El rol de observación conserva acceso solo a metadatos. Las pruebas ejercitan el puerto interno con el digest de q2, incluidos un lote incompleto, otro proyecto y una revocación posterior al descubrimiento. El runtime sigue en observación.

La migración 004-search-metadata.sql permite al lector consultar título y descripción para sugerencias. El puerto interno admite una revisión explícita, normaliza Power BI, PowerBI y DAX, y devuelve hasta diez sugerencias textuales por necesidad. El selector exige coincidencia por capacidad y puede incluir dependencias autorizadas. El runtime piloto sigue consultando capacidades inferidas sin enviar texto libre al catálogo.

## Configuración de la entrega y los resultados

Nota de implementación vigente: `context-builder-agent` y `skill-registry-agent` son sesiones Copilot SDK separadas. El primero recibe `codebase-memory-mcp` con herramientas de consulta permitidas y prepara el resumen; el segundo no recibe herramientas y selecciona skills desde el objetivo, el resumen y los metadatos del catálogo. El modo `observe` no entrega sus resultados al agente de fase; `active` entrega únicamente el resumen y las skills seleccionadas dentro de un contexto acotado. La revisión histórica SR-10 sobre CLI y `SDD_SKILL_MODE=active` queda superada por los adaptadores SDK.

La migración 005-outcomes.sql incorpora los eventos de resultado y el rol de evidencias. La cola SQLite se habilita con SDD_SKILL_EVIDENCE_DATABASE_URL, una conexión local con esa cuenta. SDD_SKILL_EVIDENCE_RETENTION_DAYS controla la retención de eventos enviados. Los resultados de sesión simulados dejan la verificación de la tarea en NOT_RUN.

El contexto por capas se construye en todas las sesiones SDK. El ejecutor recibe hasta tres skills y un máximo conjunto de 9.000 tokens estimados. SDD_MODEL_COMPLEX y SDD_MODEL_BOUNDED permiten asignar modelos por complejidad. SDD_MODEL_EXECUTION y las variables equivalentes para cada fase tienen prioridad. El perfil vigente se utiliza cuando no hay una selección válida.

El disparador de reanudación requiere SDD_RESUME_EVENT_TOKEN y `POST /api/workflow-events/resume` con evento, proyecto e hilo. Solo reanuda una ejecución previamente autorizada y pausada por recuperación. Las decisiones humanas se toman en el flujo habitual.
