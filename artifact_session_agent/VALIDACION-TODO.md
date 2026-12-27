# Validación del TODO de SDD_v4

El estado se refiere al criterio de aceptación de cada fila. Las pruebas locales utilizan PostgreSQL aislado o el modo de prueba de MCP-SDD. La validación del piloto real es SR-13.

| Tarea | Evidencia y alcance pendiente |
|---|---|
| SR-01 | El plan integrado y la estructura del backend ubican el dominio en SDD_v4. |
| SR-02 | La prueba PostgreSQL aplica la migración y comprueba restricciones y digest. |
| SR-03 | Los casos de intención del dominio cubren las 14 entradas y negaciones. |
| SR-04 | Las pruebas del selector cubren tamaño, desempate, dependencias, conflictos y abstención. |
| SR-05 | La integración PostgreSQL comprueba descubrimiento por ámbito y revocación. |
| SR-06 | La prueba de observación compara los prompts y comprueba degradación ante error. |
| SR-07 | La prueba aislada verifica roles, rotación y restauración con comparación de digests. |
| SR-08 | La prueba editorial verifica reimportación, comparación y rollback de publicación. |
| SR-09 | Los ejemplos internos q1 y q2 verifican alias, sugerencias y lectura de lotes fijados. |
| SR-10 | La CLI actual usa un prompt de usuario. Activación rechazada hasta probar un adaptador con rol de sistema. |
| SR-11 | Hay huella de entrada y decisión persistida. Faltan recuperación y revalidación por intento en modo activo. |
| SR-12 | Las pruebas cubren q3, deduplicación, ámbito y cola local. Los eventos observados distinguen simulación de entrega y uso. |
| SR-13 | Pendientes entrega activa, piloto con casos reservados y comparación funcional real. |
| NS-01 | Omitida a petición del usuario. |
| NS-02 | Las trazas guardan llamadas y resultados, e identifican rama y commit. Pendiente vincular PR. |
| NS-03 | API y panel revisan borradores. La obligatoriedad general depende de configuración. Falta acreditar el recorrido canónico. |
| NS-04 | El estado se recupera por proyecto, hilo y revisión en SQLite. El ciclo usa almacenamiento propio. Falta integrarlo con el checkpointer de LangGraph. |
| NS-05 | La API entrega cabecera, progreso y acciones. Queda probar el formato de lotes con Copilot real. |
| NS-06 | La API y las pruebas confirman cola y aclaración. Falta reanudar con Command y conservar la misma sesión de revisor. |
| NS-07 | Playwright verifica pregunta y aclaración tras recargar. La API prueba rechazo de respuesta obsoleta. |
| NS-08 | Hay límites y acción humana para justificar que una pregunta no aplica. Falta validar en API los límites agotados. |
| NS-09 | El revisor pide historias, actores, escenarios y exclusiones. Falta comprobar la cobertura estructurada de los resultados. |
| NS-10 | La decisión queda vinculada al proyecto y revisión. Una edición invalida el hilo. La identidad registrada es local. |
| NS-11 | Se abre la fase técnica con acuerdo vigente. Falta validar los enlaces estructurados HU a RF, RN y RNF. |
| NS-12 | La publicación comprueba la revisión y el grafo relee el requisito canónico. La SPEC todavía usa la aprobación existente del adaptador. Falta un gate separado. |
| NS-13 | API y Playwright cubren ambas fases con fixture. Faltan reinicio del host y recorrido del borrador revisado hasta SPEC con MCP-SDD real. |
| NS-14 | Mapa estable y acotado, detección de versiones y comandos. Falta acreditar convenciones y límites en un repositorio representativo. |
| NS-15 | Pendiente conectar la capa de guías al selector en modo activo. |
| NS-16 | Composición por capas optativa y pruebas de orden. Falta acreditar rutas candidatas y decisiones anteriores en el runtime. |
| NS-17 | Hay límites por capa y rechazo de exceso en instrucciones. Falta separar los cambios del turno del prefijo en el runtime. Se mantiene la exclusión de medición de consumo. |
| NS-18 | Pendiente conservar la sesión del revisor durante las aclaraciones. |
| NS-19 | Hay selección por fase y complejidad. Falta comparación funcional con el modelo automático. |
| NS-20 | Omitida a petición del usuario. |
| NS-21 | Se guardan resultado, rúbrica y disposición del intento. Falta validar el conjunto frente al refinamiento real. |
| NS-22 | Se prueban autenticación, ámbito e idempotencia de la reserva. Falta recorrer la reanudación válida de extremo a extremo. |
| NS-23 | Se generan propuestas a partir de fallos repetidos. Falta operación de revisión humana en interfaz. |
| NS-24 | Hay aceptación en conversación. Falta vincularla al proyecto y cambio canónicos de MCP-SDD. |
| NS-25 | Existe un borrador de decisiones locales. Faltan aprobación canónica y configuración de entrega. |
| NS-26 | Vista previa optativa y lista de campos permitidos. Falta cubrir todos los orígenes y datos sensibles del requisito. |
| NS-27 | Hay IDs de sesión y alcance de proyecto. Falta correlación completa con versiones y cambios en el informe. |
| NS-28 | El informe agrega estados del host. Faltan propuesta y corrección verificadas con su evidencia. |
| NS-29 | Hay vista previa con digest y cobertura parcial. Faltan persistencia inmutable y retención auditada del informe. |
| NS-30 | Existe transporte simulado en pruebas. La integración con un proveedor requiere configuración aprobada. |
| NS-31 | La cola simulada deduplica y aplica espera progresiva. Falta conciliación con el proveedor. |
| NS-32 | Hay pruebas focalizadas del informe y la cola. Faltan los diez escenarios integrales. |
