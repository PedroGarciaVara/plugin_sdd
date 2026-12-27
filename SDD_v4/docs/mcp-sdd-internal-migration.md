# Migración del dominio MCP-SDD interno

## Alcance

SDD v4 ahora contiene los módulos TypeScript de `packages/backend/src/mcp_sdd`
y el runtime Python host en `packages/backend/python/mcp_sdd`. Las 25
migraciones PostgreSQL mantienen los mismos IDs, tablas y contratos. Esta
migración cambia la propiedad del código; no mueve ni transforma filas.

## Instalación o actualización

1. Haz una copia de seguridad PostgreSQL y comprueba la conexión de ejecución y
   el rol host antes del despliegue.
2. Instala el paquete Python interno en el entorno elegido:

   ```bash
   python -m pip install -e packages/backend/python
   ```

3. Configura `DATABASE_URL`, `MCP_SDD_HOST_DATABASE_URL` y, si usas otro
   intérprete o checkout del workspace, `SDD_HOST_PYTHON` y
   `SDD_PYTHON_DOMAIN_PATH`. La ruta del dominio por defecto es
   `packages/backend/python`.
4. Aplica las migraciones internas contra la base configurada:

   ```bash
   cd packages/backend/python
   DATABASE_URL='postgresql+psycopg://…' python -m alembic -c alembic.ini upgrade head
   ```

5. Comprueba `/api/health`, la conexión host y el canvas de un cambio existente.
   El rol de aplicación no debe poder insertar decisiones humanas ni alterar
   recibos de ejecución; el rol host debe conservar esos permisos.

Una instalación nueva crea la base y aplica el mismo comando. Una instalación
existente conserva sus datos y actualiza únicamente las migraciones pendientes.
La revisión actual es `20261216_0025`.

## Rollback

Como AUD-21 no añade migraciones ni cambia el modelo persistido, el rollback de
código no requiere `alembic downgrade` ni restaurar filas. Detén SDD v4, vuelve
a desplegar la versión de aplicación anterior y su runtime Python compatible,
y conserva PostgreSQL en el head actual. No retires la copia interna ni la
versión previa hasta completar la verificación posterior al despliegue.

Si una instalación anterior necesita volver a una versión del backend que
dependía del servidor MCP-SDD, mantén disponible ese checkout solo durante el
rollback. No ejecutes downgrades destructivos: el esquema y los datos siguen
siendo válidos para la aplicación anterior.

## Estado de verificación

`scripts/test-project-mcp.sh` aplica las migraciones internas en PostgreSQL
temporal y verifica el ciclo de artefactos, catálogo, permisos y replay. Con
datos ya creados vuelve a ejecutar `alembic upgrade head` y comprueba que las
cantidades de proyectos, cambios, artefactos y tareas no varían. También se
ejecutó `scripts/test-task-closure.sh` con PostgreSQL temporal y el puente host
interno: el caso válido terminó con tareas y receipts PASS, rechazo de una
modificación posterior al commit, aceptación idempotente y archivo; el caso
negativo bloqueó la tarea y no creó run, receipts ni archivo. La misma corrida
pasó Playwright.

La repetición de `upgrade head` valida una base poblada que ya está en la
revisión actual. No simula el upgrade desde una copia histórica anterior; la
integración conserva los IDs y scripts Alembic y no modifica las tablas
existentes. Para validar una instalación concreta, aplica el procedimiento
contra una copia restaurada de esa base antes del despliegue.
