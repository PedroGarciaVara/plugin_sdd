import * as vscode from 'vscode';
import { AgentLogStore } from '../storage/agentLogStore';
import {
  sanitizeAgentRecord,
  validateWriteAgentRecordInput,
  type WriteAgentRecordInput,
} from './agentLogContract';

export const WRITE_AGENT_RECORD_TOOL_NAME = 'sdd_write_agent_record';
export const GET_ALL_AGENT_RECORDS_TOOL_NAME = 'sdd_get_all_agent_records';

export class WriteAgentRecordTool implements vscode.LanguageModelTool<WriteAgentRecordInput> {
  public constructor(private readonly store: AgentLogStore) {}

  public async invoke(
    options: vscode.LanguageModelToolInvocationOptions<WriteAgentRecordInput>,
    token: vscode.CancellationToken,
  ): Promise<vscode.LanguageModelToolResult> {
    if (token.isCancellationRequested) {
      throw new vscode.CancellationError();
    }
    const input = validateWriteAgentRecordInput(options.input);
    const record = await this.store.write_agent_record(input.agent_name, input.title, input.status);
    return new vscode.LanguageModelToolResult([
      new vscode.LanguageModelTextPart(JSON.stringify(sanitizeAgentRecord(record))),
    ]);
  }
}

export class GetAllAgentRecordsTool implements vscode.LanguageModelTool<Record<string, never>> {
  public constructor(private readonly store: AgentLogStore) {}

  public async invoke(
    _options: vscode.LanguageModelToolInvocationOptions<Record<string, never>>,
    token: vscode.CancellationToken,
  ): Promise<vscode.LanguageModelToolResult> {
    if (token.isCancellationRequested) {
      throw new vscode.CancellationError();
    }
    const records = (await this.store.get_all_agent_records()).map(sanitizeAgentRecord);
    return new vscode.LanguageModelToolResult([
      new vscode.LanguageModelTextPart(JSON.stringify(records)),
    ]);
  }
}
