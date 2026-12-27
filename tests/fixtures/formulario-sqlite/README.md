# Formulario local de registros

Requiere Python 3; no necesita dependencias externas.

```sh
python3 app.py
```

Abrir http://127.0.0.1:8000/ en el navegador. El servidor solo acepta conexiones
locales. Por defecto utiliza el puerto `8000` y la base `registros.sqlite3` en el
directorio de arranque. Para cambiar cualquiera de los dos:

```sh
PORT=8080 DB_PATH=/ruta/a/registros.sqlite3 python3 app.py
```

Detener el servidor con Ctrl+C. La base conserva los registros entre reinicios.
Para ejecutar las pruebas aisladas:

```sh
python3 -B -m unittest discover -s tests
```
