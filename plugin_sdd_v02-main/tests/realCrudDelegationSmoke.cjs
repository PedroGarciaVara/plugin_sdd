// Opt-in live test: use only a disposable PostgreSQL DB and a fixture from crudDelegationFixture.py.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { CopilotClient } = require('@github/copilot-sdk');
const {
  buildSessionPaths, buildSddSessionConfig, environmentForAgentRuntime, loadSddAgents,
} = require('../dist/runtime/sddSessionConfig');

const extension = path.resolve(__dirname, '..');
const backend = path.resolve(extension, '../../mcp_sdd');
const python = path.join(backend, '.venv', 'bin', 'python');
const fixturePath = process.argv[2];
const evidencePath = process.env.SDD_CRUD_EVIDENCE_PATH || '/tmp/plugin_sdd_crud_sdk_20261001.json';
const url = process.env.MCP_SDD_TEST_DATABASE_URL;
if (!url || !/\/mcp_sdd_test_[a-z0-9_]+$/i.test(url) || !fixturePath) {
  throw new Error('Use MCP_SDD_TEST_DATABASE_URL for a disposable mcp_sdd_test_* DB and pass a fixture JSON path.');
}
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
if (fixture.workspace !== extension) throw new Error('Fixture workspace does not match the extension root.');
let previousEvidence;
if (fs.existsSync(evidencePath)) {
  try {
    const candidate = JSON.parse(fs.readFileSync(evidencePath, 'utf8'));
    if (candidate.fixture?.project_id === fixture.project_id) previousEvidence = candidate;
  } catch { /* An incomplete prior evidence file cannot be reused. */ }
}

function fixtureAction(action) {
  const output = execFileSync(python, [path.join(__dirname, 'crudDelegationFixture.py'), action, fixturePath], {
    cwd: extension, encoding: 'utf8', timeout: 20000,
    env: {
      ...process.env,
      MCP_SDD_TEST_DATABASE_URL: url,
      PYTHONPATH: path.join(backend, 'src'),
    },
  });
  return JSON.parse(output);
}

function assert(condition, message) { if (!condition) throw new Error(message); }
const events = [...(previousEvidence?.events ?? [])];
const stages = [...(previousEvidence?.stages ?? []).filter(item => item.completed && item.recovered)];
const isolatedSessions = process.env.SDD_CRUD_ISOLATED_SESSIONS === '1';
const sessionIds = [...(previousEvidence?.sessionIds ?? [])];
let stage = 'setup';
let client;
let session;
let sessionId;
let config;

async function openSession() {
  session = await client.createSession(config);
  sessionId = session.sessionId;
  sessionIds.push(sessionId);
  await session.rpc.tools.initializeAndValidate();
  session.on(event => {
    if (!event.type.startsWith('subagent.') && !event.type.startsWith('tool.execution_')) return;
    let resultOk;
    let errorCode;
    if (event.type === 'tool.execution_complete' && typeof event.data.result?.content === 'string') {
      try {
        const payload = JSON.parse(event.data.result.content.split('\n\n')[0]);
        resultOk = payload.ok;
        errorCode = payload.error_code;
      } catch { /* Non-MCP tool result. */ }
    }
    events.push({ sessionId, stage, type: event.type, agent: event.data.agentName,
      agentId: event.agentId, tool: event.data.toolName ?? event.data.name,
      callId: event.data.toolCallId, success: event.data.success, resultOk, errorCode,
      result: event.type === 'tool.execution_complete'
        ? JSON.stringify(event.data.result ?? event.data.error ?? '').slice(0, 1500) : undefined });
  });
}

async function closeSession() {
  if (!session) return;
  await session.disconnect().catch(() => undefined);
  await client.deleteSession(sessionId).catch(() => undefined);
  session = undefined;
  sessionId = undefined;
}

async function send(prompt, agentName, requiredTool) {
  stage = agentName + ':' + stages.length;
  process.stdout.write(`CRUD_STAGE_START ${stage}\n`);
  if (isolatedSessions) await openSession();
  try {
  const start = events.length;
  const response = await session.sendAndWait({ prompt }, 180000);
  const observed = events.slice(start);
  const children = observed.filter(item => item.type === 'subagent.started' && item.agent === agentName);
  const tool = observed.find(item => item.type === 'tool.execution_start'
    && children.some(child => child.agentId === item.agentId) && item.tool === requiredTool
    && observed.some(done => done.type === 'tool.execution_complete'
      && done.agentId === item.agentId && done.callId === item.callId
      && done.success && done.resultOk === true));
  const child = children.find(item => item.agentId === tool?.agentId);
  const complete = observed.find(item => item.type === 'tool.execution_complete'
    && item.agentId === child?.agentId && item.callId === tool?.callId
    && item.success && item.resultOk === true);
  const recoveryTool = {
    'mcp-sdd-create_requirement': 'mcp-sdd-get_requirement',
    'mcp-sdd-update_specification': 'mcp-sdd-get_specification',
    'mcp-sdd-create_specification': 'mcp-sdd-get_specification',
    'mcp-sdd-create_task': 'mcp-sdd-get_task',
    'mcp-sdd-delete_requirement': 'mcp-sdd-list_requirements',
    'mcp-sdd-delete_specification': 'mcp-sdd-list_specifications',
    'mcp-sdd-delete_task': 'mcp-sdd-list_tasks',
  }[requiredTool];
  const afterWrite = observed.slice(complete ? observed.indexOf(complete) + 1 : 0);
  const recovered = afterWrite.some(item => item.type === 'tool.execution_start'
    && item.tool === recoveryTool && children.some(agent => agent.agentId === item.agentId)
    && afterWrite.some(done => done.type === 'tool.execution_complete'
      && done.agentId === item.agentId && done.callId === item.callId
      && done.success && done.resultOk === true));
  const record = { stage, sessionId, agentName, agentId: child?.agentId, requiredTool,
    called: Boolean(tool), completed: Boolean(complete), recoveryTool, recovered,
    response: response?.data.content?.slice(0, 1200) ?? '' };
  stages.push(record);
  assert(child && tool && complete && recovered,
    `${stage}: delegated agent did not complete ${requiredTool} and ${recoveryTool}; response=${record.response}`);
  process.stdout.write(`CRUD_STAGE_TOOL_OBSERVED ${stage} ${requiredTool}\n`);
  return fixtureAction('inspect');
  } finally {
    if (isolatedSessions) await closeSession();
  }
}

async function main() {
  const agents = loadSddAgents(extension);
  config = buildSddSessionConfig(buildSessionPaths(extension, [extension], [], []), {
    repoPath: backend, pythonCommand: python, moduleName: 'mcp_sdd.server',
    additionalArgs: [], healthTimeoutMs: 15000,
  }, agents);
  config.onPermissionRequest = async request => {
    const readPath = request.kind === 'read' && typeof request.path === 'string'
      ? path.resolve(extension, request.path) : undefined;
    const permitted = request.kind === 'mcp' && request.serverName === 'mcp-sdd'
      || request.kind === 'read' && (readPath === extension || readPath?.startsWith(extension + path.sep));
    return { kind: permitted ? 'approve-once' : 'reject' };
  };
  client = new CopilotClient({ mode: 'copilot-cli', workingDirectory: extension,
    env: environmentForAgentRuntime({ ...process.env, DATABASE_URL: url }) });
  try {
    await client.start();
    if (!isolatedSessions) await openSession();
    const reqKey = `REQ-${fixture.suffix}`;
    let snapshot = fixtureAction('inspect');
    if (snapshot.requirements.length === 0) snapshot = await send(
      `Prueba SDD en PostgreSQL descartable. Delega SOLO en sdd-requirements. `
      + `Proyecto ${fixture.project_name}, change_id ${fixture.change_id}. `
      + `Crea con MCP-SDD un requerimiento clave ${reqKey}, título "Repositorio CRUD SDD", `
      + `descripción "Un requerimiento con dos specs y seis tareas persistentes" `
      + `e idempotency_key="crud-req-${fixture.suffix}". `
      + `Después modifica SOLO el título a "Repositorio CRUD SDD editado" usando expected_version; `
      + `usa idempotency_key="crud-req-edit-${fixture.suffix}" en la actualización. `
      + `recupera el registro real con get_requirement. No crees specs todavía, no edites archivos `
      + `y no intentes aprobar requerimientos desde una tool.`,
      'sdd-requirements', 'mcp-sdd-create_requirement',
    );
    assert(snapshot.requirements.length === 1, 'Requirement agent did not persist exactly one requirement.');
    assert(snapshot.requirements[0].title === 'Repositorio CRUD SDD editado',
      'Requirement agent did not persist the edited title.');
    const recordedApproval = snapshot.traces.human_events.find(item =>
      item.tool === 'host.approve_requirements'
      && item.artifact_versions?.[snapshot.requirements[0].id] === snapshot.requirements[0].version);
    const approval = recordedApproval
      ? { requirement_id: snapshot.requirements[0].id,
        requirement_version: snapshot.requirements[0].version, reused: true }
      : fixtureAction('approve');
    assert(approval.requirement_id === snapshot.requirements[0].id, 'Synthetic approval used another requirement.');

    for (const number of [1, 2]) {
      const specKey = `SPEC-${fixture.suffix}-${number}`;
      const existingSpec = snapshot.specifications.find(item => item.key === specKey);
      const expectedBody = `Contenido original ${number}`;
      if (existingSpec?.status === 'approved' && existingSpec.title === `Spec ${number} editada`
        && existingSpec.body?.includes(expectedBody)) continue;
      if (existingSpec) {
        snapshot = await send(
          `Delega SOLO en sdd-requirements. Corrige la spec existente ${existingSpec.id} `
          + `del proyecto ${fixture.project_name}, change_id ${fixture.change_id}. `
          + `Usa get_specification con specification_id exacto, luego update_specification `
          + `con expected_version actual para escribir text_markdown="# ${specKey}\\n\\n${expectedBody}". `
          + `Conserva título "Spec ${number} editada", vínculo al requerimiento y estado aprobado. `
          + `idempotency_key="crud-spec-body-fix-${fixture.suffix}-${number}". `
          + `Vuelve a leer con get_specification y comprueba que text_markdown no esté vacío. `
          + `No edites archivos.`,
          'sdd-requirements', 'mcp-sdd-update_specification',
        );
      } else {
        snapshot = await send(
        `En la misma base descartable, delega SOLO en sdd-requirements. `
        + `Proyecto ${fixture.project_name}, change_id ${fixture.change_id}; el requerimiento `
        + `${approval.requirement_id} ya tiene aprobación de prueba. `
        + `Primero llama get_spec_context para este cambio: su campo `
        + `metadata.requirements_approved=true confirma la aprobación vigente; `
        + `get_artifact_history no contiene eventos humanos. `
        + `Crea exactamente una spec con el campo literal spec_key="${specKey}" `
        + `y requirement_ids=["${approval.requirement_id}"] enlazada a ese requerimiento, `
        + `título "Spec ${number}", text_markdown "# ${specKey}\\n\\nContenido original ${number}". `
        + `Usa idempotency_key="crud-spec-${fixture.suffix}-${number}" al crear. `
        + `Actualiza SOLO su título a "Spec ${number} editada" con expected_version e `
        + `idempotency_key="crud-spec-edit-${fixture.suffix}-${number}"; `
        + `recupérala y usa approve_specification como promoción automática con `
        + `idempotency_key="crud-spec-approve-${fixture.suffix}-${number}". `
        + `Antes de aprobar, get_specification debe devolver text_markdown no vacío; `
        + `si falta, corrígelo con update_specification y expected_version. `
        + `No solicites aprobación humana ni edites archivos.`,
        'sdd-requirements', 'mcp-sdd-create_specification',
        );
      }
      const spec = snapshot.specifications.find(item => item.key === specKey);
      assert(spec?.title === `Spec ${number} editada` && spec.status === 'approved',
        `Spec ${number} was not edited, retrieved and auto-approved.`);
      assert(spec.body.includes(expectedBody), `Spec ${number} lost its Markdown content.`);
    }
    assert(snapshot.specifications.length === 2, 'Expected two persisted specifications.');

    for (const number of [1, 2]) {
      const spec = snapshot.specifications.find(item => item.key === `SPEC-${fixture.suffix}-${number}`);
      if (snapshot.tasks.filter(item => item.specification_id === spec.id).length === 3) continue;
      const existingPlan = snapshot.plans.find(item => item.specification_id === spec.id);
      snapshot = await send(
        `Delega SOLO en sdd-task-plan para el proyecto ${fixture.project_name}, `
        + `change_id ${fixture.change_id}, spec aprobada ${spec.id}. `
        + `Al consultar get_specification usa el campo EXACTO specification_id="${spec.id}" `
        + `(no spec_id). Incluye project_name y change_id. `
        + (existingPlan
          ? `Ya existe el plan aprobado ${existingPlan.id}; reutilízalo, no lo dupliques. `
          : `Crea un task plan llamando create_task_plan con el campo EXACTO `
            + `plan_key="PLAN-${fixture.suffix}-${number}", `
            + `specification_id="${spec.id}", title="Plan ${number}", `
            + `objective="Tres tareas para la spec ${number}" e `
            + `idempotency_key="crud-plan-${fixture.suffix}-${number}". `
            + `Usa el task_plan_id UUID y current_version de la respuesta real para `
            + `get_task_plan y approve_task_plan, con `
            + `idempotency_key="crud-plan-approve-${fixture.suffix}-${number}". `)
        + `Crea exactamente tres tareas con el campo exacto task_key `
        + `TASK-${fixture.suffix}-${number}-1, -2 y -3. Cada una debe tener title, objective, `
        + `input_artifacts, expected_outputs, acceptance_checks y traceability no vacíos. `
        + `Usa idempotency_key distinto y explícito en cada escritura: `
        + `crud-plan-${fixture.suffix}-${number}, crud-plan-approve-${fixture.suffix}-${number}, `
        + `crud-task-${fixture.suffix}-${number}-1, -2, -3, y `
        + `crud-task-edit-${fixture.suffix}-${number}-1 respectivamente. `
        + `Edita el objective de la tarea 1 a "Objetivo editado ${number}" con expected_version `
        + `y recupérala con get_task. No edites archivos ni solicites decisiones humanas.`,
        'sdd-task-plan', 'mcp-sdd-create_task',
      );
      const tasks = snapshot.tasks.filter(item => item.specification_id === spec.id);
      assert(tasks.length === 3, `Spec ${number} does not have three persisted tasks.`);
      assert(tasks.find(item => item.key.endsWith('-1'))?.objective === `Objetivo editado ${number}`,
        `Task 1 of spec ${number} was not edited.`);
      for (const task of tasks) {
        assert(task.input_artifacts?.length && task.expected_outputs?.length
          && task.acceptance_checks?.length && task.traceability?.length,
        `Task ${task.key} is missing required structured fields.`);
      }
    }
    if (process.env.SDD_CRUD_DELETE_PROBE === '1') {
      if (process.env.SDD_CRUD_DELETE_TASK_ONLY !== '1') {
      const tempRequirementKey = `REQ-DELETE-${fixture.suffix}`;
      snapshot = await send(
        `Delega SOLO en sdd-requirements. Prueba de borrado en base descartable. `
        + `Proyecto ${fixture.project_name}, change_id ${fixture.change_id}. `
        + `Crea requerimiento temporal clave ${tempRequirementKey}, título y descripción breves, `
        + `idempotency_key="crud-temp-req-${fixture.suffix}". `
        + `Recupera su requirement_id y current_version con get_requirement; `
        + `bórralo con delete_requirement y expected_version, `
        + `idempotency_key="crud-delete-req-${fixture.suffix}". `
        + `Verifica con list_requirements que ya no aparece. No toques el requerimiento principal `
        + `ni archivos y no solicites aprobación humana.`,
        'sdd-requirements', 'mcp-sdd-delete_requirement',
      );
      assert(!snapshot.requirements.some(item => item.key === tempRequirementKey),
        'Temporary requirement still exists after delegated delete.');

      const tempSpecKey = `SPEC-DELETE-${fixture.suffix}`;
      snapshot = await send(
        `Delega SOLO en sdd-requirements. Proyecto ${fixture.project_name}, `
        + `change_id ${fixture.change_id}, requerimiento principal aprobado ${approval.requirement_id}. `
        + `Crea una especificación temporal clave ${tempSpecKey} enlazada a ese `
        + `requirement_id, título temporal, text_markdown="# Temporal", `
        + `idempotency_key="crud-temp-spec-${fixture.suffix}". `
        + `Recupera su specification_id y current_version con get_specification; `
        + `bórrala con delete_specification, expected_version e `
        + `idempotency_key="crud-delete-spec-${fixture.suffix}". `
        + `Verifica con list_specifications que ya no aparece. No toques las dos specs `
        + `principales ni archivos.`,
        'sdd-requirements', 'mcp-sdd-delete_specification',
      );
      assert(!snapshot.specifications.some(item => item.key === tempSpecKey),
        'Temporary specification still exists after delegated delete.');
      }

      const plan = snapshot.plans[0];
      const tempTaskKey = `TASK-DELETE-${fixture.suffix}`;
      snapshot = await send(
        `Delega SOLO en sdd-task-plan. Proyecto ${fixture.project_name}, `
        + `change_id ${fixture.change_id}, plan aprobado ${plan.id}, spec ${plan.specification_id}. `
        + `Crea una tarea temporal clave ${tempTaskKey}, título y objective breves, `
        + `idempotency_key="crud-temp-task-${fixture.suffix}". `
        + `Recupera su task_id y current_version con get_task; bórrala con delete_task, `
        + `expected_version e idempotency_key="crud-delete-task-${fixture.suffix}". `
        + `Verifica con list_tasks que ya no aparece. Ese plan contiene tres tareas `
        + `principales; las seis tareas principales están repartidas entre dos planes. `
        + `Conserva las tres tareas de este plan `
        + `y no edites archivos.`,
        'sdd-task-plan', 'mcp-sdd-delete_task',
      );
      assert(!snapshot.tasks.some(item => item.key === tempTaskKey),
        'Temporary task still exists after delegated delete.');
    }
    assert(snapshot.requirements.length === 1 && snapshot.specifications.length === 2
      && snapshot.tasks.length === 6 && snapshot.plans.length === 2,
    'Final persisted fixture is not 1 requirement, 2 specs, 2 plans, 6 tasks.');
    for (const number of [1, 2]) {
      const spec = snapshot.specifications.find(item => item.key === `SPEC-${fixture.suffix}-${number}`);
      assert(spec?.body?.includes(`Contenido original ${number}`),
        `Spec ${number} lost its Markdown content.`);
      const tasks = snapshot.tasks.filter(item => item.specification_id === spec.id);
      assert(tasks.length === 3, `Spec ${number} does not have three tasks.`);
      assert(tasks.find(item => item.key.endsWith('-1'))?.objective === `Objetivo editado ${number}`,
        `Task 1 of spec ${number} lost its edit.`);
      for (const task of tasks) {
        assert(task.input_artifacts?.length && task.expected_outputs?.length
          && task.acceptance_checks?.length && task.traceability?.length,
        `Task ${task.key} is missing required structured fields.`);
      }
    }
    const expectedWrites = [
      ['create_requirement', `crud-req-${fixture.suffix}`],
      ['update_requirement', `crud-req-edit-${fixture.suffix}`],
    ];
    for (const number of [1, 2]) {
      expectedWrites.push(
        ['create_specification', `crud-spec-${fixture.suffix}-${number}`],
        ['update_specification', `crud-spec-edit-${fixture.suffix}-${number}`],
        ['approve_specification', `crud-spec-approve-${fixture.suffix}-${number}`],
        ['create_task_plan', `crud-plan-${fixture.suffix}-${number}`],
        ['approve_task_plan', `crud-plan-approve-${fixture.suffix}-${number}`],
        ['update_task', `crud-task-edit-${fixture.suffix}-${number}-1`],
      );
      for (const taskNumber of [1, 2, 3]) {
        expectedWrites.push(['create_task', `crud-task-${fixture.suffix}-${number}-${taskNumber}`]);
      }
    }
    for (const [toolName, key] of expectedWrites) {
      assert(snapshot.traces.idempotency.some(item => item.tool === toolName && item.key === key),
        `PostgreSQL has no idempotency trace for ${toolName}/${key}.`);
    }
    assert(snapshot.traces.human_events.some(item => item.tool === 'host.approve_requirements'
      && item.phase === 'requirements' && item.result === 'approved'),
    'PostgreSQL has no host approval trace for the requirement.');
    if (isolatedSessions) {
      assert(stages.length > 1 && new Set(stages.map(item => item.sessionId)).size === stages.length,
        'Each delegated stage must have a distinct Copilot session ID.');
      assert(stages.every(item => item.recovered && item.completed),
        'Every isolated stage must write and recover its artifact through MCP-SDD.');
    }
    for (const event of events.filter(item => item.type === 'tool.execution_start'
      && /^mcp-sdd-(?:create|update|delete|approve)_/.test(item.tool ?? ''))) {
      assert(event.agentId && events.some(item => item.type === 'subagent.started'
        && item.agentId === event.agentId),
      `Write tool ${event.tool} was not attributed to a delegated subagent.`);
    }
    fs.writeFileSync(evidencePath, JSON.stringify({ status: 'passed', fixture, sessionIds,
      isolatedSessions, approval, stages, snapshot, events }, null, 2));
    process.stdout.write('CRUD_DELEGATION_PASSED requirements=1 specs=2 plans=2 tasks=6\n');
  } catch (error) {
    fs.writeFileSync(evidencePath, JSON.stringify({ status: 'failed', fixture, sessionIds,
      isolatedSessions, stages, snapshot: fixtureAction('inspect'), events,
      error: error instanceof Error ? error.message : String(error) }, null, 2));
    throw error;
  } finally {
    await closeSession();
    await client?.stop().catch(() => undefined);
  }
}

main().catch(error => {
  process.stderr.write(`CRUD_DELEGATION_ERROR: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
