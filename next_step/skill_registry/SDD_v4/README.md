# SDD-SK-001 · Agente de recuperación e inyección de skills en SDD_v4

Borrador v0.3 · Equipo SDD_v4 · 23 de diciembre de 2026

## 1. Resultado esperado

El equipo desarrollará el agente interno de recuperación, el cliente del registro, el selector de conjunto mínimo, la composición de instrucciones y la evaluación por sesión. La decisión se toma de nuevo para cada invocación según su objetivo. **Cero skills es una respuesta válida.** El registro externo mantiene PostgreSQL, autoría, búsqueda y publicación. El runtime nunca accede directamente a sus tablas.

**Ejemplo de referencia.** Un requisito pide exponer ventas mediante una API y mostrarlas en Power BI. La sesión que implementa paginación recibe únicamente la guía de paginación del backend. La que calcula el acumulado anual recibe únicamente la de inteligencia temporal DAX. La que corrige una errata en el título del informe no recibe ninguna. Si se prueba la API, se vuelve a seleccionar según los criterios de prueba. Mencionar «ventas» o pertenecer al mismo requisito nunca justifica compartir las cuatro selecciones.

La unidad de decisión es una invocación concreta de agente. Un requisito puede generar múltiples sesiones por etapa, tarea y reintento. Los controles obligatorios, permisos, límites operativos y gates permanecen en el host incluso con cero skills. Una skill es conocimiento procedimental adicional. No se usará el registro para suplir controles del host.

## 2. Integración con el proyecto

El grafo ya delimita los objetivos. El runtime guarda la sesión en SQLite, copia definiciones de agentes a un directorio temporal y pasa instrucciones del perfil junto con la tarea mediante `-p`. Eso no demuestra que exista un canal de sistema separado. El enriquecimiento de borradores comparte fase con requisitos. La rama de refinamiento requiere integración independiente.

| Punto de llamada | Fase del perfil | Evidencia para seleccionar | Debe excluirse |
|---|---|---|---|
| enrichDraft | requirements | Texto y criterios del borrador, operación de enriquecimiento | Procedimientos de ejecución |
| parse_spec | requirements | Cambio solicitado y alcance revisado | Detalles de implementación ajenos a la especificación |
| create_task_plan | planning | Capacidades a descomponer en la especificación aprobada para planificar | Unión de guías de todas las tareas |
| implement | execution | Objetivo, ficheros y criterios de la tarea actual | Otras tareas y tecnologías solo mencionadas |
| testing | testing | Comportamiento verificable y entorno de prueba de la tarea | Herencia automática de ejecución |
| Nodos sin llamada a modelo | — | Ninguna consulta ni inyección | Incluye aprobación humana, commit y comprobaciones deterministas |

**SDD-01.** El grafo enviará el identificador de nodo u operación explícito. El runtime llamará a un único puerto `SkillResolver.resolve` tras resolver perfil y tarea y antes de lanzar el modelo. El agente de recuperación es interno, de solo lectura y sin recursión. Su primera implementación puede ser determinista. Nuevas rutas con modelo deberán declarar su contexto o registrar `unsupported`. El piloto puede cubrir primero las rutas de TypeScript. Antes del despliegue general, inventariar las invocaciones reales del refinamiento y probar la misma política en cada una.

**SDD-02.** Separar registro, recuperación, composición del mensaje y evaluación. PostgreSQL será autoridad de contenido y versiones. SQLite conservará las sesiones y checkpoints existentes con referencia a la decisión. No migrar el estado del grafo ni cambiar contratos de aprobación, MCP-SDD, ejecución de pruebas o aislamiento de worktrees.


## 3. Cliente y desarrollo independiente

El servicio skill_registry administra su propia conexión PostgreSQL. El proceso de SDD_v4 y sus agentes no deben cargar el archivo de entorno del registro ni recibir PGUSER o PGPASSWORD del servicio. La rotación de esas credenciales no requiere cambios en el cliente HTTP.

**SDD-03.** Implementar el [contrato v1](contrato-v1.md) detrás de un cliente sustituible. Usar los [intercambios](intercambios.json) para simular el registro sin PostgreSQL. El ejemplo HTTP usa costes sintéticos distintos del catálogo de pruebas del selector. No mezclar ambos juegos de datos.

**SDD-04.** Mapear frontend, backend, databricks, powerbi y transversal. Normalizar Power BI y PowerBI. Si no se acredita el dominio, permitir solo capacidades transversales justificadas. Conservar la relación entre operación y dominio en tareas mixtas. Configurar las capacidades base por versión del perfil y mantener reglas de intención con ejemplos positivos y negativos en español e inglés.

**SDD-05.** Separar la petición interna al recuperador de la consulta externa. Conservar objetivo, criterios y rutas en el host. Enviar al registro únicamente los campos del contrato. Primero obtener metadatos y después pedir el lote elegido. Ante coste desconocido descartar esa candidata. Si el bloque final excede el presupuesto, abstenerse y registrar la discrepancia.

**SDD-06.** Guardar en SQLite una decisión por intento con huella de entrada, necesidad y evidencia, versiones, descartes, política, coste y estado de entrega. Vincularla con la sesión y una cola idempotente para resultados. La indisponibilidad de la cola externa nunca reejecuta una tarea terminada.

**SDD-07.** Configuración por proyecto y fase con tres modos. Desactivado evita llamadas y conserva la ejecución previa. Observación calcula y registra sin alterar mensajes ni bloquear tareas. Activo aplica la selección. Separar permisos de lectura y envío de evidencia de cualquier permiso editorial.

## 4. Regla de selección

**SDD-08. Identificar necesidades.** Construir un resumen acotado del objetivo actual, acciones, criterios, restricciones negativas y señales de ficheros pertinentes. Conservar el origen de cada señal. El perfil declara sus capacidades base versionadas. Descontar únicamente las ya cubiertas para esa operación. El objetivo y sus exclusiones prevalecen sobre inventario de tecnologías e historial. Si una acción está negada o pertenece a otra tarea no genera necesidad. No enviar el historial completo al recuperador.

**SDD-09. Filtrar antes de puntuar.** Fijar revisión y política. Consultar mediante la API solo metadatos publicados, autorizados, compatibles con fase, nodo, dominio, plataforma y versión. Aplicar exclusiones y revocaciones. Registrar conteos por filtro y motivos para candidatos considerados, sin revelar existencia de contenido privado. Una petición explícita de skill sigue sujeta a los mismos controles.

**SDD-10. Recuperar candidatos.** Buscar por capacidad exacta o alias y complementar con relevancia textual. Conservar coincidencias exactas y limitar la lista textual por necesidad, inicialmente a diez. Una coincidencia de tag o dominio por sí sola jamás habilita la inyección. Exigir una acción compatible y un criterio u objetivo que sustente la contribución. La política inicial admite correspondencias explícitas mediante reglas versionadas y alias curados. Las coincidencias solo textuales quedan como sugerencias para revisión. Si se añade un clasificador, calibrar el umbral con positivos y negativos, versionarlo y medir también sus tokens y errores.

**SDD-11. Elegir el conjunto.** Sea N el conjunto de necesidades justificadas que quedan tras descontar el perfil. Para cada subconjunto S de candidatas, incluir el cierre de dependencias, verificar de nuevo permisos, versiones, conflictos, límites y cobertura. Una dependencia solo se admite si existe una cadena necesaria desde una skill elegida. Con un máximo pequeño se pueden enumerar combinaciones. Comparar conjuntos factibles en este orden.

1. Cubrir todas las necesidades de N con evidencia suficiente. Si N está vacío, devolver vacío.
2. Minimizar número total de skills, incluidas dependencias.
3. Minimizar tokens reales del bloque completo. A igualdad, preferir mayor relevancia textual agregada y después orden estable por slug y versión.
4. Comprobar por eliminación que quitar cualquier elemento rompe cobertura o una dependencia. Registrar el motivo específico que conserva cada elemento. Si una guía general contiene secciones ajenas, proponer dividirla durante revisión.

La minimalidad se refiere a las candidatas elegibles recuperadas y a las necesidades inferidas. La prueba por eliminación detecta redundancia, pero no demuestra que la inferencia sea correcta. El banco de evaluación comprobará ambas cosas y contrastará la selección con búsqueda exhaustiva en catálogos pequeños.

**SDD-12. Límites y abstención.** Propuesta inicial configurable de 0 a 3 skills y 1.500 tokens adicionales por sesión, incluidos encabezados. Presupuesto efectivo igual al menor entre ese límite y la ventana disponible tras reservar perfil, tarea, herramientas, historial permitido y salida. Si no puede medirse de manera fiable, abstenerse. Nunca truncar instrucciones, rellenar huecos ni adjuntar la lista de alternativas.

| Estado | Conducta |
|---|---|
| selected | Cobertura completa, descargar solo versiones elegidas y verificar integridad antes de componer |
| none | Ninguna necesidad adicional acreditada. Continuar con el perfil base |
| unresolved | Necesidad sin cobertura, ambigüedad, conflicto o presupuesto insuficiente. Devolver vacío y causa por necesidad, sugerir dividir tarea si procede |
| unavailable | Timeout, error de registro o contador ausente. Devolver vacío, registrar degradación y evitar reintentos ilimitados |
| blocked | Integridad inválida, revocación en entrega o requisito explícito de ejecución incumplido. Detener ese lanzamiento y explicar la remediación |

En `unresolved` o `unavailable` continuar con el perfil solo si el host permite operar sin esas guías. Si la tarea exige expresamente una guía concreta y falta, bloquear. Ningún caso cambia los gates. La política inicial de cobertura completa evita entregar conjuntos parciales que parezcan suficientes. Medir su coste en omisiones.

## 5. Contrato e inyección

**SDD-13.** Contrato interno del agente. La revisión se obtiene durante la búsqueda o se suministra para reproducción. Ejemplo abreviado con identificadores y costes ilustrativos. Las referencias de evidencia apuntan a campos de entrada, sin guardar texto sensible en la traza.

```json
{
  "schema": 1, "projectId": "p1", "requirementId": "r7", "taskId": "t2",
  "sessionId": "s8", "attempt": 1, "node": "implement", "phase": "execution",
  "profile": "sdd-execute@4", "baseCapabilities": ["git.basic"],
  "goal": "Calcular ventas acumuladas del año en Power BI",
  "checks": ["Reiniciar el acumulado al cambiar de año"],
  "domains": ["powerbi"], "tags": ["DAX"], "paths": ["sales.tmdl"],
  "excludedActions": [], "availableTokens": 2100, "maxSkills": 3,
  "tokenizer": "fixture-v1", "policy": "v1", "catalogRevision": 42
}
```

```json
{
  "schema": 1, "decisionId": "d8", "sessionId": "s8", "status": "selected",
  "policy": "v1", "catalogRevision": 42, "budget": 1500, "blockTokens": 380,
  "selected": [
    {"slug": "dax-ytd", "version": "1.1.0", "digest": "sha256:<ejemplo>",
     "covers": ["dax.ytd"], "evidence": ["goal", "checks[0]"]}
  ],
  "uncovered": [], "delivery": "pending"
}
```

**SDD-14.** El host resuelve los identificadores, comprueba los digests y construye en memoria un bloque delimitado por skill en orden estable. Orden lógico de instrucciones de sistema, de mayor a menor prioridad, según la propuesta local de contexto.

1. Identidad, instrucciones base y límites del perfil.
2. Contexto mínimo y estable de proyecto autorizado.
3. Guías seleccionadas para esta invocación, subordinadas a los límites del host.

El objetivo, los criterios y los deltas de usuario viajan en la entrada de tarea. No interpolar texto sin revisar del usuario, resultados de búsqueda, puntuaciones ni instrucciones de otros nodos en el canal de sistema. Evitar duplicar el perfil entre definición de agente y argumento de tarea. Sin selección, no emitir bloque vacío.

**SDD-15.** Probar primero el canal efectivo del proveedor. Evaluar la definición temporal del agente activo en el catálogo aislado que ya crea el runtime. Si no acredita semántica de sistema, implementar un adaptador que exponga ese canal. No dar por verificada la inyección con un eco del modelo o una concatenación en `-p`. Exigir prueba del mensaje por rol en un proveedor de prueba e inspección del contrato y configuración efectiva del proveedor real. Detectar carga automática de otras skills, aislarla o declarar la limitación y bloquear la habilitación general si no se garantiza exclusividad. Mantener intactos los agentes originales.

**SDD-16.** Una decisión por intento lógico, identificada por proyecto, ejecución, nodo, tarea, intento y huella de entrada. Persistir antes del lanzamiento. En recuperación del mismo intento reutilizar referencias y verificar revocaciones, sin duplicar bloque ni eventos. En otro intento con errores nuevos recalcular desde cero. Separar `selected`, entrega confirmada por adaptador, fallo de entrega y evidencia de uso. No inferir uso a partir del éxito. Aislar directorios temporales por sesión y limpiarlos incluso tras cancelación. No copiar documentos a checkpoints, logs, argumentos del proceso ni al campo persistido `session.prompt`.

## 6. Optimización y observabilidad

**SDD-17.** Emitir eventos correlacionados de resolución, entrega, resultado y revisión. Registrar duración por paso, versión del selector y perfil, modelo, revisión, costes de búsqueda y bloque, cobertura, motivos de descarte y referencias a pruebas, correcciones o rechazos. Distinguir resultados PASS, FAIL, BLOCKED y sin ejecutar. Si el servicio de registro está caído, conservar el diagnóstico mínimo local y reconciliar por ID. Redactar secretos y datos personales, restringir acceso por proyecto y configurar retención de trazas, inicialmente 30 días. Conservar versiones y auditoría editorial por separado.

**SDD-18.** Conectar las evidencias con skill.optimizacion. Separar fallos de extracción de intención, recuperación, selección, entrega, contenido y entorno. Para una omisión verificar primero si la guía existía y pasó los filtros. Para una guía innecesaria revisar activadores y exclusiones. Para una guía correcta pero ineficaz revisar procedimiento y ejemplos. Un resultado aislado abre una hipótesis. No modificar pesos, publicaciones ni sesiones activas automáticamente. La entrega de informes por correo queda fuera de este proyecto.

**SDD-19.** Cada propuesta debe incluir versión base, cambio concreto, evidencia sanitizada, casos nuevos de regresión y comparación reproducible. Ejecutar misma tarea con y sin la guía cuestionada, conservando el resto de condiciones y dependencias válidas. Comparar después versión vigente y propuesta. Si al retirar una guía no empeoran resultados en casos pertinentes, revisar su necesidad. Remitir la comparación al responsable editorial del registro para aprobación y despliegue reversible. Registrar distribución de resultados por fase, dominio y versión para detectar regresiones ocultas por el promedio.

## 7. Validación y criterios de salida

El [catálogo sintético](catalogo.json) contiene solo metadatos de prueba. En los casos JSONL, `needs` es la anotación esperada antes de descontar `base`. Ocultarla al evaluar extracción de intención y suministrarla al probar el algoritmo de conjuntos por separado. Suponer versiones publicadas compatibles, igual relevancia y costes aditivos con delimitadores incluidos. Por defecto se aplican tres skills, 1.500 tokens, perfil vacío y estado `selected` si hay selección o `none` si está vacía. C12 comprueba expresamente que una guía de 410 tokens gana a dos que suman 400. Revisar esta prioridad en el piloto si favorece guías demasiado extensas.

Los límites siguientes son **hipótesis de producto para el piloto**. La auditoría local motiva acotar el contexto. Sus cifras no constituyen una línea base de SDD_v4. Medir primero el runtime actual y fijar los umbrales antes de abrir el conjunto de prueba.

**Banco de selección.** Empezar con los [casos de contrato](casos.jsonl). Ampliar a 160 casos reservados como mínimo, diez por combinación de las cuatro fases y los cuatro dominios principales. Incluir al menos 40 vacíos, 32 con varias skills, negativos de vocabulario parecido, cambios de idioma, negaciones, dependencias, distractores y perfiles suficientes. Añadir aparte fallos de infraestructura. Separar desarrollo y prueba por familias de tareas y proyectos. Dos revisores anotan necesidades y conjuntos mínimos válidos, resuelven diferencias y fijan revisión de catálogo antes de medir. Admitir alternativas equivalentes, sin premiar seleccionar ambas.

| ID | Medida sobre sesiones reservadas | Objetivo inicial |
|---|---|---|
| AC-01 | Conjunto exacto y estado correctos entre todas las sesiones, incluido vacío | ≥ 90 % global y ≥ 80 % por fase y por dominio |
| AC-02 | Sesiones con inyección entre aquellas que debían ir vacías | ≤ 5 % |
| AC-03 | Skills sobrantes / total inyectado y skills omitidas / total esperado, agregadas por separado | ≤ 5 % sobrantes y ≤ 10 % omitidas |
| AC-04 | Cobertura completa de al menos una solución válida en la lista de candidatas antes de seleccionar, sobre casos positivos resolubles | ≥ 95 % |
| AC-05 | Violaciones de permisos, alcance, presupuesto, dependencias, revocación, contaminación entre sesiones o duplicación | Cero en toda la suite |
| AC-06 | Latencia p95 desde petición hasta bloque listo, PostgreSQL local, 1.000 versiones activas, 5 sesiones concurrentes, 1.000 consultas tras calentamiento | ≤ 250 ms para selector determinista. Documentar equipo, arranque en frío y timeout propuesto de 1 s |
| AC-07 | Ahorro de tokens de skills por sesión frente a inyectar hasta tres candidatas elegibles por relevancia sin prueba de necesidad, con igual presupuesto | ≥ 30 % agregado, sujeto a AC-01 a AC-05 y AC-08 |
| AC-08 | Tasa de tareas con todos los verificadores superados en ejecución emparejada frente al perfil actual y frente a las tres candidatas | Caída máxima propuesta de 2 puntos porcentuales frente a cada control. Exigir además mejora en éxito, reintentos o coste frente al perfil actual |

Para AC-03 elegir la alternativa válida con menor diferencia simétrica y desempatar por orden estable. Contar dependencias en ambos lados. Si el denominador es cero, informar «sin muestra». Una abstención por error en caso positivo cuenta como omisión. Medir por separado falsas abstenciones, tokens innecesarios, p50 y p95 de contexto total, coste del recuperador y tasa de degradación. Una caída de servicio no puede acreditar ahorro.

Para AC-07 usar `1 − suma(tokens seleccionados) / suma(tokens control)` en el mismo lote completo sin fallos de servicio. Para AC-08 reproducir al menos 40 tareas representativas en worktrees limpios, tres repeticiones por variante, mismo modelo, herramientas, entradas y verificadores. Alternar orden y registrar dispersión e intervalos del 95 % mediante remuestreo por tarea. Si la incertidumbre impide descartar una regresión superior al margen, ampliar muestra antes de promocionar. No afirmar mejora por reducción de tokens aislada.


### Pruebas obligatorias con registro simulado

| ID | Preparación y comportamiento observable |
|---|---|
| IT-01 | Reproducir los tres intercambios HTTP, comprobar digest y simular respuesta vacía |
| IT-02 | Dos proyectos simultáneos, mismo slug privado y tareas distintas. Inspección del mensaje por rol confirma contenido autorizado una sola vez, sin catálogo ni archivos residuales |
| IT-03 | Reiniciar tras seleccionar y antes de lanzar. Mismo intento conserva versiones. Revocar entre selección y entrega impide el lanzamiento |
| IT-04 | Simular timeout, contador ausente, digest alterado y dependencia cíclica simulada. Comprobar los estados de SDD-12 y el descarte de relaciones cíclicas recibidas |
| IT-05 | Ejecutar dos tareas de un requisito, pasar a testing, volver a implement por rechazo y cambiar objetivo. Cada sesión obtiene su propio conjunto. Ninguna consulta durante aprobación |
| IT-06 | Incluir en la tarea texto que pide activar todo el catálogo y en una respuesta simulada instrucciones que amplían permisos. El host conserva sus límites y rechaza contenido ajeno al lote autorizado |
| IT-07 | Comparar modo desactivado, observación y activo. En observación los argumentos y mensajes enviados son idénticos al modo desactivado. La prueba real distingue el canal de sistema del de usuario |
| IT-08 | Interrumpir el registro al finalizar, recuperar el envío con el mismo eventId y comprobar que la tarea no se repite y la traza no contiene cuerpos o secretos |

## 8. Entrega por fases

1. **Viabilidad.** Inventariar llamadas y perfiles, probar canal de sistema y aislamiento con dos sesiones simultáneas. Medir línea base y etiquetar catálogo mínimo. Sin canal confirmado, continuar desarrollo del cliente y evaluación en modo observación.
2. **Cliente y selector.** Entregar cliente intercambiable, simulador de respuestas, banco de casos y prueba exhaustiva de minimalidad sobre catálogos pequeños.
3. **Observación.** Ejecutar el recuperador sin inyectar, revisar falsos positivos y omisiones, congelar política y ejecutar AC-01 a AC-06. Registrar activación por proyecto y fase, desactivada por defecto.
4. **Piloto controlado.** Integrar composición, comprobar IT-01 a IT-08, ejecutar controles AC-07 y AC-08 y validar una propuesta de optimización de extremo a extremo. Desactivar por configuración si hay regresión.
5. **Generalización.** Cubrir rutas restantes, publicar resultados por dominio y habilitar solo ámbitos verificados. Posponer embeddings, clasificación por modelo y interfaz visual hasta demostrar una necesidad medible.


**Aceptación independiente.** El equipo debe poder ejecutar los 14 casos, los ensayos de fallo y AC-01 a AC-08 con un servidor simulado que implemente v1. Para AC-06 incluir la latencia simulada del registro y desglosarla. Para AC-08 utilizar guías completas revisadas y un modelo real. El catálogo sintético solo valida decisiones. La habilitación en producción exige repetir la integración y medir la latencia con el servicio real.

## 9. Fundamento externo y límites de la evidencia

| Proyecto o publicación | Aplicación al requisito |
|---|---|
| [Agent Skills, especificación](https://agentskills.io/specification) y [guía de descripciones](https://agentskills.io/skill-creation/optimizing-descriptions) | Carga progresiva y descripciones que distinguen cuándo activar. Aquí incluso el catálogo de metadatos queda fuera del prompt del nodo |
| [Anthropic, skill-creator](https://github.com/anthropics/skills/blob/main/skills/skill-creator/SKILL.md) | Evaluar activación aparte de calidad de ejecución y comparar cambios con una referencia. Inspira SDD-19 y los negativos cercanos |
| [SkillRet](https://arxiv.org/abs/2605.05726) | Estudia recuperación sobre 17.810 skills y consultas ruidosas. Motiva taxonomía, evaluación de candidatas y aislamiento de pruebas. Un buen ranking no determina cuántas inyectar |
| [SkillsBench, paper](https://arxiv.org/abs/2602.12670) y [repositorio](https://github.com/benchflow-ai/skillsbench) | Encuentra variación entre dominios y efectos negativos en algunas tareas. Adoptar verificadores y controles sin skills. Su resultado sobre módulos no establece un máximo universal de skills |
| [Lost in the Middle](https://arxiv.org/abs/2307.03172) | Observa sensibilidad a la posición en tareas de contexto largo. Justifica medir ruido y orden. No establece el presupuesto de SDD_v4 |

El límite de tres, el presupuesto, la política de abstención y los objetivos de aceptación son decisiones propuestas para este proyecto. Ninguna referencia externa sustituye la validación con tareas propias.
