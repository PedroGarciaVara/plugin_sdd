Resumen estructurado: Mejora del ciclo de requerimientos en LangGraph (Proyecto Factory)
1. Objetivo de la mejora

Optimizar la fase de definición de requerimientos antes de generar la especificación técnica (spec), asegurando que:

El modelo pueda generar un listado completo de preguntas en una sola pasada de revisión.
La UI presente al usuario una sola pregunta a la vez (cola secuencial).
Ante cualquier duda sobre una pregunta, el usuario pueda devolverla al mismo agente revisor que analizó el requerimiento original, para obtener una aclaración o reformulación sin perder el contexto ni avanzar la cola.
2. Arquitectura del subgrafo

El flujo se apoya en un checkpointer de LangGraph (MemorySaver en desarrollo; PostgresSaver/SqliteSaver en producción) y el mecanismo nativo Human-in-the-Loop con interrupt() y Command(resume=...).

Componente	Rol en el ciclo	Comportamiento clave
reviewer_node	Agente revisor único	Opera en dos modos: review (evalúa el requerimiento/historial y genera lote de preguntas o aprueba la spec) y clarify (explica o reformula la pregunta actual ante una duda).
present_question_node	Pausa de interacción (UI)	Toma solo el primer elemento de pending_questions, ejecuta interrupt(payload) y espera la acción del usuario (answer o doubt).
spec_generator_node	Generación de spec	Solo se ejecuta cuando la cola está vacía y el revisor marca spec_ready = True (o se alcanza max_review_rounds).
3. Estado principal (RequirementState)
Contexto base: requirement_input, qa_history (acumulativo con operator.add) y coverage_notes.
Control de cola: pending_questions (lista FIFO de QuestionItem, cada uno con id, question, clarification y doubt_rounds).
Control de modo y dudas: mode ("review" | "clarify") y active_doubt (texto de la duda actual).
Control de ciclo y salida: review_round, max_review_rounds, spec_ready y spec_draft.
4. Lógica de enrutamiento
Desde START: entra a reviewer_node en modo review.
Después de reviewer_node:
Si spec_ready == True → pasa a spec_generator_node → END.
Si hay preguntas en pending_questions → pasa a present_question_node.
Después de present_question_node:
Si el usuario eligió doubt → vuelve a reviewer_node en modo clarify (mantiene la pregunta en cabeza de cola y le adjunta clarification / revised_question).
Si el usuario eligió answer y aún quedan preguntas → vuelve directamente a present_question_node (sin llamar al LLM).
Si el usuario eligió answer y la cola se vació → vuelve a reviewer_node en modo review para validar si la información ya es suficiente.
5. Contrato UI ↔ Backend
Payload de interrupt() hacia la UI: envía question_id, question, clarification (si hubo duda previa), doubt_rounds, progreso (remaining_in_batch, answered_count) y acciones permitidas (["answer", "doubt"]).
Reanudación por thread_id:
Responder: Command(resume={"action": "answer", "text": "..."})
Consultar duda: Command(resume={"action": "doubt", "text": "..."})
6. Ventajas y mecanismos de robustez
Coherencia de criterio: quien formula la pregunta, aclara dudas y aprueba la salida hacia la spec es siempre el mismo agente con todo el historial.
Eficiencia en costes y latencia: no se invoca al LLM entre preguntas del mismo lote; solo al inicio del lote, ante una duda o al cerrar el lote.
Trazabilidad: qa_history registra si una respuesta tuvo dudas previas (had_doubt), lo que da mejor contexto al generador de specs.
Prevención de bucles infinitos:
Límite de rondas globales (max_review_rounds) para forzar cierre controlado.
Límite de aclaraciones por pregunta (doubt_rounds, p. ej. 2–3) para ofrecer marcarla como "pendiente de validar / N/A".

lantearlo en dos bucles secuenciales (primero el Bucle Funcional/de Producto y luego el Bucle Técnico/de Preparación para SDD) es mucho más limpio y efectivo: evita que el equipo técnico empiece a pensar en base de datos, APIs o arquitectura antes de haber validado que todo el mundo entiende exactamente qué valor recibe el usuario y cómo interactúa con ello.

Así quedaría la estructura reorganizada en esos dos bucles, con un punto de corte (Gate) entre ambos:

Bucle 1: Enriquecimiento Funcional (Comprensión y Valor)

Objetivo: Alinear a negocio, producto y diseño. Cero decisiones técnicas. Todo se redacta desde la perspectiva de quien usa el sistema.

1. Contexto, Alcance y Glosario
Objetivo de negocio, qué entra (in-scope), qué queda fuera (out-of-scope).
Glosario de dominio (lenguaje ubicuo).
2. Actores, Roles y Mapa de Experiencias
Quiénes son los usuarios (personas/roles) y qué objetivos persiguen.
User Journey / Flujos de alto nivel: Cómo navega el usuario de principio a fin para completar una tarea (el "antes, durante y después").
3. Épicas e Historias de Usuario (El corazón de este bucle)

En lugar de listar requerimientos sueltos, se agrupan en Épicas (grandes capacidades) y se desglosan en Historias de Usuario (HU) con foco en cómo se expone la funcionalidad al cliente:

Narrativa: Como [rol], quiero [acción], para [beneficio/valor].
Exposición / Interfaz esperada (UX/UI conceptual): Cómo lo ve y consume el usuario (ej. un panel con filtros, una notificación por correo, un paso en el checkout, un informe descargable), incluso apoyado con wireframes o bocetos si aplica.
Criterios de aceptación (en lenguaje de negocio): Qué condiciones deben cumplirse para dar la historia por buena (formato Given-When-Then).
Casos borde visibles para el usuario: Qué mensaje o comportamiento espera ver si algo sale mal o no hay datos (empty states, errores funcionales).

Punto de Control (Gate Funcional): No se pasa al Bucle 2 hasta que las Historias de Usuario estén validadas, sin ambigüedades funcionales y con el acuerdo de que cubren el 100% de lo que el usuario verá y hará.

Bucle 2: Traducción y Enriquecimiento Técnico (Input directo para el SDD)

Objetivo: Tomar las Historias de Usuario ya cerradas y traducirlas a especificaciones rigurosas que permitan redactar el SDD sin suposiciones.

4. Desglose a Requerimientos Funcionales (RF-XXX)
Cada Historia de Usuario se mapea (1:N) a requerimientos técnicos/funcionales concretos y trazables (HU-001 → RF-001, RF-002).
Precondiciones, postcondiciones y validaciones exactas de sistema.
5. Requerimientos de Datos y Reglas de Negocio (RN-XXX)
Entidades, atributos obligatorios/opcionales y relaciones conceptuales.
Máquina de estados y transiciones permitidas.
Cálculos y restricciones exactas.
6. Requerimientos No Funcionales (RNF-XXX)
Métricas que condicionan la arquitectura del SDD: rendimiento (latencia, concurrencia), seguridad/permisos, disponibilidad, observabilidad y escalabilidad.
7. Integraciones, Dependencias y Restricciones
Sistemas externos, APIs de terceros, contratos esperados y comportamiento ante fallos externos.
Supuestos técnicos y dudas abiertas pendientes de cerrar antes de empezar el SDD.

Esta separación en dos bucles tiene una ventaja extra en el día a día: permite que el Bucle 1 sea iterable y rápido con stakeholders o cliente sin contaminarlos con jerga técnica, mientras que el Bucle 2 actúa como una lista de comprobación de ingeniería para que el SDD salga limpio a la primera.

Si quieres, podemos bajar esto a una plantilla Markdown lista para copiar y usar (con un ejemplo real de una HU pasando del Bucle 1 al Bucle 2).