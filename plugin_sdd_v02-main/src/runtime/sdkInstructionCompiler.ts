const COMMON_HOST_SECTIONS = new Set([
  'Delegacion anidada',
  'Gestion obligatoria de contexto y memoria',
  'Gestión obligatoria de contexto y memoria',
]);

const HOST_SECTIONS_BY_AGENT: Record<string, ReadonlySet<string>> = {
  agent_plugin_sdd: new Set(['Health gate runtime MCP-SDD', 'Capacidades de credenciales']),
  'sdd-requirements': new Set(['Persistencia mínima obligatoria de acciones']),
  'sdd-task-plan': new Set(['Persistencia canonica del plan', 'Persistencia mínima obligatoria de acciones']),
  'execute-agent': new Set(['Auditoría de acceso del host']),
};

const SDK_POLICY = `## Contrato de la sesión SDK

El controlador SDD verifica MCP-SDD y PostgreSQL antes de iniciar la sesión, y registra automáticamente los eventos reales de subagentes. No intentes llamar a las tools locales de la extensión VS Code ni afirmes haberlas usado. Utiliza solo las herramientas que la sesión exponga de verdad. Si una herramienta MCP o un acceso al workspace falta, detén la operación afectada e informa el bloqueo; nunca simules persistencia ni evidencia.

Para comprobar la aprobación humana consulta get_spec_context: requirements_approved y requirements_approval son el estado canónico del host. get_artifact_history no contiene esas decisiones humanas. Antes de avanzar desde requisitos, comprueba la aprobación humana del requerimiento versionado emitida por el host. La spec y el plan se verifican y promueven automáticamente según las reglas del backend; no pidas aprobaciones humanas de esas fases ni registres eventos humanos mediante tools de agente. Tras verificar la implementación, solicita la validación final humana del resultado exacto. Usa las herramientas MCP-SDD disponibles para persistir y volver a leer el resultado; la respuesta del modelo no sustituye esa verificación. Conserva únicamente decisiones y referencias sanitizadas. Engram y otros plugins descubiertos son capacidades opcionales: comprueba su disponibilidad antes de usarlos y no inventes accesos ni herencia de tools en subagentes.`;

const ROLE_POLICY: Record<string, string> = {
  agent_plugin_sdd: 'Coordina sdd-requirements, sdd-task-plan, agent-test y execute-agent. Delega solo cuando se cumplan las condiciones de la fase y comprueba el resultado antes de pasar a la siguiente.',
  'sdd-requirements': 'Persiste requisitos y especificaciones con las tools MCP-SDD efectivamente disponibles; verifica la lectura posterior. La aprobación del requerimiento corresponde al host tras una decisión humana. La spec solo puede promoverse tras esa aprobación y comprobaciones automáticas.',
  'sdd-task-plan': 'Persiste el plan y las tareas asociadas a la especificación con las tools MCP-SDD efectivamente disponibles; verifica la lectura posterior. El plan avanza por comprobaciones automáticas, sin aprobación humana adicional.',
  'execute-agent': 'Edita únicamente tareas aprobadas dentro de los roots abiertos. Shell general está bloqueado. Si sdd_execute_check está disponible, úsala solo para los IDs de checks configurados por el host; registra su recibo y su resultado real. El workspace del check es de solo lectura y la ejecución no acredita por sí sola la validación final. No declares pruebas que no se ejecutaron.',
};

export function compileSdkAgentPrompt(name: string, body: string): string {
  const sections = body.split(/(?=^## )/m);
  const excluded = new Set([...COMMON_HOST_SECTIONS, ...(HOST_SECTIONS_BY_AGENT[name] ?? [])]);
  const retained = sections.filter((section) => {
    const heading = /^## ([^\r\n]+)/.exec(section)?.[1]?.trim();
    return !heading || !excluded.has(heading);
  }).join('').trim();
  const prompt = `${retained}\n\n${SDK_POLICY}\n\n${ROLE_POLICY[name] ?? ''}`.trim();
  if (/#(?:mcpRuntimeHealthGate|writeAgentRecord|getAllAgentRecords|prepareCredentialInjection|hostAccessAudit)\b|sdd_host_access_audit\b/i.test(prompt)) {
    throw new Error(`El agente ${name} contiene instrucciones de tools exclusivas de VS Code en su prompt SDK.`);
  }
  return prompt;
}
