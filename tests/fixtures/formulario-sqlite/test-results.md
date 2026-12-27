# Resultados de pruebas - T-01-c425e29b

| Prueba | Resultado | Evidencia |
|---|---|---|
| Runner completo | PASS | `python3 -B -m unittest discover -s tests`: 7 pruebas ejecutadas, todas correctas. |
| Alta con nombre literal seguro | PASS | HTTP 201 devuelve y persiste `<img src=x onerror=alert(1)>`; `app.js` usa `textContent` y no `innerHTML`. |
