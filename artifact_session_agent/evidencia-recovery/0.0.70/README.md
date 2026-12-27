# Validación de recuperación de tareas · 0.0.70

El 15 de diciembre de 2026 se verificó la instalación de `local.plugin-sdd-v02@0.0.70`.
El VSIX tiene SHA-256 `a27bed46f5f552d9cbfa85e5b94714c1df689de401221a54719a0ac4a980ac41`.
El ajuste de usuario de VS Code permite cinco reintentos automáticos.

## Pruebas de integración

Se usaron el controlador instalado, el puente Python del host, PostgreSQL
desechable con roles separados y el ejecutor aislado de checks. Se simularon
el entorno de VS Code y las respuestas del investigador, el implementador
y el autor de pruebas. Los tres escenarios acabaron con tareas validadas y
checks finales satisfactorios. Se comprobaron los hashes de los 43 recibos.

- [Cinco reintentos](../scheduler-postgres-070.json). La implementación
  inicial y los cuatro primeros reintentos fallaron. El quinto pasó.
  El host aprobó las revisiones 5, 9, 13, 17 y 21.
- [Reanudación manual](../manual-postgres-070.json). Con límite de prueba de
  un intento se agotó la recuperación automática. La solicitud manual usó
  un recibo nuevo de la comprobación vigente y completó la validación.
- [Corrección de pruebas](../repair-postgres-070.json). Se corrigieron dos
  pruebas con expectativas incorrectas en una generación nueva. La tercera
  conservó su hash. La comprobación previa y la validación final pasaron.
- [Clic nativo](canvas-native.json) y [captura](canvas-native.png) en una
  pantalla X11 aislada con el HTML de la extensión y el puente de VS Code simulado.

Pasaron 258 pruebas del plugin y 72 de MCP-SDD. Se omitieron la prueba de
Windows y una de interfaz que requiere un conjunto de datos CRUD específico.

## Estado del proyecto

En la última preparación registrada, RECOVERY-REVISION-RETRY-CLOSURE tenía
5 pruebas favorables y 8 fallidas. RECOVERY-INVESTIGATION-GUARDS tenía dos
fallos de preparación en AC-02 y AC-03. Las pruebas aisladas no modifican
estos resultados. El proyecto necesita una ejecución con el host de VS Code
y los agentes reales para establecer el estado vigente.
