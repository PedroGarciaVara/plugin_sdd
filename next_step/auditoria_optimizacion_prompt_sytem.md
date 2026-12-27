Resumen de Auditoría: Uso de GitHub Copilot y Arquitectura LangGraph

Período analizado: Últimos 30 días (hasta el 23 de diciembre de 2026)

Alcance: Telemetría de GitHub Copilot (VS Code y CLI), catálogo de skills, trazabilidad en GitLab y diseño de sesiones en LangGraph con el SDK de Copilot.

1. Estado actual y métricas clave
Dimensión	Métrica observada	Valoración
Gasto mensual	$144.88 (MAI Code 2 $36.98 / 26%, GPT-6.2 Sol $33.78 / 23%, GPT-6 Luna $32.81 / 23%, GPT-5.3-Codex $30.79 / 21%, otros $10.53 / 7%)	Distribución muy plana; sin especialización clara de modelos por coste/complejidad.
Tamaño de contexto	Media de 123k tokens en chats; pico de 234k tokens el 16 de dic (umbral alto ≥200k)	Riesgo de inflación de contexto y degradación de atención en sesiones largas.
Eficiencia de caché	96% cache hit rate (1,886.6M cached input / 95.3%, 79.8M fresh input / 4.0%, 13.7M output / 0.7%)	Muy buen aprovechamiento de prefijos repetidos, pero oculta el volumen bruto de fresh input.
Ecosistema de skills	Top: context-memory-policy (94), domain-logic (61), credential-capabilities (39), plan-task-agent (38), más +137 skills adicionales	Alta concentración en gestión de memoria/contexto y excesiva dispersión en el catálogo.
Trazabilidad y telemetría	0 repositorios de GitLab emparejados en rama por defecto en 30 días; error al cargar tool calls	Brecha de observabilidad en el impacto real sobre entregas (PRs/commits).
2. Hallazgos principales
Inflación estructural de contexto: aunque el cache hit rate del 96% reduce el coste unitario, arrastrar ventanas medias de 123k tokens (con picos de 234k) y acumular historial dentro de una misma sesión abierta del SDK multiplica el peso del 4.0% de fresh input (79.8M tokens).
Sobrecarga de skills: el uso intensivo de context-memory-policy (94 usos) y domain-logic (61 usos) junto con un catálogo de más de 160 skills sugiere ruido en el prompt y riesgo de solapamientos entre dominios (Dataiku, Dash, Power BI, Databricks).
Falta de gobernanza de modelos: el reparto casi idéntico entre los cuatro modelos principales (~21%–26% cada uno) indica ausencia de un enrutado estricto por tipo de tarea.
Observabilidad incompleta: no se están midiendo tool calls y los commits en ramas de feature no aparecen en el panel de GitLab hasta ser mergeados.
3. Plan de acción y arquitectura recomendada (LangGraph + SDK de Copilot)
Ordenamiento estricto por capas (blindar el prefix caching):
Estructurar la inicialización de cada sesión del SDK de lo más estático a lo más dinámico, sin alterar el orden ni inyectar metadatos volátiles arriba:
System Prompt Base (inmutable)
Capa A — Contexto Global del Proyecto (repo_map determinista, stack, convenciones, comandos de test)
Capa B — Contexto de Dominio/Flujo + 1–3 skills (ordenadas alfabéticamente con sorted())
Capa C — Contexto de Tarea (spec, decisiones compactas y entry points)
Turno actual (deltas, diffs, errores filtrados)
Gestión de sesiones del SDK:
Abrir una sesión nueva por sub-tarea o dominio de skills para no arrastrar contexto obsoleto ni mutar el prefijo a mitad del hilo.
Guardar únicamente el resumen estructurado (spec, diff, decisiones) en el State de LangGraph al cerrar cada sesión.
Enfoque híbrido de contexto del proyecto:
Inyectar al inicio: el mapa (arquitectura, carpetas clave, contratos).
Descubrir bajo demanda: el territorio (código real, rangos de líneas concretos, logs truncados).
Poda y enrutado de skills:
Agrupar las +137 skills adicionales por dominio y usar un nodo selector ligero (lazy loading) que inyecte solo de 1 a 3 skill_ids por sesión.
Auditar prioritariamente el contenido que inyectan context-memory-policy y domain-logic.
Enrutado de modelos y cierre de trazabilidad:
Asignar modelos más económicos a tareas acotadas y reservar los más pesados para arquitectura o cambios complejos.
Resolver el fallo de carga de tool calls y definir métricas en LangGraph de tokens fresh por tarea completada y coste por PR/commit.
4. Objetivos de control sugeridos
Reducir el tamaño medio de contexto de 123k a 40k–60k tokens y eliminar picos ≥200k fuera de refactors mayores.
Mantener el cache hit rate en torno al ≥90% reduciendo el volumen absoluto de fresh input (79.8M).
Consolidar el catálogo activo de skills eliminando duplicados e inactivas