import type { CustomAgentConfig } from '@github/copilot-sdk';

/** Use the same packaged role, narrowing status/check ownership to the host. */
export function scheduledTaskAgents(agents: readonly CustomAgentConfig[]): CustomAgentConfig[] {
  return agents.map(agent => agent.name !== 'execute-agent' ? agent : ({
    ...agent,
    tools: agent.tools?.filter(tool => !['mcp-sdd-update_task_status', 'mcp-sdd-create_archive_record', 'sdd_execute_check'].includes(tool)),
    prompt: agent.prompt.split('## Contrato de una tarea delegada')[0] + `
## Modo scheduler del host

La tarea ya está reservada e in_progress. El host mantiene la reserva, ejecuta
los checks y persiste done o blocked. No llames update_task_status,
sdd_execute_check ni create_archive_record. Relee get_task_context y el plan;
edita únicamente el encargo. Devuelve exclusivamente JSON con status
implemented o blocked, task_id y summary. Usa implemented solo al completar el
encargo: el host comprobará los tests después. No elijas otra tarea.
`,
  }));
}
