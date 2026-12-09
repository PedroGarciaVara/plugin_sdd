import * as vscode from 'vscode';
import { delimiter, join } from 'node:path';
import {
  resolveMcpSddRuntimeConfig,
  resolveMcpSddWorkspaceFallback,
  validateMcpSddRepoPath,
} from './mcpSddRuntimeContract';

export const MCP_PROVIDER_ID = 'pluginSddV02.mcpSdd';

export function registerMcpSddProvider(context: vscode.ExtensionContext, output: vscode.OutputChannel): void {
  const changed = new vscode.EventEmitter<void>();
  const readDefinition = (): vscode.McpStdioServerDefinition[] => {
    const settings = vscode.workspace.getConfiguration('pluginSddV02');
    const folders = vscode.workspace.workspaceFolders ?? [];
    const config = resolveMcpSddWorkspaceFallback(
      resolveMcpSddRuntimeConfig({ get: (key, fallback) => settings.get(key, fallback) }),
      folders,
    );
    if (config.configurationError || !config.repoPath || validateMcpSddRepoPath(config.repoPath).length) {
      output.appendLine('[SDD] MCP-SDD no se publica en VS Code: configura una ruta válida en pluginSddV02.mcpSdd.repoPath.');
      return [];
    }
    const pythonPath = [join(config.repoPath, 'src'), process.env.PYTHONPATH].filter(Boolean).join(delimiter);
    const definition = new vscode.McpStdioServerDefinition(
      'mcp-sdd',
      config.pythonCommand,
      ['-m', config.moduleName, ...config.additionalArgs],
      { PYTHONPATH: pythonPath },
      String(context.extension.packageJSON.version),
    );
    definition.cwd = vscode.Uri.file(config.repoPath);
    return [definition];
  };
  const provider = vscode.lm.registerMcpServerDefinitionProvider(MCP_PROVIDER_ID, {
    onDidChangeMcpServerDefinitions: changed.event,
    provideMcpServerDefinitions: readDefinition,
    resolveMcpServerDefinition: async (definition) => {
      if (readDefinition().length === 0) throw new Error('MCP-SDD ya no tiene una ruta válida; actualiza su configuración.');
      return definition;
    },
  });
  context.subscriptions.push(
    provider,
    changed,
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('pluginSddV02.mcpSdd')) changed.fire();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => changed.fire()),
  );
}
