# single-flow/v1: contrato de lectura

## Alcance y exposición

`get_sdd_flow_inventory` devuelve el inventario de flujos y una previsión
determinista de renumeraciones para un único proyecto resuelto. Es una lectura:
no modifica cambios, requisitos, alias ni referencias. En la respuesta MCP, el
objeto single-flow/v1 se encuentra en `metadata` de la envoltura de éxito.

Canvas solo dispone de esta superficie de solo lectura. El catálogo no publica
herramientas administrativas ni permite aplicar la previsión. Los errores de
resolución se expresan mediante la envoltura MCP y no sustituyen un inventario
de éxito.

## Contrato de respuesta

El objeto de inventario usa `schema_version: 1`. Todos los campos de nivel
superior siguientes están presentes; los valores UUID se serializan como
cadenas UUID canónicas en JSON.

| Campo | Tipo JSON | Nullabilidad y significado |
|---|---|---|
| `schema_version` | integer | Siempre `1`. |
| `project_name` | string | Nombre público del proyecto resuelto. |
| `classification` | string | Uno de `SIN_FLUJO`, `FLUJO_UNICO` o `MULTI_FLUJO`. |
| `flow_count` | integer | Número de flujos representativos; nunca negativo. |
| `canonical_change_id` | string UUID o null | UUID de la modificación canónica; `null` cuando `classification` es `SIN_FLUJO`. |
| `snapshot_digest` | string | Digest no vacío del snapshot utilizado para la lectura y la previsión. |
| `flows` | array de objetos | Lista de flujos representativos. Cada objeto contiene `change_id` (UUID), `change_key` (string), `status` (string) y `canonical` (boolean). |
| `renumberings` | array de objetos | Propuestas; cada objeto contiene `requirement_id` (UUID), `old_key` (string) y `new_key` (string). |
| `blockers` | array de objetos | Incidencias; cada objeto contiene `code` y `message` (strings), y puede incluir `artifact_id` (UUID). |

`flow_count` coincide con la longitud de `flows`. `SIN_FLUJO` significa cero
flujos y un `canonical_change_id` nulo; `FLUJO_UNICO` significa exactamente un
flujo y `MULTI_FLUJO` significa más de uno. Cuando no hay elementos que informar,
`flows`, `renumberings` y `blockers` se representan como arrays vacíos (`[]`),
nunca como `null`. El estado `SIN_FLUJO` puede incluir en `blockers` una
explicación de que aún no existe un flujo.

El catálogo MCP identifica `get_sdd_flow_inventory` como lectura (`readOnlyHint`)
y describe su entrada de localización de proyecto y el esquema de inventario.
La salida contiene únicamente datos del proyecto resuelto y de su previsión;
no se incluyen secretos ni credenciales.

## Uso administrativo separado

El saneamiento/reconciliación es una operación explícita e independiente de la
lectura del inventario y de la previsión; no se ejecuta al consultar
`get_sdd_flow_inventory`.

La operación requiere autorización explícita y queda limitada al proyecto
autorizado por esa capacidad; no se aceptan cambios de alcance a otros proyectos.
La autorización no se deriva de los campos del payload de lectura.

Antes de ejecutar, quien opera debe aportar el `snapshot_digest` vigente de la
lectura del mismo proyecto y una clave de idempotencia no vacía. La misma clave
con la misma solicitud permite un reintento seguro; reutilizarla con una
solicitud diferente debe rechazarse como conflicto.

Si el digest proporcionado pertenece a un snapshot obsoleto o desactualizado,
la operación rechaza la solicitud sin aplicar la previsión; se debe volver a
leer el inventario y revisar la nueva previsión.

La aplicación de cambios ocurre en una transacción. Ante cualquier fallo, se
hace rollback y se revierten todos los cambios de esa operación, sin dejar una
aplicación parcial.

Leer un inventario o una previsión no es consentimiento ni autorización para
aplicar sus cambios. La operación administrativa no forma parte del catálogo de
Canvas.
