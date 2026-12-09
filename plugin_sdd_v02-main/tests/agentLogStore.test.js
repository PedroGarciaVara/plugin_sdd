const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const test = require('node:test');
const path = require('node:path');
const initSqlJs = require('sql.js');
const { AgentLogStore } = require('../dist/storage/agentLogStore');
const { validateWriteAgentRecordInput } = require('../dist/tools/agentLogContract');

const databasePath = path.join(__dirname, '..', 'test-results', 'agent-log-test.db');

test('reading an empty agent log does not insert records', async () => {
  await fs.rm(databasePath, { force: true });
  const store = new AgentLogStore(databasePath);

  assert.deepEqual(await store.get_all_agent_records(), []);
  assert.deepEqual(await store.get_all_agent_records(), []);

  const SQL = await initSqlJs({ locateFile: (file) => require.resolve(`sql.js/dist/${file}`) });
  const database = new SQL.Database(new Uint8Array(await fs.readFile(databasePath)));
  assert.equal(database.exec('SELECT COUNT(*) FROM agent_log')[0].values[0][0], 0);
  database.close();
  await store.dispose();
  await fs.rm(databasePath, { force: true });
});

test('agent log stores the three integration records in id order', async () => {
  await fs.rm(databasePath, { force: true });
  const store = new AgentLogStore(databasePath);

  const first = await store.write_agent_record('orchestrator', 'Inicio test', 'STARTED');
  assert.deepEqual(
    { id: first.id, agent_name: first.agent_name, title: first.title, status: first.status },
    { id: 1, agent_name: 'orchestrator', title: 'Inicio test', status: 'STARTED' },
  );
  await store.write_agent_record('subagent 1', 'Subagente 1 ejecutado', 'OK');
  await store.write_agent_record('subagent 2', 'Subagente 2 ejecutado', 'OK');

  const records = await store.get_all_agent_records();
  assert.deepEqual(records.map(({ id, agent_name, title, status }) => ({ id, agent_name, title, status })), [
    { id: 1, agent_name: 'orchestrator', title: 'Inicio test', status: 'STARTED' },
    { id: 2, agent_name: 'subagent 1', title: 'Subagente 1 ejecutado', status: 'OK' },
    { id: 3, agent_name: 'subagent 2', title: 'Subagente 2 ejecutado', status: 'OK' },
  ]);

  const SQL = await initSqlJs({ locateFile: (file) => require.resolve(`sql.js/dist/${file}`) });
  const database = new SQL.Database(new Uint8Array(await fs.readFile(databasePath)));
  const tables = database.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")[0].values;
  assert.deepEqual(tables, [['agent_log']]);
  database.close();
  await store.dispose();
  await fs.rm(databasePath, { force: true });
});

test('agent record tool input is strict and normalizes valid strings', () => {
  assert.deepEqual(
    validateWriteAgentRecordInput({
      agent_name: ' requirements-agent ',
      title: ' Inicio ',
      status: 'OK',
    }),
    { agent_name: 'requirements-agent', title: 'Inicio', status: 'OK' },
  );
  assert.throws(
    () => validateWriteAgentRecordInput({ agent_name: 'a', title: 't', status: 'OK', created_at: 'bad' }),
    /únicamente/,
  );
  assert.throws(
    () => validateWriteAgentRecordInput({ agent_name: 'a', title: 't', status: 'DONE' }),
    /STARTED, OK o ERROR/,
  );
  assert.throws(
    () => validateWriteAgentRecordInput({ agent_name: ' ', title: 't', status: 'OK' }),
    /no vacíos/,
  );
});
