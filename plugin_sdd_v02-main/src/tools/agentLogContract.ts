import type { AgentRecord } from '../storage/agentLogStore';

export type AgentRecordStatus = 'STARTED' | 'OK' | 'ERROR';

export interface WriteAgentRecordInput {
  agent_name: string;
  title: string;
  status: AgentRecordStatus;
}

export function validateWriteAgentRecordInput(input: unknown): WriteAgentRecordInput {
  if (!isRecord(input) || Object.keys(input).sort().join(',') !== 'agent_name,status,title') {
    throw new Error('La entrada debe contener únicamente agent_name, title y status.');
  }
  if (!isNonEmptyString(input.agent_name) || !isNonEmptyString(input.title)) {
    throw new Error('agent_name y title deben ser strings no vacíos.');
  }
  if (input.status !== 'STARTED' && input.status !== 'OK' && input.status !== 'ERROR') {
    throw new Error('status debe ser STARTED, OK o ERROR.');
  }
  return {
    agent_name: input.agent_name.trim(),
    title: input.title.trim(),
    status: input.status,
  };
}

export function sanitizeAgentRecord(record: AgentRecord): AgentRecord {
  return {
    id: record.id,
    agent_name: record.agent_name,
    title: record.title,
    status: record.status,
    created_at: record.created_at,
  };
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === 'object' && input !== null && !Array.isArray(input);
}

function isNonEmptyString(input: unknown): input is string {
  return typeof input === 'string' && input.trim().length > 0;
}
