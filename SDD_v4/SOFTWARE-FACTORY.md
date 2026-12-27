# SDD v4 como fábrica de software incremental

## Decisión de diseño

Una revisión de borrador corrige una idea antes de publicarla. Un hallazgo durante
la implementación o las pruebas propone otro cambio. El agente puede describirlo
y sugerir criterios, pero el alcance en curso conserva su aprobación y su evidencia.

Ejemplo observado en la prueba de calculadora del 20 de diciembre de 2026.
El agente de pruebas verificó que 2 + 3 = 5 y señaló que JavaScript devuelve
0,30000000000000004 al sumar 0,1 y 0,2. El requisito original cubría enteros.
El agente propuso «Suma decimal precisa» y se creó un borrador vinculado.
Al procesar dos veces la respuesta se conservó una única propuesta. En una
segunda sesión, Copilot añadió una prueba de regresión para los enteros.
La propuesta no alteró la revisión guardada.

## Referencias seleccionadas

La selección prioriza cambios sobre software existente, continuidad tras fallos,
aislamiento y capacidad para verificar resultados. Cada proyecto cubre una
parte del problema.

| Proyecto | Patrón útil | Aplicación en SDD v4 |
| --- | --- | --- |
| [OpenSpec](https://github.com/Fission-AI/OpenSpec) | Explorar, proponer, implementar, verificar y archivar cambios | Separar los hallazgos del trabajo en curso. Es la referencia principal para iterar sobre funcionalidades. |
| [GitHub Spec Kit](https://github.com/github/spec-kit) | Pasar de la intención a la especificación, el plan, las tareas y el código | Revisar la propuesta y sus criterios antes de publicarla. La siguiente mejora es comprobar la cobertura de cada criterio. |
| [OpenAI Symphony](https://github.com/openai/symphony/blob/main/SPEC.md) | Reconciliar trabajo activo, reintentos y estado del gestor de incidencias | Recuperar ejecuciones sin repetir efectos externos, en particular después de integrar Git y antes de confirmar MCP. |
| [OpenHands Software Agent SDK](https://github.com/OpenHands/software-agent-sdk) | Espacios de trabajo locales o efímeros en Docker y Kubernetes | Separar el agente, las pruebas y el almacén de credenciales a nivel del sistema operativo. |

Se han usado los patrones de [reanudación e idempotencia de LangGraph](https://docs.langchain.com/oss/javascript/langgraph/interrupts)
para separar la captura de propuestas de la decisión humana. La
[auditoría inicial de Copilot](FACTORY-COPILOT.md) documenta la situación anterior.

## Flujo implantado

El grafo compilado tiene 20 nodos contando entrada y salida, y 26 aristas.
LangGraph Studio expone la topología real. Los tres nuevos nodos son los siguientes.

| Nodo | Momento | Resultado |
| --- | --- | --- |
| `review_scope` | Entre preparar el worktree y redactar la especificación | Recupera el requisito padre del mismo proyecto e incorpora su estado y contexto al encargo del agente. |
| `capture_implementation` | Después de implementar y antes de probar | Recoge propuestas de las respuestas finales de las sesiones de desarrollo del intento. |
| `capture_testing` | Después de crear las pruebas y antes de verificarlas | Registra los hallazgos aunque la verificación posterior falle. |

La redacción previa a la publicación vive fuera del grafo de ejecución. Así
puede continuar durante una ejecución larga. Cada borrador se guarda en
SQLite por proyecto. El historial conserva título, texto, criterios, estado y
revisión. Las escrituras obsoletas devuelven 409. Se pueden descartar propuestas
o publicarlas. Los borradores pendientes impiden archivar el proyecto.

**Enriquecer con IA** envía los campos del borrador y hasta 4.000 caracteres
del requisito padre al agente de requisitos. La especificación temporal se
presenta como texto editable con criterios separados. **Guardar revisión**
confirma el cambio local. **Publicar como nuevo requisito** registra un cambio
y un requisito en MCP-SDD, listos para validar. El vínculo usa el identificador
canónico del padre en la descripción y claves locales en SQLite. El historial
de borradores no se replica en MCP. El identificador de publicación se deriva
del borrador para repetir el envío sin duplicar requisitos.

Cada agente propone hasta tres hallazgos en su respuesta final mediante una
línea por propuesta.

```text
SDD_DISCOVERY {"title":"Precisión decimal","text":"La suma de decimales pierde precisión.","criteria":"0,1 + 0,2 devuelve 0,3"}
```

Solo se procesan sesiones completadas del proyecto, requisito y fase actuales.
La deduplicación compara el contenido normalizado por requisito. Las variantes
semánticas y los hallazgos omitidos por el modelo requieren revisión humana.
El rechazo de un cambio sigue destinado a corregir el alcance ya aprobado.

## Nodos pendientes y criterios para incorporarlos

| Prioridad | Nodo propuesto y ubicación | Condición verificable para avanzar |
| --- | --- | --- |
| P0 | `reconcile_run` antes de iniciar o reanudar | Contrastar el checkpoint, el commit base, la revisión MCP y las sesiones activas. Interrumpir ante divergencias y recuperar la sincronización si Git ya se integró. |
| P0 | `prepare_sandbox` antes de ejecutar agentes o pruebas | Aislar el proceso del directorio personal y de la bóveda. Limitar escritura, red, tiempo y recursos por tarea. |
| P0 | `check_coverage` entre el plan y la implementación | Exigir que cada criterio tenga una tarea, una prueba y una referencia a la versión de especificación. Devolver las lagunas al agente de planificación. |
| P0 | `review_diff` antes de aprobar y `verify_approved_tree` antes del commit | Comprobar archivos fuera de alcance y secretos. Bloquear si el árbol difiere del revisado, incluidos los archivos nuevos. |
| P1 | `classify_finding` tras cada captura | Separar defecto reproducible, ampliación, duplicado y pregunta. Un defecto de alcance actual debe bloquear la aprobación si falla su criterio. |
| P1 | `run_quality_matrix` y `independent_acceptance` antes de la revisión | Compilar, verificar tipos y ejecutar pruebas de regresión independientes según el proyecto. Exigir resultados estructurados y rechazar ejecuciones vacías. |
| P1 | `assess_impact` antes de planificar un incremento | Identificar dependencias entre cambios, contratos y migraciones. Bloquear un hijo si requiere un padre todavía sin integrar. |
| P2 | `verify_integration`, `release`, `observe` y `rollback` después del merge | Probar el commit integrado, registrar la versión desplegada y revertir ante fallos definidos. Convertir incidentes en borradores con evidencia. |

La primera prioridad operativa es recuperar una ejecución interrumpida sin
duplicar un commit y asegurar que el árbol integrado coincide con el aprobado.
El flujo actual aún requiere decisiones humanas y no despliega en producción.

## Credenciales y límites

La bóveda local admite Basic, Bearer y X-API-Key. El servidor usa la
credencial solo al confirmar la URL de prueba. Devuelve el estado HTTP y
descarta el cuerpo. Un 2xx en una ruta pública no acredita permisos.
No hay inyección automática de credenciales en agentes ni scripts de proyecto.
Para futuras integraciones conviene un adaptador por sistema con operaciones
y destinos permitidos, alcance por proyecto y revocación en origen.

La clave y el archivo cifrado están en el mismo perfil de usuario. El cifrado
no impide que un proceso con acceso a ambos los lea. Los worktrees tampoco
aíslan procesos. La URL y el nombre del sistema son metadatos visibles.
Las recomendaciones de referencia son [gestión de secretos de OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html)
y [control de destinos HTTP de OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html).

## Evidencia y reproducción

- `npm test` comprueba versiones, deduplicación, ámbito, cifrado, cabeceras, rechazo de destinos locales y reanudación del grafo.
- `npm run test:e2e` usa agentes simulados y una bóveda temporal. Cubre la UI de credenciales y la edición, enriquecimiento y publicación.
- `bash scripts/test-project-mcp.sh` levanta PostgreSQL temporal y el servidor MCP-SDD real. Verifica dos cambios independientes, reenvío idempotente y archivo.
- Las sesiones reales de Copilot de la calculadora se ejecutaron aparte con datos ficticios. No se utilizaron cuentas externas para probar autenticación ni se ejecutó un despliegue.
