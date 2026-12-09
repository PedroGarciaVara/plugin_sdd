const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
let handler;
const original = Module._load;
Module._load = function (name, ...rest) {
  if (name === 'vscode') return { chat: { createChatParticipant: (_id, callback) => { handler = callback; return { dispose() {} }; } } };
  return original.call(this, name, ...rest);
};
const { SddChatParticipant } = require('../dist/chat/sddParticipant');
Module._load = original;

test('repeated failed resume cannot relabel a stale session with the current manifest', async () => {
  const attempts = [];
  const runtime = {
    getStatus: () => ({ enabled: true, configurationSha256: 'new-hash', workspace: '/new' }),
    getChatSessionId: () => undefined,
    send: async (_prompt, _key, _token, _id, configuration, workspace) => {
      attempts.push({ configuration, workspace });
      if (configuration === 'new-hash') return 'Bypassed stale session guard';
      throw new Error('Configuration changed');
    },
  };
  new SddChatParticipant({}, runtime).register();
  const history = [{ result: { metadata: { sddChatKey: 'chat', sddSdkSessionId: 'old-session', sddConfigurationSha256: 'old-hash', sddWorkspace: '/old' } } }];
  const response = { markdown() {}, progress() {} };
  for (let retry = 0; retry < 2; retry++) {
    const result = await handler({ prompt: 'continue' }, { history }, response, { isCancellationRequested: false });
    assert.equal(result.metadata.status, 'error');
    assert.equal(result.metadata.sddSdkSessionId, 'old-session');
    assert.equal(result.metadata.sddConfigurationSha256, 'old-hash');
    assert.equal(result.metadata.sddWorkspace, '/old');
    history.push({ result });
  }
  assert.deepEqual(attempts, [{ configuration: 'old-hash', workspace: '/old' }, { configuration: 'old-hash', workspace: '/old' }]);
});
