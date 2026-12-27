# Simulación de entrada y cola de trazas

Este directorio demuestra cómo alimentar el futuro flujo de optimización desde adjuntos de correo. Todo el contenido de `inbox/` y `simulacion/` es ficticio; no se ha consultado ni descargado ningún correo real.

## Estructura

```text
trazas_optimizacion/
├── inbox/                  # lugar de entrada de adjuntos descargados; conservar originales
├── simulacion/             # adjuntos ficticios y resultado del lote simulado
│   ├── adjuntos/
│   ├── queue-ledger.jsonl  # estado actual de cada traza
│   └── informe-lote.md
├── procedencia-y-captura.md # mapeo con los registros reales del backend
└── README.md
```

En producción, la UI y el backend deberían mantener el ledger en almacenamiento transaccional del host. El JSONL aquí es una representación legible para explicar el ciclo, no un almacén concurrente para varias instancias.

## Simulación incluida

El lote ficticio `mail-sim-2026-12-27-001` contiene cinco adjuntos:

| Adjunto | Estado de traza | Tratamiento | Resultado asociado |
|---|---|---|---|
| `trace-001-success.jsonl` | `review_pending` | Analizada y consolidada | No se propone cambio; patrón útil guardado como evidencia candidata |
| `trace-002-recovery.jsonl` | `review_pending` | Analizada y consolidada | Propuesta de cambio pendiente de Pedro |
| `trace-003-new.jsonl` | `review_pending` | Analizada y consolidada | No se propone cambio; falta ejecutar la verificación |
| `trace-004-invalid.jsonl` | `quarantined` | Rechazada por validación de formato | Sin propuesta; requiere inspección del sobre |
| `trace-005-amendment.jsonl` | `review_pending` | Analizada y consolidada | Se enlaza ampliación aprobada en MCP-SDD; no se infiere cambio de skill |

El ledger deja claro qué fue tratado: `analysis.completedAt` tiene fecha en cuatro trazas. La cuarta conserva el motivo de cuarentena. La propuesta generada por `trace-002` no está publicada. Los dos desenlaces se simulan por separado en `simulacion/escenarios/`.

## Flujo de entrada

1. **Recepción del correo.** Un conector de correo autenticado busca mensajes autorizados y adjuntos compatibles. En esta simulación, los archivos representan adjuntos ya descargados; no hay conector de correo.
2. **Descarga controlada.** Se valida el remitente contra una lista permitida y se descarga cada adjunto a `inbox/` con un nombre seguro. Se guarda `messageId`, nombre original sanitizado, fecha de recepción y tamaño. Nunca se usa el nombre del archivo como ruta sin normalizarlo.
3. **Huella e idempotencia.** El host calcula SHA-256. `(messageId, attachmentId)` detecta el mismo adjunto reenviado; el digest detecta contenido idéntico bajo otro nombre. Un duplicado se relaciona con la entrada previa y no abre otro trabajo.
4. **Validación y cuarentena.** Se permiten solo formatos/tamaños definidos; se valida esquema, versión, IDs, límites y redacción de secretos. No se ejecutan archivos recibidos. Una entrada ilegible, demasiado grande, con esquema desconocido o secreto detectado se marca `quarantined`, con causa y hash, y no llega a agentes.
5. **Alta en cola.** El host inserta el registro `queued` y confirma el archivo persistido. La UI presenta lote, fecha, fuente, hash corto, número de eventos y estado. El original queda inmutable.
6. **Reclamación por trabajadores.** Un worker reclama entradas `queued` con lease que tiene propietario, fecha de vencimiento e intento. Solo el worker con lease vigente puede guardar resultado. Un proceso muerto deja expirar la lease y permite reintento sin crear otro registro.
7. **Análisis por agentes.** El orquestador entrega copias sanitizadas. Agentes de éxito/error extraen lecciones vinculadas a IDs de evento; un consolidador deduplica, conserva desacuerdos y compara con skill/version/digest. La salida de agentes es análisis, no hecho canónico.
8. **Revisión personal.** Al terminar, la traza pasa a `review_pending`. Una propuesta puede quedar `pending`, `rejected` o `approved`; eso se guarda en entidad separada. Solo Pedro puede tomar la decisión autenticada.
9. **Aplicación y validación.** Tras aprobación explícita se prepara el diff de nueva versión, se ejecutan casos del candidato frente a la base y se crea una versión en `skill_registry`. `applied` y `validated` se registran solo tras observar la operación/resultados. Publicación sigue su gate editorial.
10. **Informe.** Se genera un informe sanitizado por lote. El envío se limita al destinatario configurado. En la simulación, el estado es `simulation_only`; no se ha enviado correo.

## Estados de la traza

```text
received -> validating -> queued -> processing -> analysis_ready -> review_pending
                 |           |           |              |
                 v           v           v              v
            quarantined    duplicate   retry_wait    failed_terminal
```

- `received`: archivo detectado en inbox, todavía no validado.
- `validating`: chequeos estructurales y de seguridad en curso.
- `queued`: válido, persistido y disponible para un worker.
- `processing`: un worker tiene lease y está analizando.
- `analysis_ready`: análisis y consolidación completos; se puede revisar.
- `review_pending`: análisis presentado al propietario; el trabajo automático terminó.
- `retry_wait`: fallo transitorio; volverá a cola después del backoff.
- `quarantined`: entrada no segura o inválida; requiere operador.
- `duplicate`: enlazada con una entrada previa por clave idempotente o hash.
- `failed_terminal`: se agotaron reintentos o el fallo no es recuperable.

El tratamiento de agentes y la propuesta se siguen por separado. Campos de análisis vacíos significan que la traza sigue sin tratarse. `analysis.completedAt` indica que el trabajo de agentes terminó. El estado de propuesta no cambia el estado de recepción. Una traza `review_pending` puede tener propuesta `pending`, ninguna propuesta o varias propuestas.

## Eventos auditables

Cada transición añade un evento append-only con `traceId`, estado anterior/nuevo, actor (`host`, worker o usuario), hora, motivo, intento y `correlationId`. La actualización de estado actual se hace en transacción. No se sobreescriben los eventos previos. Los agentes no pueden escribir `approved`, `applied`, `published` ni recibos de correo.

## Operación en el ejemplo local

1. Inspecciona los cuatro adjuntos ficticios bajo `simulacion/adjuntos/`.
2. Lee `simulacion/queue-ledger.jsonl` para ver el estado de cada uno.
3. Lee `simulacion/informe-lote.md` para ver la salida consolidada simulada.
4. Compara `simulacion/escenarios/aprobada/resultado.md` con `simulacion/escenarios/rechazada/resultado.md`.
5. Lee `simulacion/publicacion-reemplazo.sql` para el flujo PostgreSQL aislado y `simulacion/resultado-postgresql.md` para la salida obtenida. Ejecutarlo requiere `psql`; crea únicamente tablas temporales y termina ambas ramas con `ROLLBACK`.
6. Para repetir conceptualmente la entrada, copia un adjunto a `inbox/`; en la futura implementación, un comando/UI `Escanear inbox` calculará hash, validará y añadirá el registro `queued`.

La copia manual a `inbox/` aún no la detecta automáticamente el backend actual. La simulación define el contrato de entrada y estados para la implementación del intake.

Para saber qué se puede extraer realmente de `execute-agent`, los fallos de pruebas y las correcciones/ampliaciones del usuario, consulta [`procedencia-y-captura.md`](procedencia-y-captura.md). La preview actual es parcial: solo transforma tool calls fallidas; no integra todavía las otras fuentes.
