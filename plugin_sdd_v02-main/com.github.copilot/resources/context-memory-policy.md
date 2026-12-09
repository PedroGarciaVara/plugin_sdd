# Politica obligatoria de contexto y memoria persistente

Esta politica aplica a `agent_plugin_sdd`,
`sdd-requirements`, `sdd-task-plan` y a cualquier subagente que participe en
el ciclo. Es una instruccion operativa del plugin; no sustituye la persistencia
canonica de `mcp_sdd` ni los artefactos del repositorio.

## Cuando una sesion es larga

Trata la sesion como larga cuando ocurra cualquiera de estos eventos:

- la ventana de contexto alcanza 40.000 tokens;
- se completa una implementacion funcional con entidad;
- termina una recuperacion de contexto general solicitada por el agente.

En cualquiera de esos puntos, antes de continuar, delegar, o pedir mas contexto:

1. crear un checkpoint con el formato minimo de abajo;
2. guardar en Engram solo el conocimiento importante y sanitizado, usando
   `engram-mem_save` o la capacidad equivalente del host;
3. conservar las referencias a archivos, artefactos y resultados verificables;
4. compactar o liberar la ventana de contexto usando la capacidad disponible del
   host (por ejemplo, compactacion de la sesion). No continuar con una ventana
   saturada.

La persistencia en Engram tambien es obligatoria al terminar o quedar idle y
antes de delegar o continuar despues de una sesion larga. Si una tool de Engram
no esta disponible, registrar el bloqueo de forma no sensible y no afirmar que
la persistencia se realizo.

## Checkpoint minimo

El checkpoint debe incluir:

- `project`, `requirement`, `spec` y `cycle_id` cuando existan;
- resumen del contexto recuperado y su fecha de vigencia;
- decisiones tomadas y supuestos;
- cambios realizados, con rutas de archivo;
- pruebas, comandos y resultados verificables;
- bloqueos o riesgos;
- proximos pasos y el agente responsable;
- referencias a artefactos canonicos de `mcp_sdd` y del repositorio.

Guardar el checkpoint como resumen estructurado, no como transcripcion. Usar
topics o claves estables, por ejemplo:
`project/<project>/requirement/<key>/spec/<key>/cycle/<cycle_id>`.
Reutilizar esa clave para actualizar el conocimiento del mismo ciclo, evitando
duplicados y manteniendo separados los ciclos.

## Seguridad y alcance de la memoria

- Nunca guardar secretos, credenciales, tokens, cookies, storage state,
  referencias resolubles, payloads sensibles ni datos personales innecesarios.
- Guardar nombres de herramientas, estados, rutas, identificadores no sensibles,
  hashes o resultados resumidos y reproducibles.
- No guardar prompts o respuestas completas; extraer decisiones y hechos
  verificables.
- No usar Engram para reemplazar `mcp_sdd`, `agent_log`, `spec`, `task_plan` u
  otros artefactos canonicos. Engram es memoria de continuidad entre sesiones y
  agentes; la fuente de verdad funcional sigue siendo `mcp_sdd` y el repositorio.

## Recuperacion

Antes de pedir contexto general o rehacer una investigacion:

1. buscar en Engram por la clave/topic estable del proyecto, requerimiento,
   spec y ciclo, usando `engram-mem_search` o `engram-mem_context`;
2. recuperar el checkpoint y validar vigencia contra los archivos actuales,
   estado de `mcp_sdd` y resultados verificables;
3. descartar o marcar obsoletos los datos que no coincidan;
4. despues de recuperar contexto general, compactar/liberar de nuevo la ventana
   antes de continuar.

La recuperacion nunca autoriza a saltar un gate humano ni a tratar memoria
obsoleta como aprobacion.
