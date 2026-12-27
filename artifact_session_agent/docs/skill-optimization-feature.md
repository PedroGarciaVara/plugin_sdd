# Funcionalidad: optimización supervisada de skills

**Clave propuesta:** `SKOPT-REQ-001`  
**Estado:** descripción funcional para registrar y validar en el flujo SDD/MCP-SDD.  
**Responsable único de revisión y aprobación:** `pedro-jose.garcia-vara@michelin.com`.

## Objetivo

Establecer en SDD v4 un ciclo centralizado y semiautomático que convierta la evidencia de uso real de skills en propuestas pequeñas, comparables y verificables. El sistema observa las fases SDD y los ciclos de implementación, analiza trazas con agentes especializados, relaciona los hallazgos con las skills y versiones usadas y presenta cambios candidatos en una página de optimización dedicada a Pedro.

Los agentes preparan análisis y cambios candidatos. Pedro revisa y decide qué propuesta aceptar, rechazar o devolver para revisión. Una propuesta aceptada crea o modifica una skill mediante el flujo de autoría del registro; no se publica ni se activa hasta completar las validaciones y aprobaciones del catálogo que correspondan.

## Flujo funcional

1. **Instrumentar cada fase.** El host registra eventos mínimos de selección, resolución y uso de skills en requisitos, planificación, implementación, pruebas y documentación. Cada evento se correlaciona con proyecto, requisito/cambio, sesión, agente, fase, skill y versión/digest cuando estén disponibles. Se conserva la fuente del dato y se marca la cobertura como completa, parcial o interrumpida.
2. **Recoger ciclos de implementación.** Por ciclo se enlazan errores observados, hipótesis de causa, correcciones propuestas o aplicadas y resultados de verificación. `PASS`, `FAIL`, `BLOCKED` y `NOT_RUN` mantienen su significado. Una solución solo cuenta como aplicada o verificada si existe evidencia observable.
3. **Extraer claves de implementación.** Los agentes identifican patrones de éxito reutilizables, como decisiones, precondiciones, secuencias, controles y recuperación. Cada clave incluye referencias a las trazas que la sustentan, alcance, confianza y contraejemplos conocidos. Un acierto aislado se presenta como hipótesis; no se generaliza automáticamente.
4. **Relacionar evidencia y skills.** Se compara cada hallazgo con las skills, versiones, descripciones de activación, ámbitos, dependencias y capacidades efectivamente usadas. Los agentes clasifican el resultado como conservar, aclarar, corregir, dividir, retirar o crear skill, y justifican por qué la evidencia respalda ese cambio.
5. **Consolidar sin mezclar conflictos.** Los análisis por traza se agrupan por clase de fallo o patrón de éxito. Se deduplican evidencias equivalentes, se mantienen desacuerdos visibles y se evita convertir instrucciones puntuales en reglas generales. Una propuesta debe enlazar sus afirmaciones a trazas y mostrar la incertidumbre que queda.
6. **Revisar en UI personal.** La página `Optimización de skills` muestra ciclos disponibles, cobertura, fases, skills/versiones, errores y soluciones, claves de implementación, análisis de agentes y propuestas. Pedro puede inspeccionar evidencia, comparar versión actual y candidata, revisar el diff, aceptar, rechazar o pedir revisión. La interfaz registra actor, decisión, fecha y motivo.
7. **Validar y aplicar.** Antes de aceptar una modificación se preparan casos normales, límite y regresión; si cambia la descripción de activación, también casos que deben activar y no activar la skill. El candidato se evalúa contra la versión actual con el mismo conjunto de tareas y verificadores. Solo tras la decisión de Pedro se puede escribir una nueva versión en el registro; la publicación permanece sujeta a sus gates editoriales. Rechazar o cerrar una propuesta nunca cambia una skill.
8. **Enviar informe por correo.** El sistema genera un informe sanitizado por ciclo y lo dirige exclusivamente a `pedro-jose.garcia-vara@michelin.com`. El informe incluye cobertura, skills y digests, trazas resumidas, errores, correcciones, claves de implementación, propuestas, resultados de evaluación y decisiones. El transporte necesita configuración corporativa; sin ella, el informe permanece disponible en la UI y el estado indica que no se envió. Un reintento conserva el mismo ID/digest e idempotencia.

## Contenido de la página

- Resumen de ciclos listos para analizar y ciclos ya revisados.
- Filtros por proyecto, cambio, fase, skill, versión, clase de evidencia y estado.
- Mapa de fases con cobertura y enlaces a sesiones/artefactos fuente.
- Línea temporal por ciclo con error, diagnóstico, corrección y comprobación relacionados.
- Claves de implementación con evidencia a favor, límites y contraejemplos.
- Tabla de correspondencia entre observaciones y skills utilizadas.
- Propuesta con objetivo, justificación, riesgo, versión base, diff de Markdown/metadatos y casos de evaluación.
- Acciones de revisión solo para el responsable configurado: aceptar, rechazar o solicitar nueva propuesta. Cada acción requiere motivo y deja auditoría.
- Vista previa del informe de correo y estado de entrega separado del estado de aprobación de skill.

## Entrada por adjuntos

El primer intake simulado y el contrato de estados están documentados en [`trazas_optimizacion/README.md`](../trazas_optimizacion/README.md). Los originales llegan a `SDD_v4/trazas_optimizacion/inbox/`; el host calcula SHA-256, valida esquema y seguridad y registra `queued`, `duplicate` o `quarantined`. Cada worker reclama una entrada con lease. El ledger mantiene eventos de transición y el timestamp de finalización del análisis, por lo que `review_pending` indica que la traza ya se trató aunque su propuesta siga esperando la decisión personal de Pedro. La carpeta de entrada no se limpia al procesar; el registro auditable conserva el estado y la huella.

La correspondencia con los registros actuales de agente-execute, verificación, feedback y ampliaciones, junto con las brechas de captura que impiden llamar completa a la preview actual, se detalla en [`trazas_optimizacion/procedencia-y-captura.md`](../trazas_optimizacion/procedencia-y-captura.md).

## Reglas de acceso y decisión

- Solo `pedro-jose.garcia-vara@michelin.com` puede iniciar la optimización, revisar propuestas, aprobar cambios de skill y solicitar reenvíos.
- Las identidades de agente no pueden hacerse pasar por Pedro ni escribir decisiones, recibos de correo o estados editoriales.
- La identidad debe venir del mecanismo de autenticación del host. El despliegue local actual es mono-usuario y solo escucha en loopback; si se expone a una red, debe añadirse autenticación verificable antes de habilitar esta página.
- La aprobación de una propuesta significa autorización para preparar/aplicar el cambio dentro del flujo definido; no convierte automáticamente la skill en publicada o activa.

## Datos y privacidad

Se almacenan IDs, categorías, timestamps, estado, resúmenes acotados, referencias de evidencia, identidad/versionado de skill y resultados. Se excluyen por defecto prompts completos, argumentos de herramientas, transcripciones, contenido arbitrario del workspace y secretos. La sanitización ocurre antes de persistir, mostrar o enviar. Cobertura incompleta, fallos de recolección y datos omitidos se informan explícitamente. La retención y residencia se configuran para el host.

## Criterios de aceptación

1. Una ejecución muestra trazas agrupadas por fase e identifica por separado skills seleccionadas/entregadas, candidatas no seleccionadas y no resueltas. No afirma uso real de la skill cuando solo existe evidencia de selección o entrega.
2. Los ciclos enlazan errores observados con correcciones y comprobaciones; los resultados ausentes no se presentan como éxito.
3. Una clave de implementación muestra evidencia, alcance y contraejemplos o se etiqueta como hipótesis cuando la evidencia no alcanza.
4. Cada propuesta identifica skills/versiones afectadas, motivo basado en trazas, diff revisable y casos de validación.
5. Ningún agente puede modificar ni publicar skills sin la decisión autenticada de Pedro.
6. Una decisión queda auditada y puede reconstruirse desde informe, digest y referencias a evidencias.
7. La comparación de candidato y base usa tareas/verificadores equivalentes; resultados sintéticos, deterministas y de ejecución real se distinguen.
8. El informe de correo solo se entrega al destinatario configurado y no incluye secretos ni trazas completas por defecto.
9. El fallo o ausencia del transporte de correo no cambia el estado SDD ni el de aprobación de la propuesta.
10. Una ejecución interrumpida o con datos parciales se marca como tal y no genera una propuesta presentada como concluyente.

## Punto de partida incorporado

Se copió el repositorio MIT `Undertone0809/skill-optimizer` en [`../third_party/skill-optimizer-upstream/`](../third_party/skill-optimizer-upstream/). La revisión incorporada es `e56210680e71fb6e91dfde497f9a10bc8af9b121`. Se conserva su licencia y documentación. Aporta un meta-skill para ledger de evidencia, diagnóstico de causa, clasificación de reglas reutilizables, patches pequeños y casos de evaluación. Su benchmark incluido es sintético y determinista; sirve como referencia de regresión, no como prueba de mejora real en SDD v4.

La adaptación a SDD v4 debe usar el esquema y los gates del proyecto: trazabilidad de MCP-SDD, catálogo `skill_registry`, separación entre análisis de agentes y hechos observados por el host, aprobación humana y publicación editorial. El repositorio copiado no se conecta por sí mismo a sesiones, autenticación, almacenamiento, UI ni correo de SDD v4.

La simulación completa de adjuntos, cola, decisión y publicación PostgreSQL está en [`trazas_optimizacion/`](../trazas_optimizacion/). El SQL modela el snapshot inmutable de `skill_registry`: una publicación aprobada crea una revisión nueva que apunta a `1.4.1`, mientras la revisión anterior sigue apuntando a `1.4.0`; ambas ramas terminan en rollback.

## Prácticas adoptadas de la investigación

- **Aprender de trazas y revisar candidatos con ejecución:** SkillRevise propone diagnosticar desde evidencia de ejecución, anclar cada edición al comportamiento observado y volver a ejecutar antes de conservar una versión candidata.
- **Evaluar por pares:** SWE-Skills-Bench compara condiciones con y sin skill bajo requisitos y verificadores equivalentes. Su resultado advierte que una skill también puede ser ineficaz o perjudicial; por ello no se debe aceptar una mejora solo porque el texto parezca más completo.
- **Consolidar pools con procedencia:** Trace2Skill analiza grupos de trazas, propone parches locales y los consolida jerárquicamente. Para este proyecto se adopta la consolidación con procedencia y resolución visible de conflictos, manteniendo el cierre de decisión en Pedro.
- **Evitar el sobreajuste y preservar lo útil:** el repositorio base recomienda cambios pequeños, separar preferencias puntuales de reglas reutilizables, conservar límites de seguridad y añadir regresiones ante cada cambio significativo.

## Referencias

- [Skill Optimizer (MIT), repositorio incorporado](https://github.com/Undertone0809/skill-optimizer)
- [SkillRevise: Improving LLM-Authored Agent Skills via Trace-Conditioned Skill Revision](https://arxiv.org/abs/2606.01139)
- [SWE-Skills-Bench: Do Agent Skills Actually Help in Real-World Software Engineering?](https://arxiv.org/abs/2603.15401)
- [SWE-Skills-Bench, implementación y datos](https://github.com/ControllableModel/SWE-Skills-Bench)
- [Trace2Skill, evolución de skills desde pools de trazas](https://github.com/Qwen-Applications/Trace2Skill)
- [Trace Bilevel Skills: Learning Reusable Agent Skills from Execution Traces](https://arxiv.org/abs/2612.38377)
