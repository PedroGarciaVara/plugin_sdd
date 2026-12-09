import * as vscode from 'vscode';
import {
  createHostAccessAuditMatrix,
  type HostAccessAuditMatrix,
} from './hostAccessAuditContract';

export const HOST_ACCESS_AUDIT_TOOL_NAME = 'sdd_host_access_audit';

export interface HostAccessAuditToolInput {
  readonly audit: unknown;
}

interface HostAccessAuditToolEnvelope {
  readonly ok: boolean;
  readonly audit?: HostAccessAuditMatrix;
  readonly error_code?: 'INVALID_HOST_ACCESS_AUDIT';
  readonly message: string;
}

export class HostAccessAuditTool implements vscode.LanguageModelTool<HostAccessAuditToolInput> {
  public async invoke(
    options: vscode.LanguageModelToolInvocationOptions<HostAccessAuditToolInput>,
    token: vscode.CancellationToken,
  ): Promise<vscode.LanguageModelToolResult> {
    if (token.isCancellationRequested) {
      throw new vscode.CancellationError();
    }

    try {
      const audit = createHostAccessAuditMatrix(options.input?.audit);
      return toToolResult({
        ok: true,
        audit,
        message: 'Host access audit is available as a sanitized local read-only view.',
      });
    } catch {
      return toToolResult({
        ok: false,
        error_code: 'INVALID_HOST_ACCESS_AUDIT',
        message: 'Host access audit is invalid or incomplete; no host operation was performed.',
      });
    }
  }
}

function toToolResult(envelope: HostAccessAuditToolEnvelope): vscode.LanguageModelToolResult {
  return new vscode.LanguageModelToolResult([
    new vscode.LanguageModelTextPart(JSON.stringify(envelope)),
  ]);
}