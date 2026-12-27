Para que un constructor de contexto en tu Software Factory (LangGraph + SDK de Copilot) sea predecible, cacheable y barato en tokens, conviene separar qué entra en los básicos (sin inflar la ventana) y cómo se serializa para que el LLM lo lea sin ambigüedad y sin romper el prefix caching.

1. Qué incluir en los básicos de construcción de contexto

Piensa en los básicos como el mínimo viable determinista para que el agente no dé palos de ciego, manteniendo el bloque en un rango ligero (idealmente 1.5k–4k tokens antes de abrir archivos).

Identidad y límites operativos (System Base):
Rol del agente y objetivo único de la sesión.
Reglas duras (no inventar rutas/APIs, no modificar archivos fuera del alcance, cómo reportar bloqueos).
Política de descubrimiento: usar búsquedas dirigidas y leer solo rangos de líneas, nunca volcar archivos enteros ni logs sin filtrar.
Mapa mínimo del repositorio (Capa A):
Árbol de directorios filtrado (profundidad 2–3, excluyendo node_modules, .git, dist, __pycache__, binarios y datos).
Stack y versiones clave (lenguaje, framework, gestor de paquetes).
Comandos canónicos de verificación: cómo correr test, lint, typecheck y build.
Convenciones globales de código (nomenclatura, manejo de errores, estructura de imports).
Recorte de dominio y skills (Capa B):
Resumen breve de arquitectura del módulo/flujo implicado (solo contratos, modelos o entry points de esa área).
De 1 a 3 skills activas ordenadas alfabéticamente (sorted(skill_ids)), eliminando instrucciones redundantes.
Ancla de la tarea actual (Capa C):
task_goal: qué debe quedar hecho en esta sesión (1–3 frases).
acceptance_criteria: lista corta y verificable de condiciones de éxito.
candidate_files: rutas iniciales sugeridas para que el agente empiece a explorar sin buscar desde cero.
prior_decisions: resumen compacto del State de LangGraph (qué ya se decidió o descartó en sesiones anteriores).

Qué dejar FUERA de los básicos: fechas/horas (timestamp), run_id o contadores de paso, historial crudo de conversaciones previas, volcados completos de código y logs de ejecución.

2. Cómo estructurar la salida para enviarla al prompt

El formato que mejor equilibra claridad para el LLM, bajo gasto en tokens y estabilidad para prefix caching es Markdown con delimitadores XML semánticos (<tag>...</tag>).

Los bloques XML permiten al modelo distinguir sin confusión qué es una regla, qué es el mapa del proyecto y qué es la tarea, mientras que el contenido interno en Markdown/lista plana ahorra tokens frente a JSON pesado (sin llaves, comillas ni escapes).

Plantilla recomendada de salida del Context Builder
<system_rules>
Eres un agente de ingeniería en un Software Factory.
- Cumple estrictamente los criterios de aceptación.
- No modifiques archivos fuera del alcance de la tarea.
- Para explorar código, usa búsquedas dirigidas y lee solo rangos de líneas necesarios.
- Si una verificación falla, analiza solo el error relevante.
</system_rules>

<project_context>
## Stack
Python 3.12 | LangGraph | FastAPI | pytest

## Comandos de verificación
- Test: pytest tests/unit
- Lint: ruff check .
- Tipos: mypy src/

## Estructura (filtrada)
src/
  factory/
    graph.py
    state.py
    context_builder.py
  skills/
tests/
  unit/

## Convenciones
- Tipado estricto en funciones públicas.
- Logs estructurados sin datos sensibles.
</project_context>

<domain_context>
## Módulo: factory/context_builder
Responsable de ensamblar el contexto determinista en capas antes de abrir la sesión del SDK.
Contratos clave: build_context(state: FactoryState) -> str
</domain_context>

<active_skills>
<skill id="dash-callbacks">
...contenido compacto de la skill...
</skill>
<skill id="dataiku-dash-webapp">
...contenido compacto de la skill...
</skill>
</active_skills>

<task>
## Objetivo
Implementar el truncado de salidas de herramientas en el nodo verifier.

## Criterios de aceptación
1. Salidas mayores a 200 líneas se recortan manteniendo cabecera y últimos 50 errores.
2. Añadir test unitario en tests/unit/test_verifier.py.

## Archivos candidatos
- src/factory/nodes/verifier.py
- tests/unit/test_verifier.py

## Decisiones previas
- Se mantiene prefijo estático congelado; el truncado solo aplica a Capa 4.
</task>
3. Reglas de oro al serializar ese texto en Python
Ordenamiento determinista: ordena alfabéticamente rutas de archivos, listas de skills y cualquier diccionario antes de renderizarlo. Un cambio de orden invalida la caché de todo lo que venga debajo.
Sin datos volátiles en cabecera: cualquier dato que cambie entre reintentos (un error de pytest, un diff nuevo, el mensaje del turno 2) se envía como mensaje posterior al abrir la sesión, nunca reinyectando o mutando estos bloques.
Presupuesto por capa (opcional pero muy útil): pon un límite duro en tu función build_context (p. ej. máx. 1.5k tokens para <project_context>, máx. 2k para <active_skills> y máx. 1k para <task>) para garantizar que nunca vuelvas a arrancar una sesión con decenas de miles de tokens de suelo.