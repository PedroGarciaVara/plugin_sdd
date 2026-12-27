# Análisis funcional: ampliación secuencial de requisitos

**Estado:** análisis funcional; no constituye una especificación aprobada ni autoriza implementación.  
**Ámbito:** SDD_v4, refinamiento del alcance de requisitos durante el uso iterativo del proyecto.

## 1. Contexto y problema

En la mayoría de los proyectos, el primer requerimiento no recoge todos los detalles que aparecen al usar la solución con el usuario o cliente. En iteraciones posteriores se descubren reglas, casos límite, ajustes y nuevas capacidades. SDD_v4 necesita incorporar ese aprendizaje como cambios gobernados del alcance, manteniendo la relación con lo ya aprobado y evitando que dos requisitos incompatibles lleguen juntos a planificación o ejecución.

SDD_v4 ya cuenta con redacción incremental, enriquecimiento asistido, historial y publicación de requisitos nuevos. También existen mecanismos de enmienda y gates de aprobación en el flujo experimental de refinamiento. El problema funcional pendiente es ofrecer un recorrido unificado desde la selección de un requisito o desde el chat: interpretar la aportación, decidir si amplía un requisito existente o forma uno nuevo, comprobar su compatibilidad con el alcance del proyecto y registrar una resolución explícita cuando exista conflicto.

## 2. Objetivo

Permitir que usuario y agente conviertan feedback de uso en cambios de requisitos progresivos y trazables. Cada aportación debe acabar en uno de estos resultados: ampliación propuesta de un requisito, requisito nuevo propuesto, aclaración solicitada, duplicado relacionado, o conflicto pendiente de decisión. Ninguna propuesta cambia el alcance vigente ni se entrega a ejecución hasta superar los gates de revisión y aprobación aplicables.

## 3. Actores

- **Usuario/cliente:** aporta observaciones, necesidades y prioridades, selecciona requisitos y resuelve decisiones de producto.
- **Agente SDD:** interpreta la aportación, identifica requisitos relacionados, presenta clasificación y evidencia, y propone cambios. No decide por sí solo qué alternativa de negocio prevalece.
- **Host SDD_v4:** valida referencias, versiones, estados, compatibilidad, aprobaciones e invariantes; conserva la auditoría y determina qué alcance puede avanzar.
- **Agentes de fase:** reciben únicamente el alcance aprobado y vigente para la tarea correspondiente.

## 4. Entradas y modos de inicio

### 4.1 Ampliar desde un requisito

El usuario selecciona un requisito existente y describe qué descubrió o desea añadir. El contexto inicial incluye el requisito, su versión vigente, estado, relaciones, cambios asociados y evidencias disponibles. El agente puede sugerir que la aportación pertenece a otro requisito o que debe separarse en varias propuestas.

### 4.2 Aportar desde el chat del proyecto

El usuario describe una funcionalidad en el chat sin seleccionar requisito. El agente busca requisitos y cambios relacionados dentro del proyecto, muestra los candidatos y justifica si la aportación parece ampliar uno, constituir uno nuevo, repetir algo ya registrado o entrar en conflicto. Si la información no permite clasificarla, solicita una aclaración concreta.

En ambos modos, el texto original se conserva como fuente inmutable de la propuesta, con autor, fecha, proyecto y contexto de origen. El agente no debe interpretar una conversación o resumen previo como aprobación.

## 5. Clasificación propuesta

La clasificación orienta el siguiente paso y debe incluir razones y referencias:

| Resultado | Criterio | Tratamiento |
|---|---|---|
| Ampliación | Añade detalle, regla o caso dentro del objetivo de un requisito existente | Crear enmienda versionada vinculada al requisito y a su versión base |
| Requisito nuevo | Define una capacidad u objetivo distinguible que no cabe de forma coherente en un requisito existente | Crear propuesta nueva y enlazar requisitos relacionados |
| Duplicado | Ya está cubierto por un requisito o una propuesta equivalente | No duplicar; enlazar la evidencia a lo existente y permitir revisión del usuario |
| Aclaración necesaria | Faltan actor, condición, resultado, prioridad u otra información que cambie la clasificación | Mantener como pendiente; pedir aclaración sin mutar el alcance |
| Conflicto | La aportación y uno o más requisitos vigentes no pueden cumplirse simultáneamente bajo el mismo contexto | Abrir caso de conflicto, bloquear publicación/ejecución del alcance afectado hasta resolverlo |
| Fuera de alcance o mejora opcional | No es necesaria para el objetivo actual o no tiene prioridad acordada | Registrar como idea/backlog separado, sin modificar requisitos vigentes |

El agente puede presentar más de una clasificación plausible cuando la evidencia no baste. El host no debe convertir una puntuación o juicio del modelo en aprobación.

## 6. Análisis de compatibilidad y contradicciones

Antes de persistir una propuesta como candidata a requisito o enmienda, SDD_v4 analiza su relación con los requisitos aprobados y las propuestas abiertas del mismo proyecto. La comprobación considera, al menos, objetivos, actores, precondiciones, reglas, resultados esperados, restricciones, criterios de aceptación, prioridad y ámbito/versiones afectadas.

El análisis devuelve relaciones explícitas: compatible, amplía, depende de, solapa, duplica, contradice o indeterminado. Cada relación incluye los fragmentos o criterios comparados, la explicación, la confianza y los límites del análisis. La ausencia de contradicción detectada por IA no equivale a garantía formal; los casos indeterminados y los conflictos potenciales requieren revisión.

Ejemplos de contradicción incluyen reglas opuestas para la misma condición, resultados mutuamente excluyentes, restricciones de permisos incompatibles, límites numéricos distintos para el mismo contexto o criterios de aceptación que exigen estados opuestos. Una diferencia de detalle no se etiqueta automáticamente como conflicto: puede ser una ampliación, una excepción o una variación contextual, que debe quedar especificada.

### 6.1 Resolución del conflicto

El sistema presenta las alternativas en conflicto, su procedencia, versión, autor, fecha, evidencias de uso, dependencias, impacto en tareas y pruebas y cualquier decisión anterior relacionada. El usuario con autoridad de producto elige una resolución:

- conservar la regla vigente y rechazar la aportación nueva;
- aceptar la nueva necesidad y sustituir o retirar la regla anterior;
- limitar ambas reglas a contextos distintos, expresando condiciones verificables;
- dividir el requisito o crear requisitos relacionados para representar ámbitos distintos;
- aplazar la decisión, manteniendo el conflicto abierto.

La decisión registra actor, fecha, motivo y alcance de la resolución. La alternativa descartada no se borra: queda como rechazada, sustituida o retirada, con enlace a la decisión que produjo ese estado. Si no puede determinarse autoridad o intención, el agente debe escalar, no elegir una versión por antigüedad, facilidad de implementación o confianza del modelo.

## 7. Ciclo funcional propuesto

1. **Capturar:** guardar el texto original y el origen (requisito seleccionado o chat), junto con proyecto y referencias de contexto.
2. **Interpretar:** extraer capacidad, actores, condiciones, reglas, resultados, criterios y preguntas abiertas; mantener citas o referencias a la fuente.
3. **Relacionar:** buscar requisitos, enmiendas, decisiones y conflictos pertinentes; considerar tanto alcance vigente como propuestas abiertas.
4. **Clasificar:** recomendar ampliación, nuevo requisito, duplicado, aclaración, conflicto o backlog, explicando la recomendación.
5. **Proponer:** generar una vista previa estructurada con diff respecto a la versión base, relaciones, impactos, criterios verificables y preguntas pendientes.
6. **Revisar:** permitir editar, dividir, reclasificar, pedir otra propuesta, descartar o resolver conflictos. Cada operación conserva su motivo y autor.
7. **Validar:** el host comprueba integridad, referencias, versión base actual, criterios mínimos y ausencia de conflictos bloqueantes no resueltos.
8. **Aprobar:** registrar una decisión humana explícita sobre la propuesta. Aprobación de contenido y aceptación final del cambio implementado siguen siendo decisiones distintas.
9. **Publicar alcance:** crear una nueva versión de requisito/enmienda en MCP-SDD mediante operaciones idempotentes. Nunca sobrescribir la versión histórica.
10. **Propagar impacto:** identificar spec, plan, tareas, pruebas y revisiones que dependan de la versión anterior; invalidar o reabrir solo lo afectado según política del host.
11. **Continuar el flujo:** habilitar planificación o ejecución con el conjunto consistente de versiones aprobadas y registrar el snapshot de alcance utilizado.

## 8. Estados y trazabilidad

Como mínimo, la propuesta debe poder distinguir: `capturada`, `analizando`, `requiere_aclaracion`, `propuesta`, `conflicto_abierto`, `pendiente_revision`, `aprobada`, `rechazada`, `publicada`, `sustituida` y `archivada`. El estado `publicada` identifica que el cambio quedó persistido en el dominio canónico; no significa que la implementación esté terminada.

El historial debe conservar eventos append-only con IDs estables para proyecto, aportación, requisito, enmienda, versión base/candidata, conflicto, decisión, cambio MCP-SDD, tareas y pruebas afectadas. Debe ser posible reconstruir qué alcance estaba vigente en una fecha y qué conjunto de requisitos recibió cada ejecución. Un reintento no debe crear requisitos ni decisiones duplicados.

## 9. Reglas de consistencia y seguridad del flujo

- Las propuestas abiertas no forman parte del alcance ejecutable.
- Una aprobación se aplica únicamente a la versión/digest revisado. Si la base cambia antes de publicar, la propuesta queda obsoleta y debe reconciliarse.
- Un requisito nuevo también se compara con el alcance vigente; la vía de “nuevo” no evita detección de contradicciones.
- Conflictos bloqueantes impiden publicar el conjunto afectado o iniciar una ejecución que dependa de él. Lo no relacionado puede continuar si el host puede demostrar aislamiento de dependencias.
- El agente puede recomendar una alternativa y preparar un diff, pero no escribir decisiones humanas ni alterar estados canónicos sin la operación aprobada.
- Toda publicación usa claves idempotentes y referencias al evento de aprobación.
- La retirada o sustitución mantiene historia, enlaces y razón; no borra evidencia ni decisiones anteriores.
- Los cambios de alcance invalidan recibos de revisión y pruebas solo cuando sus dependencias o huellas demuestren que fueron afectados. No se reutiliza evidencia obsoleta como vigente.
- La aceptación del requisito/enmienda no equivale a aprobación de SPEC, plan, implementación o cierre final.

## 10. Experiencia de usuario esperada

La UI debe exponer dos entradas coherentes: acción de ampliar desde la ficha de requisito y chat del proyecto. En ambos casos presenta la clasificación recomendada, requisitos relacionados, compatibilidad, posibles conflictos y evidencia antes de solicitar una decisión. El usuario puede comparar base y propuesta en formato legible, ver el impacto y revisar el historial.

Para un conflicto, la UI debe mostrar lado a lado las reglas y condiciones enfrentadas y ofrecer las opciones de resolución con sus efectos. La acción principal no puede ser una aceptación ambigua: debe identificar si se conserva, reemplaza, contextualiza, divide o aplaza. Las propuestas que requieran aclaración deben mantener el borrador y permitir retomarlo.

## 11. Criterios de aceptación del análisis

1. Una aportación desde un requisito seleccionado conserva el vínculo con ese requisito y propone enmienda cuando el alcance es el mismo.
2. Una aportación desde chat puede mapearse a un requisito existente o proponerse como nuevo, con justificación revisable.
3. El sistema detecta duplicados y no crea automáticamente registros equivalentes.
4. Cada propuesta nueva o ampliación se compara con requisitos vigentes y propuestas abiertas del proyecto.
5. Un conflicto potencial muestra las reglas, condiciones y fuentes en tensión y no se presenta como resuelto por decisión del agente.
6. No se publica ni ejecuta una propuesta con conflicto bloqueante pendiente.
7. Cada decisión humana identifica la alternativa elegida, actor, fecha, motivo y elementos conservados, sustituidos o rechazados.
8. Las versiones previas permanecen accesibles y la versión publicada enlaza la aprobación y la fuente de origen.
9. Si la versión base cambia durante la revisión, el sistema impide aplicar silenciosamente el diff obsoleto y solicita reconciliación.
10. La publicación identifica tareas, specs, pruebas y recibos afectados; evidencia invalidada no puede habilitar gates posteriores.
11. El flujo distingue análisis de IA, evidencia observada, decisión humana y confirmación de persistencia canónica.
12. La propuesta se puede retomar tras interrupción sin repetir aprobaciones ni duplicar publicaciones.

## 12. Decisiones pendientes para una especificación posterior

- Qué roles del host pueden aprobar, rechazar y resolver conflictos en el modo local mono-usuario y en una futura modalidad multiusuario.
- Qué relaciones de requisito son bloqueantes y qué cambios pueden avanzar en paralelo con aislamiento demostrado.
- Esquema canónico de versiones/enmiendas y compatibilidad exacta con las operaciones MCP-SDD existentes.
- Política de priorización cuando hay requisitos incompatibles, incluyendo severidad, alcance, evidencia y fecha efectiva.
- Umbral y señales para sugerir división de requisito frente a enmienda, sin convertir el umbral del modelo en autoridad.
- Política de retención del texto de chat, referencias de evidencia y datos de cliente.
- Indicadores de calidad del análisis de contradicciones y protocolo de evaluación con casos positivos, negativos e indeterminados.

## 13. Relación con la documentación existente

- [README de SDD_v4](../README.md): describe la redacción incremental y las propuestas de los agentes.
- [RF-17 · Controles de cierre](../tests/closure/RF-17.md): define gates de alcance, recibos vigentes e invalidación de evidencia.
- [Auditoría de software factories](../FACTORY-COPILOT.md): identifica brechas históricas de enmienda y consistencia entre requisito y spec.
- [Auditoría de formulario](../AUDITORIA-FORMULARIO.md): registra discrepancias entre requisito, avance y estado MCP-SDD.

Este documento formula el comportamiento deseado y sus invariantes. No declara que todos los pasos estén implementados actualmente; una futura especificación deberá contrastar cada punto con el código y los contratos MCP-SDD vigentes.
