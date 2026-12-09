/**
 * Host-provided credential capability contract.
 *
 * This module deliberately validates metadata only. It never resolves a
 * reference, reads SecretStorage, or performs network requests.
 */

export interface AgentPluginCredentialReference {
  readonly reference: string;
  readonly service: string;
  readonly operations: readonly string[];
  readonly scope?: string;
  readonly expiresAt?: string;
  readonly revoked?: boolean;
}

export type CredentialCapabilityStatus = 'available' | 'unavailable';

export interface CredentialCapabilityResult {
  readonly status: CredentialCapabilityStatus;
  readonly reason:
    | 'host_reference_available'
    | 'host_capability_missing'
    | 'invalid_reference'
    | 'expired_reference'
    | 'revoked_reference'
    | 'scope_not_authorized'
    | 'operation_not_authorized';
  readonly diagnostic: string;
  readonly reference?: AgentPluginCredentialReference;
}

const FORBIDDEN_METADATA_KEYS = /(?:secret|password|passwd|token|credential|api.?key|private.?key)/i;
const OPAQUE_REFERENCE = /^(?:[A-Za-z][A-Za-z0-9+.-]{1,31}:\/\/)?[A-Za-z0-9][A-Za-z0-9._~:/-]{2,255}$/;

export function validateAgentPluginCredentialReference(
  value: unknown,
  now = Date.now(),
): CredentialCapabilityResult {
  if (!isRecord(value) || containsForbiddenKey(value)) {
    return unavailable('invalid_reference', 'Host credential reference metadata is invalid.');
  }

  const reference = value.reference;
  const service = value.service;
  const operations = value.operations;
  if (
    typeof reference !== 'string' ||
    !OPAQUE_REFERENCE.test(reference) ||
    typeof service !== 'string' ||
    service.trim().length === 0 ||
    !Array.isArray(operations) ||
    operations.length === 0 ||
    operations.some((operation) => typeof operation !== 'string' || operation.trim().length === 0)
  ) {
    return unavailable('invalid_reference', 'Host credential reference metadata is invalid.');
  }

  const expiresAt = value.expiresAt;
  if (expiresAt !== undefined && (typeof expiresAt !== 'string' || Number.isNaN(Date.parse(expiresAt)))) {
    return unavailable('invalid_reference', 'Host credential reference metadata is invalid.');
  }
  if (typeof expiresAt === 'string' && Date.parse(expiresAt) <= now) {
    return unavailable('expired_reference', 'Host credential reference is expired.');
  }
  if (value.revoked === true) {
    return unavailable('revoked_reference', 'Host credential reference is revoked.');
  }

  const normalized: AgentPluginCredentialReference = {
    reference,
    service: service.trim(),
    operations: operations.map((operation) => operation.trim()),
    ...(typeof value.scope === 'string' && value.scope.trim() ? { scope: value.scope.trim() } : {}),
    ...(typeof expiresAt === 'string' ? { expiresAt } : {}),
  };
  return {
    status: 'available',
    reason: 'host_reference_available',
    diagnostic: 'Host-provided credential reference is available.',
    reference: normalized,
  };
}

export function resolveCredentialCapability(
  value: unknown,
  requested: { readonly operation: string; readonly scope?: string },
  now = Date.now(),
): CredentialCapabilityResult {
  const result = validateAgentPluginCredentialReference(value, now);
  if (result.status === 'unavailable' || !result.reference) {
    return result;
  }

  if (!result.reference.operations.includes(requested.operation)) {
    return unavailable('operation_not_authorized', 'Requested operation is not authorized by the host reference.');
  }
  if (requested.scope !== undefined && result.reference.scope !== requested.scope) {
    return unavailable('scope_not_authorized', 'Requested scope is not authorized by the host reference.');
  }
  return result;
}

function unavailable(
  reason: Exclude<CredentialCapabilityResult['reason'], 'host_reference_available'>,
  diagnostic: string,
): CredentialCapabilityResult {
  return { status: 'unavailable', reason, diagnostic };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function containsForbiddenKey(value: Record<string, unknown>): boolean {
  return Object.entries(value).some(([key, nested]) =>
    FORBIDDEN_METADATA_KEYS.test(key) ||
    (isRecord(nested) && containsForbiddenKey(nested)) ||
    (Array.isArray(nested) && nested.some((item) => isRecord(item) && containsForbiddenKey(item))));
}
