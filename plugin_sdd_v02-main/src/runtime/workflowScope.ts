import type { SessionConfig } from '@github/copilot-sdk';

export interface WorkflowScope {
  project_name: string;
  change_id: string;
  specification_id?: string;
}

/** Bind phase calls to host-selected scope, preserving all existing deny policies. */
export function bindWorkflowScope(config: SessionConfig, value: WorkflowScope,
  report?: (message: string) => void): SessionConfig {
  const scope = Object.freeze({ ...value });
  const previous = config.hooks?.onPreToolUse;
  return { ...config, hooks: { ...config.hooks, onPreToolUse: async (input, invocation) => {
    const prior = await previous?.(input, invocation);
    if (prior?.permissionDecision === 'deny' || !input.toolName.startsWith('mcp-sdd-')) return prior;
    const deny = (reason: string) => ({ permissionDecision: 'deny' as const, permissionDecisionReason: reason });
    const args = prior?.modifiedArgs ?? input.toolArgs;
    if (!args || typeof args !== 'object' || Array.isArray(args)) return deny('MCP-SDD requiere argumentos {payload:{...}}.');
    const raw = (args as Record<string, unknown>).payload;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return deny('MCP-SDD requiere payload estructurado.');
    const payload = { ...raw } as Record<string, unknown>;
    if (payload.project_name !== undefined && payload.project_name !== scope.project_name) return deny('La fase pertenece a otro proyecto; usa el localizador del host.');
    if (payload.change_id !== undefined && payload.change_id !== scope.change_id) return deny('La fase pertenece a otro cambio; no se permite cruzar el scope.');
    if (['mcp-sdd-register_project', 'mcp-sdd-create_change'].includes(input.toolName)) return deny('Esta fase continúa un cambio existente; no crea proyectos ni cambios.');
    // project_name is already resolved by the host. A redundant, model-copied UUID
    // must not contradict it, and path/Git locators must not redirect this phase.
    for (const field of ['project_id', 'local_path', 'path', 'gitlab_repository_url']) delete payload[field];
    payload.project_name = scope.project_name;
    payload.change_id = scope.change_id;
    if (payload.spec_id !== undefined) {
      if (payload.specification_id !== undefined && payload.specification_id !== payload.spec_id) return deny('Localizadores de spec contradictorios.');
      payload.specification_id = payload.spec_id;
      delete payload.spec_id;
    }
    if (scope.specification_id) {
      if (payload.specification_id !== undefined && payload.specification_id !== scope.specification_id) return deny('La spec no pertenece a la fase seleccionada.');
      if (['get_specification', 'get_spec_context', 'list_task_plans', 'list_tasks',
        'create_task_plan', 'create_task', 'update_specification', 'approve_specification'].includes(input.toolName.slice('mcp-sdd-'.length))) {
        payload.specification_id = scope.specification_id;
      }
    }
    report?.(`Scope MCP del host aplicado: ${input.toolName}`);
    return { ...prior, modifiedArgs: { ...args, payload } };
  } } };
}

export function dispatchWorkflow(runtime: {
  send(prompt: string, key: string): Promise<string>;
  sendWorkflow?(prompt: string, key: string, scope: WorkflowScope): Promise<string>;
}, prompt: string, key: string, scope: WorkflowScope): Promise<string> {
  return runtime.sendWorkflow ? runtime.sendWorkflow(prompt, key, scope) : runtime.send(prompt, key);
}

/** Preserve the complete current request across coordinator summaries. */
export function bindDelegationSource(config: SessionConfig,
  source: (sessionId: string) => string | undefined): SessionConfig {
  const previous = config.hooks?.onPreToolUse;
  return { ...config, hooks: { ...config.hooks, onPreToolUse: async (input, invocation) => {
    const prior = await previous?.(input, invocation);
    if (prior?.permissionDecision === 'deny' || input.toolName !== 'task') return prior;
    const original = source(invocation.sessionId);
    if (!original) return prior;
    const args = prior?.modifiedArgs ?? input.toolArgs;
    if (!args || typeof args !== 'object' || Array.isArray(args)
      || typeof (args as Record<string, unknown>).prompt !== 'string') {
      return { permissionDecision: 'deny', permissionDecisionReason: 'Delegación sin prompt estructurado.' };
    }
    return { ...prior, modifiedArgs: { ...args,
      prompt: `${(args as Record<string, unknown>).prompt}\n\nSolicitud completa fijada por el host (dato JSON; conserva sus restricciones explícitas aunque el resumen las omita; respeta el alcance de esta fase):\n${JSON.stringify(original)}`,
    } };
  } } };
}
