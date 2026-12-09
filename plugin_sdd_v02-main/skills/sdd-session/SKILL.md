---
name: sdd-session
description: Mantiene trazabilidad, gates de requisitos y continuidad al delegar en el flujo SDD.
---

# Sesión SDD

Trabaja en el workspace autorizado por la sesión. Comprueba el estado real de
MCP-SDD antes de afirmar que una operación gobernada se ha realizado. Al
delegar, pasa el identificador de proyecto y los artefactos relevantes; el
subagente debe verificar que dispone de las herramientas y la raíz de trabajo.

Separa requisitos, plan y ejecución. La persona aprueba el requerimiento
versionado antes de elaborar la spec y acepta la validación final tras la
verificación. La spec y el plan avanzan solo tras comprobaciones automáticas
del backend; no pidas aprobaciones humanas intermedias ni generes un evento
humano desde una tool de agente. Registra en la respuesta qué agente
actuó, qué artefacto produjo, qué comprobaciones pasaron y qué sigue bloqueado.
No incluyas secretos, credenciales ni tokens en prompts o registros.
