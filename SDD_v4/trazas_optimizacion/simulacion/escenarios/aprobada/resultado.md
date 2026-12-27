# Rama simulada: propuesta aprobada

## Decisión de Pedro

Pedro aprueba `proposal-demo-001` para preparar y evaluar una candidata. El host registra actor, hora y motivo en `decision.json`.

## Resultado

- Se prepara `sdd-task-planning@1.4.1` como candidata simulada. El esquema actual del catálogo solo admite versiones `MAJOR.MINOR.PATCH`, sin sufijo `-rc`.
- En los tres casos deterministas simulados, la base obtiene 2/3 y la candidata 3/3.
- PostgreSQL simula la publicación en la revisión 18; esa revisión resuelve `1.4.1` como versión vigente. La revisión 17 histórica sigue resolviendo `1.4.0`. El SQL finaliza con `ROLLBACK`, por lo que no se escribió en el catálogo real ni se cambió ningún archivo de skill.
- El correo mantiene `simulation_only`; no fue enviado.

Los resultados de casos y publicación son ilustrativos; no acreditan mejora real ni una publicación persistente.
