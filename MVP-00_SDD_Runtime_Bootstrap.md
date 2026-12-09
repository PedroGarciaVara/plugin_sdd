# MVP-00 — SDD Runtime Bootstrap

## 1. Objetivo

Antes de continuar con el despliegue del resto del harness de `plugin_sdd`, se debe estabilizar el runtime base que utilizarán los agentes.

El objetivo de este milestone es conseguir que `plugin_sdd` sea responsable de preparar explícitamente el entorno SDD antes de iniciar cualquier flujo agéntico.

El runtime debe garantizar:

- carga correcta de agentes e instrucciones;
- acceso de agentes y subagentes al workspace;
- acceso de agentes y subagentes a `mcp_sdd`;
- carga de skills desde `plugin_sdd`, no desde el proyecto;
- disponibilidad de los subagentes definidos por el plugin;
- disponibilidad del skill registry;
- diagnóstico previo del entorno;
- activación explícita del modo SDD desde la UI del plugin.

---

## 2. Problemas actuales

Actualmente se han identificado los siguientes problemas:

1. Las sesiones de agentes no cargan correctamente las instrucciones.
2. Los subagentes invocados no tienen acceso consistente al workspace.
3. Los subagentes no tienen acceso a tools como `mcp_sdd`.
4. La sesión busca `.agent.md`, instrucciones o skills dentro del proyecto en lugar de utilizar los recursos incluidos en `plugin_sdd`.
5. Los agentes no detectan de forma fiable el skill registry del plugin.
6. Los subagentes definidos dentro del plugin no se descubren correctamente.
7. La configuración efectiva de cada sesión depende demasiado del mecanismo de descubrimiento de Copilot.
8. No existe actualmente una validación previa que garantice que el entorno SDD está correctamente preparado.

Estos problemas deben resolverse antes de implementar nuevas capacidades del harness.

---

## 3. Decisión de arquitectura

`plugin_sdd` debe ser el proveedor explícito del runtime SDD.

No se debe depender de que cada agente descubra por sí mismo instrucciones, skills, subagentes o MCPs dentro del workspace.

### Modelo actual no deseado

```text
plugin_sdd
    ↓
instrucciones al agente
    ↓
agente intenta descubrir recursos
    ↓
workspace / .github / .copilot / configuración global
    ↓
resultado variable
```

### Modelo objetivo

```text
                     plugin_sdd
                         │
        ┌────────────────┼────────────────┐
        │                │                │
        ▼                ▼                ▼
   chatAgents       chatSkills     chatInstructions
        │                │                │
        └────────────────┼────────────────┘
                         │
                         ▼
                 VS Code / Copilot
                         │
                 ┌───────┴────────┐
                 ▼                ▼
              Agent          Subagents
                 │                │
                 └───────┬────────┘
                         ▼
                 workspace tools
                         +
                    MCP tools
                         │
                         ▼
                      mcp_sdd
```

---

## 4. Responsabilidad de `plugin_sdd`

`plugin_sdd` debe encargarse de:

```text
plugin_sdd
 =
 UI
 + runtime bootstrap
 + agents
 + instructions
 + skills
 + MCP registration
 + controller
 + state
 + diagnostics
```

Copilot debe utilizarse principalmente como:

```text
reasoning engine
+
execution engine
```

No debe ser responsable de reconstruir o descubrir la configuración completa del entorno SDD en cada sesión.

---

## 5. Activación explícita del runtime

Se añadirá un control en la UI de `plugin_sdd`.

Nombre recomendado:

```text
SDD Mode
```

Estados:

```text
SDD Mode: OFF
SDD Mode: ON
```

Alternativamente:

```text
Enable SDD Runtime
```

El botón no debe limitarse a enviar un prompt al agente.

Debe activar explícitamente el runtime gestionado por el plugin.

Ejemplo conceptual:

```ts
vscode.commands.executeCommand(
    "setContext",
    "plugin_sdd.runtimeEnabled",
    true
);
```

### Comportamiento

```text
SDD OFF
────────────────────
Copilot estándar
workspace estándar


        usuario activa SDD


SDD ON
────────────────────
plugin_sdd agents
plugin_sdd instructions
plugin_sdd skills
mcp_sdd
controller
skill registry
SDD runtime
```

---

## 6. Registro de agentes

Los agentes no deben depender de encontrarse dentro del workspace.

Deben ser contribuidos por la propia extensión.

Estructura propuesta:

```text
plugin_sdd/
│
├── agents/
│   ├── orchestrator.agent.md
│   ├── requirements.agent.md
│   ├── task-plan.agent.md
│   ├── execute.agent.md
│   └── context.agent.md
```

Ejemplo conceptual en `package.json`:

```json
{
  "contributes": {
    "chatAgents": [
      {
        "path": "./agents/orchestrator.agent.md"
      },
      {
        "path": "./agents/requirements.agent.md"
      },
      {
        "path": "./agents/task-plan.agent.md"
      },
      {
        "path": "./agents/execute.agent.md"
      },
      {
        "path": "./agents/context.agent.md"
      }
    ]
  }
}
```

---

## 7. Registro de instrucciones

Las instrucciones principales deben residir dentro del plugin.

Estructura:

```text
plugin_sdd/
└── instructions/
    ├── sdd-core.instructions.md
    ├── architecture.instructions.md
    └── execution.instructions.md
```

Ejemplo:

```json
{
  "contributes": {
    "chatInstructions": [
      {
        "path": "./instructions/sdd-core.instructions.md"
      }
    ]
  }
}
```

El objetivo es evitar depender de archivos equivalentes dentro del proyecto.

---

## 8. Registro de skills

Las skills deben formar parte de `plugin_sdd`.

Estructura propuesta:

```text
plugin_sdd/
└── skills/
    ├── powerbi/
    │   └── SKILL.md
    ├── databricks/
    │   └── SKILL.md
    ├── dataiku/
    │   └── SKILL.md
    └── webapps/
        └── SKILL.md
```

Ejemplo:

```json
{
  "contributes": {
    "chatSkills": [
      {
        "path": "./skills/powerbi/SKILL.md"
      },
      {
        "path": "./skills/databricks/SKILL.md"
      },
      {
        "path": "./skills/dataiku/SKILL.md"
      }
    ]
  }
}
```

Para el MVP, las skills nativas de Copilot deben ser el mecanismo principal de acceso de los agentes.

El `SkillService` interno puede continuar existiendo para:

- UI;
- metadatos;
- búsqueda;
- selección;
- validación;
- futuras estrategias del harness.

Pero no debe estar inicialmente en el camino crítico de ejecución.

---

## 9. Registro de `mcp_sdd`

`mcp_sdd` no debe depender de un archivo `mcp.json` presente en cada proyecto.

Debe ser registrado por `plugin_sdd`.

Modelo objetivo:

```text
plugin_sdd
    │
    ▼
MCP Server Definition Provider
    │
    ▼
mcp_sdd
    │
    ▼
tools disponibles para Copilot
```

Estructura conceptual:

```json
{
  "contributes": {
    "mcpServerDefinitionProviders": [
      {
        "id": "plugin-sdd.mcp",
        "label": "Plugin SDD MCP"
      }
    ]
  }
}
```

El plugin será responsable de proporcionar la definición efectiva del servidor.

---

## 10. Configuración inicial de tools

Durante el MVP no se debe aplicar todavía una política estricta de mínimo privilegio.

Primero debe demostrarse que todos los agentes y subagentes reciben correctamente las herramientas necesarias.

Configuración inicial:

```yaml
tools: ["*"]
```

Ejemplo:

```yaml
---
name: sdd-requirements
description: SDD requirements specialist
tools: ["*"]
user-invocable: false
---
```

Y para el orquestador:

```yaml
---
name: sdd-orchestrator
description: Coordinates the SDD workflow
tools: ["*"]
agents:
  - sdd-requirements
  - sdd-task-plan
  - sdd-context
  - sdd-execute
---
```

Una vez validado el runtime se restringirán progresivamente las tools.

---

## 11. Skill Registry

Debe diferenciarse entre:

### Skills nativas de Copilot

```text
plugin_sdd
    ↓
chatSkills
    ↓
Copilot
```

### Skill Registry interno

```text
plugin_sdd
    ↓
SkillService
    ↓
metadata / search / selection
```

Para el MVP:

```text
Copilot runtime
    → chatSkills

plugin_sdd internal logic
    → SkillService
```

Posteriormente el `SkillService` podrá exponerse como una herramienta adicional si resulta necesario.

---

## 12. Preflight obligatorio

Antes de iniciar cualquier flujo SDD, `plugin_sdd` debe ejecutar un diagnóstico.

### Checks mínimos

| Check | Esperado |
|---|---|
| Workspace abierto | OK |
| Workspace trusted | OK |
| `plugin_sdd` activo | OK |
| Orchestrator registrado | OK |
| Subagentes registrados | OK |
| Instructions disponibles | OK |
| Skills disponibles | OK |
| MCP provider registrado | OK |
| `mcp_sdd` arrancable | OK |
| `mcp_sdd.health` | OK |
| Controller accesible | OK |
| SQLite accesible | OK |
| SkillService accesible | OK |

### Ejemplo UI

```text
SDD Runtime
────────────────────────

Workspace        ✓
Instructions     ✓
Orchestrator     ✓
Subagents        ✓ 4
Skills           ✓ 12
MCP SDD          ✓
Controller       ✓
SQLite           ✓
Skill Registry   ✓

STATUS: READY
```

El flujo SDD no debe poder iniciarse hasta alcanzar:

```text
STATUS: READY
```

---

## 13. Estructura propuesta del plugin

```text
plugin_sdd/
│
├── package.json
│
├── agents/
│   ├── orchestrator.agent.md
│   ├── requirements.agent.md
│   ├── task-plan.agent.md
│   ├── execute.agent.md
│   └── context.agent.md
│
├── instructions/
│   ├── sdd-core.instructions.md
│   ├── architecture.instructions.md
│   └── execution.instructions.md
│
├── skills/
│   ├── powerbi/
│   │   └── SKILL.md
│   ├── databricks/
│   │   └── SKILL.md
│   ├── dataiku/
│   │   └── SKILL.md
│   └── webapps/
│       └── SKILL.md
│
├── src/
│   ├── extension.ts
│   │
│   ├── runtime/
│   │   ├── sddRuntime.ts
│   │   ├── preflight.ts
│   │   └── mcpProvider.ts
│   │
│   ├── controller/
│   │   └── ...
│   │
│   └── skills/
│       └── skillService.ts
│
└── ui/
```

---

## 14. Test vertical mínimo

Antes de continuar con el harness se debe ejecutar un único test end-to-end.

### Preparación

Crear un proyecto completamente vacío.

No debe contener:

```text
.github/agents
.copilot/
.vscode/mcp.json
skills/
instructions/
```

El único requisito debe ser tener instalada la extensión `plugin_sdd`.

### Test

1. Abrir el proyecto vacío.
2. Activar `SDD Mode`.
3. Ejecutar el preflight.
4. Verificar `STATUS: READY`.
5. Iniciar `sdd-orchestrator`.
6. Pedir al orquestador que lea un archivo del workspace.
7. Ejecutar `mcp_sdd.health`.
8. Delegar una tarea al `requirements-agent`.
9. El subagente debe leer un archivo del workspace.
10. El subagente debe ejecutar una tool de `mcp_sdd`.
11. El subagente debe devolver el resultado al orquestador.
12. El orquestador debe continuar correctamente la sesión.

---

## 15. Flujo esperado

```text
Empty workspace
        +
plugin_sdd installed
        ↓
SDD Mode ON
        ↓
Preflight
        ↓
STATUS READY
        ↓
Orchestrator
        ↓
workspace access ✓
        ↓
mcp_sdd ✓
        ↓
Subagent
        ↓
workspace access ✓
        ↓
mcp_sdd ✓
        ↓
result returned to orchestrator
```

---

## 16. Criterios de aceptación

El milestone se considerará completado cuando:

- [ ] un proyecto vacío no necesite configuración SDD propia;
- [ ] `plugin_sdd` registre los agentes;
- [ ] `plugin_sdd` registre las instrucciones;
- [ ] `plugin_sdd` registre las skills;
- [ ] `plugin_sdd` registre `mcp_sdd`;
- [ ] el orquestador tenga acceso al workspace;
- [ ] el orquestador tenga acceso a `mcp_sdd`;
- [ ] los subagentes tengan acceso al workspace;
- [ ] los subagentes tengan acceso a `mcp_sdd`;
- [ ] los subagentes definidos por el plugin sean invocables;
- [ ] las skills se carguen desde el plugin;
- [ ] el runtime pueda diagnosticarse antes de iniciar;
- [ ] el flujo vertical mínimo funcione de principio a fin;
- [ ] el comportamiento pueda verificarse mediante logs del agente.

---

## 17. Fuera de alcance de este milestone

No se deben abordar todavía:

- restricciones finas de tools por agente;
- optimización avanzada de contexto;
- selección semántica de skills;
- automatización completa del flujo SDD;
- state machine completa;
- planificación avanzada;
- aprendizaje continuo;
- auditoría automática;
- gestión de múltiples proyectos;
- ejecución paralela avanzada.

Todos estos elementos dependen de que el runtime base sea estable.

---

## 18. Prioridad de implementación

Orden recomendado:

```text
1. chatAgents
2. chatInstructions
3. chatSkills
4. MCP registration
5. workspace access
6. subagent inheritance / tools
7. preflight
8. SDD Mode
9. test vertical
10. continuar harness
```

---

## 19. Decisión

El siguiente milestone de `plugin_sdd` será:

# MVP-00 — SDD Runtime Bootstrap

No se continuará con nuevas capacidades relevantes del harness hasta que el test vertical del runtime sea reproducible y estable.

La prioridad inmediata no es aumentar la autonomía del sistema, sino conseguir un entorno de ejecución SDD determinista sobre el cual construir el resto de capacidades.
