import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';
import {
  resolveCredentialCapability,
  validateAgentPluginCredentialReference,
} from '../../src/credentials/agentPluginCredentialContract';

const AVAILABLE_REFERENCE = {
  reference: 'hostref://synthetic-analytics-01',
  service: 'analytics-api',
  operations: ['read'],
  scope: 'project:demo',
  expiresAt: '2099-01-01T00:00:00.000Z',
};

test('references the installed extension tool by its exact host contribution name', () => {
  const manifest = JSON.parse(readFileSync(resolve(__dirname, '../../package.json'), 'utf8')) as {
    contributes?: { languageModelTools?: Array<Record<string, unknown>> };
  };
  const tool = manifest.contributes?.languageModelTools?.find(
    (candidate) => candidate.name === 'sdd_prepare_credential_injection',
  );

  expect(tool).toBeDefined();
  expect(tool?.canBeReferencedInPrompt).toBe(true);
  expect(tool?.toolReferenceName).toBe('prepareCredentialInjection');

  const agentInstructions = readFileSync(
    resolve(__dirname, '../../com.github.copilot/agents/agent_plugin_sdd.agent.md'),
    'utf8',
  );
  expect(agentInstructions).toContain('sdd_prepare_credential_injection');
  expect(agentInstructions).toContain('#prepareCredentialInjection');
  expect(agentInstructions).toMatch(/extensi[oó]n.*instalada/i);
});

test('host capability absence stays in non-sensitive no-credential mode', () => {
  const result = validateAgentPluginCredentialReference(undefined);

  expect(result.status).toBe('unavailable');
  expect(result.reason).toBe('invalid_reference');
  expect(result.diagnostic).not.toMatch(/secret|password|token/i);
  expect(JSON.stringify(result)).not.toMatch(/usuario|contraseña|credencial/i);
});

test('accepts only synthetic opaque metadata and authorizes operation and scope', () => {
  const result = resolveCredentialCapability(
    AVAILABLE_REFERENCE,
    { operation: 'read', scope: 'project:demo' },
    Date.parse('2026-01-01T00:00:00.000Z'),
  );

  expect(result.status).toBe('available');
  expect(result.reference).toEqual(AVAILABLE_REFERENCE);
});

test('rejects expired and revoked references without exposing metadata values', () => {
  const expired = validateAgentPluginCredentialReference(
    { ...AVAILABLE_REFERENCE, expiresAt: '2020-01-01T00:00:00.000Z' },
    Date.parse('2026-01-01T00:00:00.000Z'),
  );
  const revoked = validateAgentPluginCredentialReference({ ...AVAILABLE_REFERENCE, revoked: true });

  expect(expired.reason).toBe('expired_reference');
  expect(revoked.reason).toBe('revoked_reference');
  expect(expired.diagnostic).not.toContain(AVAILABLE_REFERENCE.reference);
  expect(revoked.diagnostic).not.toContain(AVAILABLE_REFERENCE.reference);
});

test('rejects operation and scope escalation', () => {
  expect(resolveCredentialCapability(AVAILABLE_REFERENCE, { operation: 'write' }).reason)
    .toBe('operation_not_authorized');
  expect(resolveCredentialCapability(AVAILABLE_REFERENCE, { operation: 'read', scope: 'project:other' }).reason)
    .toBe('scope_not_authorized');
});

test('rejects secret-bearing metadata instead of accepting it as a reference', () => {
  const result = validateAgentPluginCredentialReference({
    ...AVAILABLE_REFERENCE,
    password: 'synthetic-secret-that-must-not-be-accepted',
  });

  expect(result.status).toBe('unavailable');
  expect(result.reason).toBe('invalid_reference');
  expect(JSON.stringify(result)).not.toContain('synthetic-secret-that-must-not-be-accepted');
});
