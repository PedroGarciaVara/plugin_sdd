import { defineTool, type SessionConfig } from '@github/copilot-sdk';
import { toolsForSddRole } from './sddSessionConfig';
import { bindWorkflowScope, type WorkflowScope } from './workflowScope';
import { decideSddPermission } from './permissionPolicy';
import type { TestArtifactAuthor } from './testArtifactAuthor';

export const TEST_AUTHOR_TOOL = 'sdd_write_test_artifact';
/** A separate session owns only reads and this bound content submission capability. */
export function testAuthorSession(base: SessionConfig, scope: WorkflowScope, workspace: string,
  writer: TestArtifactAuthor, assertCurrent: () => void): SessionConfig {
  const reads = toolsForSddRole('agent-test').filter(tool => tool !== 'mcp-sdd-propose_task_test');
  const allowed = [...reads, TEST_AUTHOR_TOOL];
  const tool = defineTool<{ test_revision_id: string; content: string }>(TEST_AUTHOR_TOOL, {
    description: 'Entrega código Python unittest o un manifest JSON declarativo Playwright HTML según el runner fijado en la revisión. El host elige extensión/ruta; no permite comandos, escribir producto, cambiar catálogo ni declarar resultados.',
    parameters: { type: 'object', additionalProperties: false, required: ['test_revision_id', 'content'],
      properties: { test_revision_id: { type: 'string', format: 'uuid' }, content: { type: 'string', minLength: 1, maxLength: 512000 } } },
    skipPermission: true, defer: 'never',
    handler: async ({ test_revision_id, content }, invocation) => {
      assertCurrent();
      if (invocation.signal?.aborted) throw new Error('Autoría cancelada.');
      return writer.write(test_revision_id, content);
    },
  });
  return bindWorkflowScope({ ...base, agent: 'agent-test', availableTools: allowed,
    systemMessage: { mode: 'append', content: 'Sesión de autoría de pruebas del host: eres agent-test. Entrega solo el contenido mediante sdd_write_test_artifact. El runner lo fija el catálogo y el host elige la extensión y ruta. No propongas comandos, JavaScript ejecutable, mounts ni resultados. No eres coordinador ni implementador. El catálogo ya está fijado; no lo cambies.' },
    customAgents: base.customAgents?.map(agent => ({ ...agent,
      tools: agent.name === 'agent-test' ? allowed : reads,
      ...(agent.name === 'agent-test' ? { prompt: `${agent.prompt}\nEn esta sesión el catálogo ya está fijado. Tienes exclusivamente lectura y sdd_write_test_artifact para autoría. El host decide rutas, runner y ejecución; no modifiques el catálogo ni declares resultados.` } : {}),
    })), tools: [tool],
    mcpServers: Object.fromEntries(Object.entries(base.mcpServers ?? {}).map(([name, server]) => [name,
      { ...server, tools: reads.filter(tool => tool.startsWith(`${name}-`)).map(tool => tool.slice(name.length + 1)) }])),
    hooks: { onPreToolUse: async input => {
      assertCurrent();
      if (!allowed.includes(input.toolName)) return { permissionDecision: 'deny', permissionDecisionReason: 'La autoría no permite shell, edición de producto, delegación ni escrituras MCP.' };
      return undefined;
    } },
    onPermissionRequest: request => request.kind === 'write'
      ? { kind: 'reject', feedback: 'Entrega contenido mediante sdd_write_test_artifact.' }
      : decideSddPermission(request, [workspace]),
  }, scope);
}
