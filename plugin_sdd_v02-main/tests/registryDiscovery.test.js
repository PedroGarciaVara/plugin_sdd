const assert = require('node:assert/strict');
const test = require('node:test');
const { discoverRegistrySources, searchRegistrySnapshot } = require('../dist/skills/registryDiscovery');

test('normaliza los catálogos Node y Dataiku en ámbitos separados', async () => {
  const requests = [];
  const fetcher = async (url, init) => {
    requests.push({ url: String(url), method: init.method });
    if (String(url).includes('/v1/skills')) {
      return new Response(JSON.stringify({ skills: [{ skill_id: 'quality', name: 'Quality', status: 'active', tags: ['testing'] }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true, data: { skills: [{ skill_id: 'quality', name: 'Dataiku Quality', status: 'active', taxonomy_version: 'v2' }] } }), { status: 200 });
  };
  const result = await discoverRegistrySources([
    { id: 'sdd', kind: 'node-rest', url: 'http://localhost:3000', scope: 'sdd', required: true },
    { id: 'dataiku', kind: 'dataiku', url: 'https://example.test/endpoint', scope: 'domain:dataiku', required: true },
  ], fetcher);
  assert.deepEqual(result.skills.map((skill) => skill.id), ['sdd/quality', 'dataiku/quality']);
  assert.deepEqual(result.skills.map((skill) => skill.scope), ['sdd', 'domain:dataiku']);
  assert.equal(result.skills[1].version, 'v2');
  assert.ok(result.skills.every((skill) => /^[a-f0-9]{64}$/.test(skill.sha256)));
  assert.deepEqual(requests.map((request) => request.method), ['GET', 'POST']);
  assert.deepEqual(searchRegistrySnapshot(result.skills, 'testing').map((skill) => skill.id), ['sdd/quality']);
});

test('aísla fallos de fuentes opcionales y bloquea fuentes obligatorias', async () => {
  const fetcher = async () => new Response('unavailable', { status: 503 });
  const source = { id: 'remote', kind: 'node-rest', url: 'https://example.test', scope: 'global' };
  const optional = await discoverRegistrySources([source], fetcher);
  assert.deepEqual(optional.skills, []);
  assert.match(optional.warnings[0], /HTTP 503/);
  await assert.rejects(discoverRegistrySources([{ ...source, required: true }], fetcher), /obligatorio remote: HTTP 503/);
});
