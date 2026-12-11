import * as vscode from 'vscode';
import { callHost, selectChange } from './hostApprovals';
import { SddSessionController } from '../runtime/sddSessionController';
import { type ExecutionState } from '../runtime/executionScheduler';

export function registerExecutionCommands(context: vscode.ExtensionContext,
  runtime: SddSessionController, output: vscode.OutputChannel): void {
  let running = false;
  context.subscriptions.push(vscode.commands.registerCommand('sdd.execution.run', async (input?: { project_name: string; change_id: string }) => {
    if (running) return vscode.window.showErrorMessage('Ya hay un scheduler activo en esta ventana.');
    running = true;
    try {
      const selected = input ? { project_name: input.project_name, change: { change_id: input.change_id } } : await selectChange();
      if (!selected) return;
      if (typeof selected.project_name !== 'string' || typeof selected.change.change_id !== 'string') throw new Error('Selecciona el proyecto y cambio antes de relanzar tareas.');
      const status = await runtime.enableExplicit();
      await vscode.commands.executeCommand('sdd.sessions.open');
      if (!status.enabled || !status.workspace || !status.configurationSha256) throw new Error('El harness no dispone de configuración verificada.');
      const state = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification,
        title: 'SDD: relanzar tareas pendientes', cancellable: true }, async (progress, token) => {
        const controller = new AbortController();
        const cancellation = token.onCancellationRequested(() => controller.abort());
        try {
          return await runtime.runApprovedTasks(selected.project_name, selected.change.change_id,
            controller.signal, state => progress.report({ message: state.active_task_id ?? state.status }), true);
        } finally { cancellation.dispose(); }
      });
      vscode.window.showInformationMessage(`SDD: ${state.status}${state.reason ? ` · ${state.reason}` : ''}`);
      return state;
    } catch (error) {
      output.appendLine(`[SDD scheduler] ${String(error)}`);
      vscode.window.showErrorMessage(`SDD: ${error instanceof Error ? error.message : String(error)}`);
      return { status: 'blocked', reason: error instanceof Error ? error.message : String(error) };
    } finally { running = false; }
  }));
  context.subscriptions.push(vscode.commands.registerCommand('sdd.execution.reconcile', async () => {
    try {
      const selected = await selectChange();
      if (!selected) return;
      const base = { change_id: selected.change.change_id };
      const state = await callHost<ExecutionState>('execution_status', selected.project_name, base);
      const result = await callHost<ExecutionState>('execution_reconcile', selected.project_name,
        { ...base, fence: state.fence });
      vscode.window.showInformationMessage(`SDD: reserva reconciliada (${result.status}). Las tareas interrumpidas quedan bloqueadas para revisión.`);
    } catch (error) { vscode.window.showErrorMessage(String(error)); }
  }));
}
