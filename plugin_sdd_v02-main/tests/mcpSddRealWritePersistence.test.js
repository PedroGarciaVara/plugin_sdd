const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const test = require('node:test');

const REPO = path.resolve(__dirname, '..', '..', '..', 'mcp_sdd');
const PYTHON = path.join(REPO, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const DATABASE_URL = process.env.MCP_SDD_TEST_DATABASE_URL?.trim();

function environment() {
  return {
    ...process.env,
    DATABASE_URL,
    PYTHONPATH: [path.join(REPO, 'src'), process.env.PYTHONPATH].filter(Boolean).join(path.delimiter),
  };
}

function python(script, args = [], env = environment()) {
  const result = spawnSync(PYTHON, ['-c', script, ...args], {
    cwd: REPO, env, encoding: 'utf8', windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr || 'Python command failed');
  return result.stdout.trim();
}

function assertDisposableDatabase() {
  assert.ok(DATABASE_URL, 'Set MCP_SDD_TEST_DATABASE_URL to an explicitly disposable PostgreSQL database.');
  python(String.raw`
import os
from sqlalchemy.engine import make_url
from mcp_sdd.config import get_settings
disposable = make_url(os.environ['MCP_SDD_TEST_DATABASE_URL'])
production = make_url(get_settings().database_url)
if disposable.get_backend_name() != 'postgresql':
    raise SystemExit('Test database must be PostgreSQL')
if not disposable.database or 'test' not in disposable.database.lower().replace('-', '_').split('_'):
    raise SystemExit('Test database name must contain a test segment')
if (disposable.host, disposable.port or 5432, disposable.database) == (production.host, production.port or 5432, production.database):
    raise SystemExit('Test database is the configured application database')
`, [], { ...process.env, PYTHONPATH: path.join(REPO, 'src') });
}

function createClient() {
  const child = spawn(PYTHON, ['-m', 'mcp_sdd.server'], {
    cwd: REPO, env: environment(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  let buffer = '';
  let nextId = 1;
  let stderr = '';
  const pending = new Map();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    for (;;) {
      const index = buffer.indexOf('\n');
      if (index < 0) break;
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      const request = pending.get(message.id);
      if (!request) continue;
      pending.delete(message.id);
      clearTimeout(request.timer);
      request.resolve(message);
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  child.on('error', (error) => {
    for (const request of pending.values()) { clearTimeout(request.timer); request.reject(error); }
    pending.clear();
  });
  return {
    request(method, params) {
      const id = nextId++;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`MCP ${method} timed out`)); }, 30000);
        pending.set(id, { resolve, reject, timer });
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      });
    },
    notify(method, params) { child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, params })}\n`); },
    close() { child.kill(); },
    stderr() { return stderr; },
  };
}

async function callTool(client, name, payload) {
  const response = await client.request('tools/call', { name, arguments: { payload } });
  assert.ok(!response.error, JSON.stringify(response.error));
  const text = response.result?.content?.find((item) => item.type === 'text')?.text;
  assert.ok(text, `No text response from ${name}`);
  return JSON.parse(text);
}

function persisted(projectName, requirementId) {
  return JSON.parse(python(String.raw`
import json, sys
from sqlalchemy import create_engine, text
from mcp_sdd.config import get_settings
name, requirement_id = sys.argv[1:]
with create_engine(get_settings().database_url).connect() as db:
    project = db.execute(text('select project_id::text from core.project where name=:name'), {'name': name}).scalar_one()
    requirement = db.execute(text('select requirement_id::text, title, description, current_version from spec.requirement where requirement_id=cast(:id as uuid)'), {'id': requirement_id}).mappings().one()
    events = db.execute(text('select tool_name, count(*) from core.idempotency_record where project_id=cast(:id as uuid) group by tool_name'), {'id': project}).all()
print(json.dumps({'project_id': project, 'requirement': dict(requirement), 'idempotency': dict(events)}))
`, [projectName, requirementId]));
}

function cleanup(projectId) {
  python(String.raw`
import sys
from sqlalchemy import create_engine, text
from mcp_sdd.config import get_settings
project_id = sys.argv[1]
with create_engine(get_settings().database_url).begin() as db:
    for table in ('spec.requirement', 'core.change_phase', 'core.change', 'core.audit_log', 'core.idempotency_record', 'core.project'):
        db.execute(text(f'delete from {table} where project_id=cast(:id as uuid)'), {'id': project_id})
`, [projectId]);
}

test('real MCP stdio writes persist idempotently in an explicit disposable PostgreSQL database', async (t) => {
  if (!DATABASE_URL) return t.skip('set MCP_SDD_TEST_DATABASE_URL to a disposable database');
  if (!fs.existsSync(PYTHON)) return t.skip('mcp_sdd venv not available');
  assertDisposableDatabase();
  const suffix = `${Date.now()}_${process.pid}`;
  const name = `plugin-cross-repo-${suffix}`;
  const client = createClient();
  let projectId;
  try {
    const initialized = await client.request('initialize', {
      protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'plugin-sdd-v02-test', version: '1' },
    });
    assert.equal(initialized.result?.serverInfo?.name, 'mcp-sdd');
    client.notify('notifications/initialized', {});
    const projectPayload = {
      name, local_path: path.join(os.tmpdir(), name),
      gitlab_repository_url: `https://gitlab.example.test/${name}.git`, idempotency_key: `project-${suffix}`,
    };
    const project = await callTool(client, 'register_project', projectPayload);
    assert.equal(project.ok, true);
    projectId = project.project_id;
    assert.deepEqual(await callTool(client, 'register_project', projectPayload), project);
    const conflict = await callTool(client, 'register_project', {
      ...projectPayload, gitlab_repository_url: `${projectPayload.gitlab_repository_url}.different`,
    });
    assert.equal(conflict.error_code, 'IDEMPOTENCY_CONFLICT');

    const change = await callTool(client, 'create_change', {
      project_name: name, change_key: `CH-${suffix}`, title: 'Persistence test',
      objective: 'Prove MCP write and replay', idempotency_key: `change-${suffix}`,
    });
    assert.equal(change.ok, true);
    const requirementPayload = {
      project_name: name, change_id: change.change_id, requirement_key: `FR-${suffix}`,
      title: 'Original title', description: 'Original description', idempotency_key: `requirement-${suffix}`,
    };
    const created = await callTool(client, 'create_requirement', requirementPayload);
    assert.equal(created.ok, true);
    const requirementId = created.artifacts[0].artifact_id;
    assert.deepEqual(await callTool(client, 'create_requirement', requirementPayload), created);
    const updated = await callTool(client, 'update_requirement', {
      project_name: name, change_id: change.change_id, requirement_id: requirementId,
      title: 'Updated title', description: 'Updated description', expected_version: 1,
      idempotency_key: `update-${suffix}`,
    });
    assert.equal(updated.ok, true);
    assert.equal(updated.current_version, 2);
    const read = await callTool(client, 'get_requirement', {
      project_name: name, change_id: change.change_id, requirement_id: requirementId,
    });
    assert.equal(read.ok, true);
    assert.equal(read.metadata.title, 'Updated title');
    const rows = await callTool(client, 'list_requirements', { project_name: name, change_id: change.change_id });
    assert.equal(rows.ok, true);
    assert.ok(rows.metadata.requirements.some((item) => item.requirement_id === requirementId));
    const stored = persisted(name, requirementId);
    assert.equal(stored.project_id, projectId);
    assert.equal(stored.requirement.current_version, 2);
    assert.equal(stored.requirement.description, 'Updated description');
    assert.equal(stored.idempotency.register_project, 1);
    assert.equal(stored.idempotency.create_requirement, 1);
    assert.equal(stored.idempotency.update_requirement, 1);
  } finally {
    client.close();
    if (projectId) cleanup(projectId);
  }
  assert.doesNotMatch(client.stderr(), /Traceback/i);
});
