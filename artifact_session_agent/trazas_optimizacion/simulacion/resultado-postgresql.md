# Resultado de simulación PostgreSQL

Ejecuté `publicacion-reemplazo.sql` contra PostgreSQL 16.16. El script usa exclusivamente tablas temporales dentro de dos transacciones y termina ambas con `ROLLBACK`; no accede a tablas persistentes de `skill_registry`.

## Rama aprobada

```json
{
  "decision": "approved",
  "new_revision": 18,
  "old_revision_version": "1.4.0",
  "current_revision_version": "1.4.1",
  "history_preserved": true,
  "publication_gate": "PASS"
}
```

La operación crea la nueva versión inmutable y una revisión completa que sustituye la publicación vigente para ese `skill_id`. La revisión 17 continúa apuntando a `1.4.0`; la 18 apunta a `1.4.1`. No se actualiza ni borra la fila histórica anterior.

## Rama rechazada

```json
{
  "decision": "rejected",
  "catalog_revision": 17,
  "current_revision_version": "1.4.0",
  "candidate_created": false,
  "publication_changed": false
}
```

El rechazo no crea versión candidata ni revisión de catálogo. La versión vigente sigue siendo `1.4.0`.

## Secuencia que modela el SQL

1. Partir de una publicación vigente de `sdd-task-planning@1.4.0` en la revisión 17.
2. En la rama aprobada, comprobar la decisión de Pedro y los requisitos de ámbito, capability y tokenizer.
3. Crear `1.4.1` con el procedimiento de autoría. El esquema actual admite `MAJOR.MINOR.PATCH`; no admite `1.4.1-rc.1`.
4. Crear revisión 18 con autor/revisor y motivo. Copiar el snapshot anterior excepto la fila de la misma skill.
5. Insertar en la revisión 18 la candidata y el digest SHA-256 del cuerpo.
6. Leer ambas revisiones: 17 conserva `1.4.0`; 18 expone `1.4.1` como vigente.
7. En la rama rechazada, registrar la decisión y no crear candidato ni revisión.
8. Revertir ambas transacciones para que la simulación no persista datos.

El SQL reproduce el comportamiento de snapshot y sustitución del editor del proyecto, con tablas temporales y controles de publicación acotados. No ejecuta todas las comprobaciones de dependencias ni el servicio real de autoría/editor. La publicación y evaluación que aparecen aquí son simuladas y no habilitan la versión en ningún runtime.
