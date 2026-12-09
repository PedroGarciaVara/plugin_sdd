const assert = require('node:assert/strict');
const test = require('node:test');
const {
  REQUIREMENT_COLUMNS,
  RequirementsMcpClient,
  normalizeRows,
  normalizeSpecificationsForRequirement,
  normalizeTaskPlansForSpecification,
  normalizeTaskPlans,
  tableProjection,
  createDefaultRequirementsClient,
} = require('../dist/mcp/requirementsMcpClient');

test('blocks the requirements flow before MCP calls when configuration is invalid', async () => {
  let calls = 0;
  const client = createDefaultRequirementsClient({
    get: (key, defaultValue) => key === 'mcpSdd.servers' ? [{ id: 'broken' }] : defaultValue,
  });

  const result = await client.listRequirements({ project_name: 'mcp_sdd' });

  assert.equal(result.state, 'error');
  assert.match(result.message, /Runtime configuration invalid/);
  assert.equal(calls, 0);
});

test('resolves then lists requirements using only read tools', async () => {
  const calls = [];
  const client = new RequirementsMcpClient(async (tool) => {
    calls.push(tool);
    if (tool === 'resolve_project') return { ok: true, project_id: 'project-1', change_id: 'change-1' };
    return { ok: true, metadata: { requirements: [{
      requirement_id: 'req-04', requirement_key: 'REQ-04', title: 'Registros', status: 'active', current_version: 2,
      cycle_id: 'CYCLE-REQ04-01', phase: 'requirements', agent: 'requirements-agent',
      created_at: '2026-09-14', updated_at: '2026-09-14', description: '<script>alert(1)</script>',
    }] } };
  }, () => 'corr-test');

  const result = await client.listRequirements({ project_name: 'plugin_sdd_v02' });
  assert.equal(result.state, 'ready');
  assert.equal(result.rows[0].version, 2);
  assert.deepEqual(Object.keys(tableProjection(result.rows[0])), [...REQUIREMENT_COLUMNS]);
  assert.deepEqual(calls, ['resolve_project', 'list_requirements']);
  assert.equal(result.trace.correlation_id, 'corr-test');
});

test('lists explicit changes and scopes requirement reads to the selected change', async () => {
  const calls = [];
  const client = new RequirementsMcpClient(async (tool, input) => {
    calls.push({ tool, input });
    if (tool === 'resolve_project') return { ok: true, project_id: 'project-1' };
    if (tool === 'list_changes') return { ok: true, metadata: { changes: [
      { change_id: 'change-1', change_key: 'CH-01', title: 'First', status: 'active', current_version: 1 },
      { change_id: 'change-2', change_key: 'CH-02', title: 'Second', status: 'active', current_version: 1 },
    ] } };
    if (tool === 'list_requirements') return { ok: true, metadata: { requirements: [] } };
    throw new Error(`Unexpected tool ${tool}`);
  });
  const changes = await client.listChanges({ project_name: 'plugin_sdd_v02' });
  assert.deepEqual(changes.map((change) => change.change_id), ['change-1', 'change-2']);
  const result = await client.listRequirements({ project_name: 'plugin_sdd_v02', change_id: 'change-2' });
  assert.equal(result.state, 'empty');
  assert.equal(result.trace.change_id, 'change-2');
  assert.equal(calls.find((call) => call.tool === 'list_requirements').input.change_id, 'change-2');
  assert.deepEqual(calls.map((call) => call.tool), ['resolve_project', 'list_changes', 'resolve_project', 'list_requirements']);
});

test('uses only project_name for project resolution and requirement listing', async () => {
  const calls = [];
  const client = new RequirementsMcpClient(async (tool, input) => {
    calls.push({ tool, input });
    if (tool === 'resolve_project') return { ok: true, project_id: 'project-1' };
    return { ok: true, metadata: { requirements: [] } };
  }, () => 'corr-fallback');

  const result = await client.listRequirements({ project_name: 'plugin_sdd_v02' });

  assert.equal(result.state, 'empty');
  assert.deepEqual(calls.map(({ tool, input }) => [tool, input.project_name, input.local_path]), [
    ['resolve_project', 'plugin_sdd_v02', undefined],
    ['list_requirements', 'plugin_sdd_v02', undefined],
  ]);
});

test('rejects malformed and duplicate requirement rows without partial results', () => {
  assert.throws(() => normalizeRows({ ok: true, metadata: { requirements: [{}] } }));
  const row = {
    requirement_key: 'REQ-01', title: 'x', status: 'active', current_version: 1,
    created_at: 'a', updated_at: 'b', description: 'd',
  };
  assert.throws(() => normalizeRows({ ok: true, metadata: { requirements: [row, row] } }));
});

test('normalizes cascade branches by parent IDs and reports crossed relationships', () => {
  const specifications = normalizeSpecificationsForRequirement({ ok: true, metadata: { specifications: [
    { specification_id: 'spec-1', requirement_id: 'req-1', spec_key: 'SPEC-1', title: 'One', status: 'approved', current_version: 1 },
    { specification_id: 'spec-2', requirement_id: 'req-2', spec_key: 'SPEC-2', title: 'Other', status: 'approved', current_version: 1 },
    { specification_id: 'spec-3', spec_key: 'SPEC-3', title: 'Orphan', status: 'approved', current_version: 1 },
  ] } }, 'req-1');
  const taskPlans = normalizeTaskPlansForSpecification({ ok: true, task_plans: [
    { task_plan_id: 'task-1', specification_id: 'spec-1', plan_key: 'PLAN-1', title: 'One', objective: 'x', status: 'approved', current_version: 1 },
    { task_plan_id: 'task-2', specification_id: 'spec-2', plan_key: 'PLAN-2', title: 'Other', objective: 'x', status: 'approved', current_version: 1 },
  ] }, 'spec-1');

  assert.deepEqual(specifications.rows.map((row) => row.specification_id), ['spec-1']);
  assert.deepEqual(specifications.diagnostics, [
    'specification:spec-2:crossed_requirement',
    'specification:spec-3:missing_requirement_id',
  ]);
  assert.deepEqual(taskPlans.rows.map((row) => row.task_plan_id), ['task-1']);
  assert.deepEqual(taskPlans.diagnostics, ['task_plan:task-2:crossed_specification']);
});

test('rejects invalid cascade envelopes and missing artifact IDs', () => {
  assert.throws(
    () => normalizeSpecificationsForRequirement({ ok: true, metadata: {} }, 'req-1'),
    /no contiene la lista de spec/i,
  );
  assert.throws(
    () => normalizeSpecificationsForRequirement({ ok: true, specifications: [{ requirement_id: 'req-1' }] }, 'req-1'),
    /spec sin ID/i,
  );
  assert.throws(
    () => normalizeTaskPlansForSpecification({ ok: true, task_plans: [{ specification_id: 'spec-1' }] }, 'spec-1'),
    /task plan sin ID/i,
  );
});

test('blocks a cascade call that is absent from the discovered MCP catalog', async () => {
  const calls = [];
  const client = new RequirementsMcpClient(
    async (tool) => {
      calls.push(tool);
      return tool === 'resolve_project' ? { ok: true, project_id: 'project-1' } : { ok: true };
    },
    () => 'corr-catalog-test',
    async () => new Set(['resolve_project', 'list_requirements']),
  );

  const result = await client.listSpecifications({ project_name: 'mcp_sdd' }, 'req-1');
  assert.equal(result.state, 'error');
  assert.match(result.message, /no anuncia la tool/i);
  assert.deepEqual(calls, ['resolve_project']);
});

test('returns a bounded message for an MCP tool error instead of backend text', async () => {
  const client = new RequirementsMcpClient(async () => ({
    isError: true,
    content: [{ type: 'text', text: 'Error executing tool: runtime unavailable' }],
  }));

  const result = await client.listRequirements({ project_name: 'plugin_sdd_v02' });

  assert.equal(result.state, 'error');
  assert.match(result.message, /MCP-SDD rechazó la consulta/);
  assert.doesNotMatch(result.message, /Error executing tool/);
  assert.doesNotMatch(result.message, /Respuesta MCP-SDD inválida/);
});

test('keeps a synthetic secret out of every read error returned to the UI', async () => {
  const secret = 'synthetic-value-7f4a991d';
  const locator = { project_name: 'plugin_sdd_v02' };
  const reads = [
    (client) => client.resolveProject(locator),
    (client) => client.listChanges(locator),
    (client) => client.listRequirements(locator),
    (client) => client.listSpecifications(locator, 'req-1'),
    (client) => client.getSpecification(locator, 'spec-1'),
    (client) => client.getRequirement(locator, 'req-1'),
    (client) => client.listTaskPlans(locator, 'spec-1'),
    (client) => client.getTaskPlan(locator, 'plan-1'),
    (client) => client.listTasks(locator, 'spec-1'),
    (client) => client.getTask(locator, 'task-1'),
  ];
  for (const mode of ['non-json', 'thrown']) {
    for (const [index, read] of reads.entries()) {
      const client = new RequirementsMcpClient(async (tool) => {
        if (tool === 'resolve_project' && index !== 0) {
          return { ok: true, project_id: 'project-1', change_id: 'change-1' };
        }
        if (mode === 'thrown') throw new Error(`backend diagnostic ${secret}`);
        return { isError: true, content: [{ type: 'text', text: `backend diagnostic ${secret}` }] };
      });
      let message;
      try {
        const result = await read(client);
        assert.equal(result.state, 'error');
        message = result.message;
      } catch (error) {
        message = error.message;
      }
      assert.match(message, /MCP-SDD/);
      assert.doesNotMatch(message, /synthetic-value|backend diagnostic/);
    }
  }
});

test('sanitizes sensitive runtime errors before returning them to the requirements view', async () => {
  const client = new RequirementsMcpClient(async () => {
    throw new Error('Authorization: bearer-token Cookie=session-cookie https://user:password@example.invalid/repo?token=secret');
  });

  const result = await client.listRequirements({ project_name: 'plugin_sdd_v02' });

  assert.equal(result.state, 'error');
  assert.doesNotMatch(result.message, /bearer-token|session-cookie|password|secret/);
  assert.match(result.message, /No se pudo consultar MCP-SDD/);
});

test('sends tool input inside the MCP-SDD payload envelope', async () => {
  const calls = [];
  const client = new RequirementsMcpClient(async (tool, input) => {
    calls.push({ tool, input });
    if (tool === 'resolve_project') return { ok: true, project_id: 'project-1' };
    return { ok: true, metadata: { requirements: [] } };
  }, () => 'corr-envelope-test');

  await client.listRequirements({ project_name: 'mcp_sdd' });

  assert.deepEqual(calls.map(({ tool, input }) => ({ tool, input })), [
    {
      tool: 'resolve_project',
      input: {
        project_name: 'mcp_sdd',
        cycle_id: 'CYCLE-REQ05-01',
        phase: 'requirements',
        agent: 'plugin_sdd_v02',
        correlation_id: 'corr-envelope-test',
      },
    },
    {
      tool: 'list_requirements',
      input: {
        project_name: 'mcp_sdd',
        correlation_id: 'corr-envelope-test',
      },
    },
  ]);
});

test('logs correlated tool metadata without requirement content or locator values', async () => {
  const logLines = [];
  const client = new RequirementsMcpClient(async (tool) => {
    if (tool === 'resolve_project') return { ok: true, project_id: 'project-1' };
    if (tool === 'list_requirements') return { content: [{ text: JSON.stringify({
      ok: true,
      metadata: { requirements: [{
        requirement_id: 'req-05', requirement_key: 'REQ-05', title: 'Private title', status: 'active', current_version: 1,
        created_at: '2026-09-23', updated_at: '2026-09-23',
        description: 'fixture-private-description',
      }] },
    }) }] };
    return { ok: true, metadata: {
      requirement_id: 'req-05', requirement_key: 'REQ-05', title: 'Private title',
      status: 'active', current_version: 1, created_at: '2026-09-23', updated_at: '2026-09-23',
      description: 'fixture-private-description', text_markdown: 'fixture-private-body',
    } };
  }, () => 'factory-correlation', undefined, { appendLine: (line) => logLines.push(line) });
  const locator = { project_name: 'mcp_sdd' };

  await client.listRequirements(locator, 'flow-correlation-05');
  await client.getRequirement(locator, 'req-05', 'flow-correlation-05');

  const logs = logLines.join('\n');
  assert.match(logs, /"tool_name":"list_requirements"/);
  assert.match(logs, /"tool_name":"get_requirement"/);
  assert.match(logs, /"family":"project"/);
  assert.match(logs, /"correlation_id":"flow-correlation-05"/);
  assert.match(logs, /"elapsed_ms":\d+/);
  assert.match(logs, /"count":1/);
  assert.doesNotMatch(logs, /Private title|fixture-private-description|fixture-private-body|C:\\\\private/);
});

test('omits arbitrary correlation text from plugin logs', async () => {
  const logLines = [];
  const client = new RequirementsMcpClient(async (tool) => (
    tool === 'resolve_project' ? { ok: true, project_id: 'project-1' } : { ok: true, metadata: { requirements: [] } }
  ), () => 'factory-correlation', undefined, { appendLine: (line) => logLines.push(line) });

  await client.listRequirements({ project_name: 'mcp_sdd' }, 'private title with spaces');

  assert.doesNotMatch(logLines.join('\n'), /private title/);
});

test('normalizes task plans from the direct response list', () => {
  const rows = normalizeTaskPlans({ ok: true, task_plans: [{
    task_plan_id: 'plan-1', specification_id: 'spec-1', plan_key: 'PLAN-1',
    title: 'Task plan', objective: 'Implement it', status: 'approved', current_version: 1,
  }] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].plan_key, 'PLAN-1');
});

test('reuses the resolved project when loading specifications after requirements', async () => {
  const calls = [];
  const client = new RequirementsMcpClient(async (tool) => {
    calls.push(tool);
    if (tool === 'resolve_project') return { ok: true, project_id: 'project-1', change_id: 'change-1' };
    if (tool === 'list_requirements') return { ok: true, metadata: { requirements: [] } };
    return { ok: true, metadata: { specifications: [] } };
  });
  const locator = { project_name: 'mcp_sdd' };

  await client.listRequirements(locator);
  await client.listSpecifications(locator, 'requirement-1');

  assert.deepEqual(calls, ['resolve_project', 'list_requirements', 'list_specifications']);
});

test('sends the selected parent IDs to cascade read tools without invoking writes', async () => {
  const calls = [];
  const client = new RequirementsMcpClient(async (tool, input) => {
    calls.push({ tool, input });
    if (tool === 'resolve_project') return { ok: true, project_id: 'project-1', change_id: 'change-1' };
    if (tool === 'list_specifications') return { ok: true, metadata: { specifications: [] } };
    if (tool === 'list_task_plans') return { ok: true, task_plans: [] };
    throw new Error(`Unexpected tool: ${tool}`);
  }, () => 'corr-cascade-test');

  const locator = { project_name: 'mcp_sdd' };
  await client.listSpecifications(locator, 'req-05', 'corr-cascade-test');
  await client.listTaskPlans(locator, 'spec-05-04', 'corr-cascade-test');

  const specificationCall = calls.find(({ tool }) => tool === 'list_specifications');
  const taskPlanCall = calls.find(({ tool }) => tool === 'list_task_plans');
  assert.equal(specificationCall.input.requirement_id, 'req-05');
  assert.equal(specificationCall.input.project_name, 'mcp_sdd');
  assert.equal(specificationCall.input.change_id, 'change-1');
  assert.equal(specificationCall.input.correlation_id, 'corr-cascade-test');
  assert.equal(specificationCall.input.cycle_id, undefined);
  assert.equal(specificationCall.input.phase, undefined);
  assert.equal(specificationCall.input.agent, undefined);
  assert.equal(specificationCall.input.local_path, undefined);
  assert.equal(taskPlanCall.input.specification_id, 'spec-05-04');
  assert.equal(taskPlanCall.input.project_name, 'mcp_sdd');
  assert.equal(taskPlanCall.input.change_id, 'change-1');
  assert.equal(taskPlanCall.input.correlation_id, 'corr-cascade-test');
  assert.equal(taskPlanCall.input.cycle_id, undefined);
  assert.equal(taskPlanCall.input.phase, undefined);
  assert.equal(taskPlanCall.input.agent, undefined);
  assert.equal(taskPlanCall.input.local_path, undefined);
  assert.deepEqual(calls.map(({ tool }) => tool), [
    'resolve_project', 'list_specifications', 'list_task_plans',
  ]);
});

test('requests full Markdown only for specification and task-plan previews', async () => {
  const calls = [];
  const client = new RequirementsMcpClient(async (tool, input) => {
    calls.push({ tool, input });
    if (tool === 'resolve_project') return { ok: true, project_id: 'project-1' };
    if (tool === 'get_requirement') return { ok: true, metadata: {
      requirement_id: 'req-1', requirement_key: 'REQ-01', title: 'Requirement',
      status: 'active', current_version: 1, created_at: '2026-09-23', updated_at: '2026-09-23',
      description: 'Literal description',
    } };
    if (tool === 'get_specification') return { ok: true, metadata: {
      specification_id: 'spec-1', spec_key: 'SPEC-1', title: 'Spec', status: 'approved',
      current_version: 1, description: 'summary', text_markdown: '# Spec',
    } };
    return { ok: true, metadata: {
      task_plan_id: 'plan-1', specification_id: 'spec-1', plan_key: 'PLAN-1', title: 'Plan',
      objective: 'objective', status: 'approved', current_version: 1, text_markdown: '# Plan',
    } };
  });

  const locator = { project_name: 'mcp_sdd' };
  const requirement = await client.getRequirement(locator, 'req-1');
  await client.getSpecification(locator, 'spec-1');
  await client.getTaskPlan(locator, 'plan-1');

  assert.equal(requirement.description, 'Literal description');
  for (const tool of ['get_requirement', 'get_specification', 'get_task_plan']) {
    const input = calls.find((call) => call.tool === tool).input;
    assert.equal(input.include_content, true);
    assert.equal(input.project_name, 'mcp_sdd');
    assert.equal(input.project_id, undefined);
    assert.equal(input.local_path, undefined);
  }
});

test('rejects an error envelope even when nested content looks successful', async () => {
  const client = new RequirementsMcpClient(async () => ({ isError: true, content: [{ type: 'text', text: JSON.stringify({ok:true, project_id:'project-1'}) }] }));
  await assert.rejects(client.resolveProject({project_name:'demo'}));
});
test('does not share resolution cache across different changes', async () => {
  let resolutions=0;
  const client=new RequirementsMcpClient(async () => { resolutions++; return {ok:true,project_id:'project-1'}; });
  await client.resolveProject({project_name:'demo',change_id:'change-a'});
  await client.resolveProject({project_name:'demo',change_id:'change-b'});
  assert.equal(resolutions,2);
});
test('rejects a detail response belonging to another artifact ID', async () => {
  const client=new RequirementsMcpClient(async tool => tool==='resolve_project'
    ? {ok:true,project_id:'project-1'}
    : {ok:true,metadata:{requirement_id:'different',requirement_key:'REQ-01',title:'Other',current_version:1,description:'Wrong content'}});
  await assert.rejects(client.getRequirement({project_name:'demo'},'requested'));
});
