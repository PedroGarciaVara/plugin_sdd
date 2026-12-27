# Validación de recuperación de tareas · 15 de diciembre de 2026

El VSIX 0.0.69 se compiló, verificó e instaló en VS Code. El SHA-256 del archivo es
`bfa3955c44459675b4e5d9b90b7e3099ed102ee248358c6178144418036e4e80`.

MCP-SDD verificó la revisión 4 del plan `600e2cb4-2a56-4635-aa78-446349f9c451`
y 19 definiciones ligadas al digest de la spec v4 con AMD-001. La clave estable
del plan conserva el texto v3. La tarea `89a1f4ab-a396-454c-b468-5d2f687711d3`
sigue en test_failed, versión 5. El recibo de ejecución de AC-06 registra
una aserción fallida. La excepción de regex pertenece a otra preparación.
La suite histórica de 11 pruebas locales pasa. Estos resultados no acreditan
la preparación ni la ejecución de las 19 definiciones nuevas.

## Pruebas ejecutadas

- 255 pruebas del plugin superadas, sin fallos. Se omitieron la matriz de
  Windows y una prueba de interfaz que requiere un fixture CRUD específico.
- 69 pruebas de ejecución, revisión, preparación, catálogo, planificación
  y diagnóstico del backend superadas en PostgreSQL desechable.
- [Clic nativo](canvas-native.json) y [captura](canvas-native.png) en X11
  aislado con el HTML del Canvas y un puente VS Code simulado. El clic emite
  exactamente un mensaje para la tarea y versión indicadas. Para reproducirlo
  en Linux se usa `tests/runNativeCanvas.sh` en la carpeta de la extensión.
- [Ejecución automática](scheduler-postgres.json) con el controlador instalado,
  el puente Python del host, PostgreSQL y el broker de checks aislados.
  Dos fallos sucesivos produjeron las revisiones 5 y 9. El tercer intento
  pasó y se ejecutaron los checks finales. El investigador y el worker
  fueron simulados para controlar el resultado de cada intento.

- [Reanudación manual](manual-postgres.json) en el mismo entorno aislado.
  Con límite 1, se observó recovery_exhausted tras el segundo fallo. La
  solicitud manual sobre la versión fallida permitió la revisión siguiente
  y los checks pasaron. En ambos escenarios se releyeron y comprobaron los
  digests de los diez recibos de cada ejecución.

Este ensayo no ejecutó Copilot sobre el proyecto real. El cierre canónico
depende de que el host de VS Code prepare y valide las pruebas vigentes.
