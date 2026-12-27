# Especificación: formulario local de registros

## Comportamiento actual

El worktree contiene un README con el título «Local SDD project». No hay aplicación,
API, persistencia ni pruebas implementadas en él.

## Resumen y alcance

Crear una entrega vertical local que permita registrar nombre y correo electrónico,
consultar los registros por su identificador y conservarlos al reiniciar. La entrega
comprende `app.py`, `index.html`, `app.js`, `.gitignore`, `README.md` y
`tests/test_app.py` en la raíz y subdirectorio indicados.

## Requisitos funcionales

- `app.py` ejecuta un servidor HTTP en `127.0.0.1`. Lee `PORT` para el puerto
  y `DB_PATH` para el archivo SQLite; si no se indican, usa `8000` y
  `registros.sqlite3`, respectivamente. Crea la tabla si no existe sin borrar datos.
- `GET /` sirve `index.html` y `GET /app.js` sirve el JavaScript. No se exponen
  archivos arbitrarios del servidor ni la base de datos a través de rutas estáticas.
- `GET /api/registros` responde HTTP 200 con un array JSON, vacío si no hay
  registros. Cada elemento contiene `id` entero, `nombre` y `email` cadenas,
  ordenados por `id` ascendente.
- `POST /api/registros` acepta un objeto JSON UTF-8 con `nombre` y `email` como
  cadenas. Elimina espacios al inicio y al final antes de validar y guardar.
  Ambos valores deben ser no vacíos; el correo debe tener exactamente un `@`,
  partes local y dominio no vacías, ningún espacio en blanco y al menos un punto
  entre caracteres no vacíos del dominio. No se exige validar entregabilidad.
- Una solicitud válida inserta un registro y responde HTTP 201 con el objeto JSON
  guardado, incluidos `id`, `nombre` y `email`. Los identificadores son únicos
  y generados por SQLite. Se permiten nombres y correos duplicados.
- JSON mal formado, objeto ausente, campos ausentes o de tipo incorrecto, valores
  vacíos y correos inválidos reciben HTTP 400 y no insertan ningún registro. Las
  respuestas JSON indican `Content-Type: application/json` y los errores incluyen
  un campo `error` descriptivo. Los errores internos no se presentan como éxito.
- La página muestra un formulario con campos de nombre y correo y una lista con
  el id, nombre y correo de cada registro. Carga la lista al abrirse y la actualiza
  tras un guardado correcto. Muestra un error ante fallo de carga o guardado sin
  afirmar que la operación tuvo éxito.

## Requisitos no funcionales y restricciones

- Python 3 con biblioteca estándar, en particular `http.server` y `sqlite3`;
  JavaScript nativo, sin Node ni dependencias externas.
- Usar consultas SQL parametrizadas para los valores suministrados por usuarios.
  Renderizar los valores como texto, nunca como HTML ejecutable.
- La aplicación debe funcionar localmente sin conectividad externa. La configuración
  no debe requerir modificar código.
- `.gitignore` excluye bases SQLite y sus archivos auxiliares, además de cachés de
  Python. `README.md` documenta arranque, URL, configuración y comando de pruebas.
- Las pruebas usan peticiones HTTP reales y una base temporal aislada. No acceden
  a datos reales y liberan servidor y archivos temporales al terminar.
- Durante la entrega no se instalan dependencias ni se dejan servicios persistentes.

## Fuera de alcance

Autenticación, acceso desde otras máquinas, edición o eliminación de registros,
despliegue, validación de entrega del correo y funcionalidades adicionales de gestión.

## Criterios de aceptación

1. Al arrancar con `PORT` y `DB_PATH` configurados, el servidor escucha en
   `127.0.0.1` en el puerto solicitado y utiliza exclusivamente la base indicada.
   Sin dichas variables usa los valores por defecto especificados.
2. Con una base temporal nueva, `GET /api/registros` devuelve HTTP 200 y `[]`.
   Dos POST válidos devuelven HTTP 201 y objetos con ids enteros distintos;
   el GET posterior contiene ambos registros ordenados por id ascendente.
3. Un POST con espacios exteriores devuelve y persiste los valores recortados.
   Para nombre vacío o solo espacios, email vacío, email sin `@`, con varios `@`,
   con espacios o con dominio sin punto, y para JSON mal formado o campos de tipo
   incorrecto, la respuesta es 400 y el GET posterior conserva el mismo número
   y contenido de registros.
4. Tras insertar un registro, detener y volver a iniciar el servidor con el mismo
   `DB_PATH`, el GET devuelve ese registro con el mismo id y valores.
5. Al abrir `/`, el formulario y la lista son utilizables; un guardado válido
   aparece en la lista sin recargar manualmente y sigue visible al reiniciar y
   volver a abrir. Una respuesta fallida muestra un error. Un nombre como
   `<img src=x onerror=alert(1)>` se muestra literalmente, sin crear un elemento
   `img` ni ejecutar código.
6. La revisión de `app.py` confirma parámetros enlazados en las consultas con
   entrada del usuario; la de la interfaz confirma inserción de datos como texto.
   Una petición a la ruta del archivo SQLite no devuelve su contenido.
7. `python3 -B -m unittest discover -s tests` pasa usando una base temporal e
   incluye comprobaciones HTTP de listado, creación, entradas inválidas y
   persistencia tras reinicio. No modifica bases existentes ni deja el servidor
   en ejecución.
8. El README permite arrancar la aplicación, configurar `PORT` y `DB_PATH` y
   ejecutar las pruebas; `.gitignore` cubre SQLite, archivos auxiliares y cachés.

## Decisiones

- Se fija el orden ascendente de id para hacer determinista «listar por id».
- Se define una validación de correo deliberadamente simple y verificable, no una
  implementación completa de las normas de correo.
- Se permiten duplicados y se devuelve el objeto creado para hacer explícito el
  contrato sin ampliar la entrega con reglas de negocio no solicitadas.
- Se establecen valores por defecto locales para permitir el arranque sin configurar
  variables; los cambios en estas siguen siendo configurables por entorno.

## Ambigüedades bloqueantes

Ninguna identificada con las decisiones anteriores.
