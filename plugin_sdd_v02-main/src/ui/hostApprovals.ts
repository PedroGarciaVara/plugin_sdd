import * as vscode from 'vscode';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { resolveMcpSddRuntimeConfig, resolveMcpSddWorkspaceFallback } from '../mcp/mcpSddRuntimeContract';

interface Change { change_id: string; change_key: string; title: string; status: string }
interface Requirement { requirement_id: string; requirement_key: string; title: string; description: string; version: number }
export interface RequirementsSnapshot {
  approval_status: 'approved' | 'pending';
  project_name: string; change_id: string; change_key: string; change_title: string;
  change_version: number; requirements: Requirement[];
}
interface Report {
  report_id: string; report_key: string; title: string; summary: string; version: number;
  status: string; metadata: Record<string, unknown>; validation_digest: string;
  candidate?: { id: string; digest: string; content: Record<string, unknown> };
  findings: { id: string; key: string; title: string; severity: string; status: string; description: string; remediation: string | null }[];
  evidence: { id: string; key: string; type: string; status: string; content: Record<string, unknown> }[];
}
interface FinalSnapshot {
  project_name: string; change_id: string; change_key: string; change_title: string;
  change_version: number; reports: Report[];
}

export type HostAction = 'list_projects' | 'list_changes' | 'snapshot_requirements' | 'approve_requirements'
  | 'revoke_requirements' | 'snapshot_final' | 'accept_final_validation'
  | 'execution_start' | 'execution_status' | 'execution_acquire' | 'execution_renew'
  | 'execution_final_checks' | 'execution_begin_final_checks' | 'execution_fail_final_checks'
  | 'execution_finish' | 'execution_stop' | 'execution_reconcile' | 'execution_submitted'
  | 'execution_retry_pending' | 'execution_preflight'
  | 'test_preparation_acquire' | 'test_preparation_renew' | 'test_preparation_seal'
  | 'test_preparation_status' | 'test_preparation_block' | 'test_preparation_reconcile'
  | 'validate_specification' | 'verify_task_plans' | 'verify_test_catalog' | 'reject_task';

const HOST_DATABASE_SECRET = 'mcpSdd.hostDatabaseUrl';
let hostSecrets: vscode.SecretStorage | undefined;
let executionConfiguration: (() => Record<string, string>) | undefined;

export async function callHost<T>(action: HostAction, project_name: string, options: Record<string, unknown> = {}, userId?: string): Promise<T> {
  const hostDatabaseUrl = await hostSecrets?.get(HOST_DATABASE_SECRET);
  if (!hostDatabaseUrl) throw new Error('Configura primero «SDD: Configurar conexión BD del host».');
  const settings = vscode.workspace.getConfiguration('pluginSddV02');
  const config = resolveMcpSddWorkspaceFallback(
    resolveMcpSddRuntimeConfig({ get: (key, fallback) => settings.get(key, fallback) }),
    vscode.workspace.workspaceFolders ?? [],
  );
  const repoPath = config.repoPath;
  if (!repoPath) throw new Error('Configura pluginSddV02.mcpSdd.repoPath antes de registrar decisiones.');
  const defaultPython = join(repoPath, '.venv', 'bin', 'python');
  const python = config.pythonCommand === 'python' && existsSync(defaultPython) ? defaultPython : config.pythonCommand;
  const current = action === 'snapshot_final' || action === 'accept_final_validation'
    ? executionConfiguration?.() ?? {} : {};
  const input = JSON.stringify({ action, project_name, ...options, ...current });
  if (Buffer.byteLength(input) > 2_000_000) throw new Error('La solicitud al host supera el tamaño permitido.');
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(python, ['-m', 'mcp_sdd.host_cli'], {
      cwd: repoPath,
      env: {
        ...process.env,
        MCP_SDD_HOST_DATABASE_URL: hostDatabaseUrl,
        MCP_SDD_HOST_USER_ID: userId ?? '',
        PYTHONPATH: [join(repoPath, 'src'), process.env.PYTHONPATH].filter(Boolean).join(delimiter),
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let output = '';
    const timer = setTimeout(() => child.kill(), 15000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      output += chunk;
      if (output.length > 2_000_000) child.kill();
    });
    child.on('error', reject);
    child.on('close', () => { clearTimeout(timer); resolve(output); });
    child.stdin.end(input);
  });
  let response: { ok: boolean; data?: T; error?: string };
  try { response = JSON.parse(stdout); }
  catch { throw new Error('El puente de decisiones humanas no devolvió una respuesta válida.'); }
  if (!response.ok || !response.data) throw new Error(response.error ?? 'La decisión fue rechazada por MCP-SDD.');
  return response.data;
}

export async function selectChange(): Promise<{ project_name: string; change: Change } | undefined> {
  if (!vscode.workspace.workspaceFolders?.length) throw new Error('Abre un workspace antes de registrar decisiones SDD.');
  const projects = await callHost<{ projects: { name: string; local_path: string }[] }>('list_projects', '');
  if (!projects.projects.length) throw new Error('MCP-SDD no contiene proyectos activos.');
  const project = await vscode.window.showQuickPick(
    projects.projects.map((item) => ({ label: item.name, description: item.local_path, project: item })),
    { placeHolder: 'Selecciona el proyecto MCP-SDD para esta decisión' },
  );
  if (!project) return undefined;
  const project_name = project.project.name;
  const listed = await callHost<{ changes: Change[] }>('list_changes', project_name);
  if (!listed.changes.length) throw new Error(`El proyecto ${project_name} no tiene cambios SDD.`);
  const selected = listed.changes.length === 1 ? listed.changes[0] : await vscode.window.showQuickPick(
    listed.changes.map((change) => ({ label: `${change.change_key}: ${change.title}`, description: change.status, change })),
    { placeHolder: 'Cambio SDD' },
  ).then((item) => item?.change);
  return selected ? { project_name, change: selected } : undefined;
}

async function showSnapshot(markdown: string): Promise<void> {
  const document = await vscode.workspace.openTextDocument({ language: 'markdown', content: markdown });
  await vscode.window.showTextDocument(document, { preview: false, preserveFocus: false });
}

async function authenticatedUserId(): Promise<string> {
  const session = await vscode.authentication.getSession('github', ['read:user'], { createIfNone: true });
  if (!session?.account.id) throw new Error('Es necesario iniciar sesión en GitHub desde VS Code para registrar una decisión humana.');
  return `github:${session.account.id}`;
}

async function approveRequirements(locator?: { project_name: string; change_id: string }, onApproved?: (snapshot: RequirementsSnapshot, eventId: string) => Promise<void>): Promise<void> {
  const selected = locator ? { project_name: locator.project_name, change: { change_id: locator.change_id } } : await selectChange();
  if (!selected) return;
  const snapshot = await callHost<RequirementsSnapshot>('snapshot_requirements', selected.project_name,
    { change_id: selected.change.change_id });
  if (!snapshot.requirements.length) throw new Error('El cambio no tiene requisitos que aprobar.');
  await showSnapshot([
    `# Aprobación de requisitos · ${snapshot.change_key}`,
    `Proyecto: ${snapshot.project_name} · Cambio v${snapshot.change_version}: ${snapshot.change_title}`,
    ...snapshot.requirements.flatMap((item) => [
      `## ${item.requirement_key} · v${item.version} · ${item.title}`,
      `ID: ${item.requirement_id}`, '', item.description, '',
    ]),
  ].join('\n'));
  const decision = await vscode.window.showWarningMessage(
    `Aprobar los ${snapshot.requirements.length} requisitos mostrados de ${snapshot.change_key} con sus versiones actuales.`,
    { modal: true, detail: 'Confirma la revisión del documento de requisitos abierto. La validación se registrará al pulsar «Aprobar requisitos».' },
    'Aprobar requisitos',
  );
  if (decision !== 'Aprobar requisitos') return;
  const userId = await authenticatedUserId();
  const expected_versions = Object.fromEntries(snapshot.requirements.map((item) => [item.requirement_id, item.version]));
  const result = await callHost<{ event_id: string }>('approve_requirements', selected.project_name,
    { change_id: snapshot.change_id, expected_versions }, userId);
  vscode.window.showInformationMessage(`Requisitos aprobados. Evento: ${result.event_id}`);
  try {
    if (!onApproved) throw new Error('El generador de specs no está conectado.');
    await onApproved(snapshot, result.event_id);
  } catch (error) {
    vscode.window.showErrorMessage(`La aprobación está registrada; el flujo automático está bloqueado: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function revokeRequirements(locator?: { project_name: string; change_id: string }): Promise<void> {
  const selected = locator ? { project_name: locator.project_name, change: { change_id: locator.change_id } } : await selectChange();
  if (!selected) return;
  const snapshot = await callHost<RequirementsSnapshot>('snapshot_requirements', selected.project_name,
    { change_id: selected.change.change_id });
  if (!snapshot.requirements.length) throw new Error('El cambio no tiene requisitos.');
  const decision = await vscode.window.showWarningMessage(
    `Marcar como no validados los ${snapshot.requirements.length} requisitos de ${snapshot.change_key}.`,
    { modal: true, detail: 'Se retirará la aprobación del conjunto de requisitos del cambio. Se conservarán el historial y las specs existentes.' },
    'No validado',
  );
  if (decision !== 'No validado') return;
  const userId = await authenticatedUserId();
  const expected_versions = Object.fromEntries(snapshot.requirements.map(item => [item.requirement_id, item.version]));
  const result = await callHost<{ event_id: string }>('revoke_requirements', selected.project_name,
    { change_id: snapshot.change_id, expected_versions }, userId);
  vscode.window.showInformationMessage(`Requisitos no validados. Evento: ${result.event_id}`);
}

async function acceptFinal(): Promise<void> {
  const selected = await selectChange();
  if (!selected) return;
  const snapshot = await callHost<FinalSnapshot>('snapshot_final', selected.project_name,
    { change_id: selected.change.change_id });
  if (!snapshot.reports.length) throw new Error('El cambio no tiene informes de verificación aprobados.');
  const report = snapshot.reports.length === 1 ? snapshot.reports[0] : await vscode.window.showQuickPick(
    snapshot.reports.map((item) => ({ label: `${item.report_key}: ${item.title}`, description: `v${item.version}`, item })),
    { placeHolder: 'Informe de validación final' },
  ).then((item) => item?.item);
  if (!report) return;
  await showSnapshot([
    `# Validación final · ${snapshot.change_key}`,
    `Proyecto: ${snapshot.project_name} · Cambio v${snapshot.change_version}: ${snapshot.change_title}`,
    `## ${report.report_key} · v${report.version} · ${report.title}`,
    `ID: ${report.report_id} · Estado: ${report.status}`, '', report.summary,
    '### Metadatos del informe', '```json', JSON.stringify(report.metadata, null, 2), '```',
    ...(report.candidate ? ['## Candidato final', `ID: ${report.candidate.id}`, `SHA-256: ${report.candidate.digest}`, '```json', JSON.stringify(report.candidate.content, null, 2), '```'] : []),
    '## Hallazgos',
    ...report.findings.flatMap((item) => [
      `### ${item.key} · ${item.severity} · ${item.status} · ${item.title}`,
      `ID: ${item.id}`, item.description, `Remediación: ${item.remediation ?? '—'}`, '',
    ]),
    '## Evidencias',
    ...report.evidence.flatMap((item) => [
      `### ${item.key} · ${item.type} · ${item.status}`, `ID: ${item.id}`,
      '```json', JSON.stringify(item.content, null, 2), '```', '',
    ]),
    `Huella SHA-256 del contenido mostrado: ${report.validation_digest}`,
  ].join('\n'));
  const decision = await vscode.window.showWarningMessage(
    `Aceptar la validación final ${report.report_key} v${report.version} del cambio ${snapshot.change_key} v${snapshot.change_version}.`,
    'Aceptar validación final',
  );
  if (decision !== 'Aceptar validación final') return;
  const userId = await authenticatedUserId();
  const result = await callHost<{ event_id: string }>('accept_final_validation', selected.project_name, {
    change_id: snapshot.change_id, report_id: report.report_id,
    expected_report_version: report.version, expected_change_version: snapshot.change_version,
    expected_validation_digest: report.validation_digest,
  }, userId);
  vscode.window.showInformationMessage(`Validación final aceptada. Evento: ${result.event_id}`);
}

export function registerHostApprovals(context: vscode.ExtensionContext, currentExecution?: () => Record<string, string>,
  onApproved?: (snapshot: RequirementsSnapshot, eventId: string) => Promise<void>): void {
  hostSecrets = context.secrets;
  executionConfiguration = currentExecution;
  const run = (action: () => Promise<void>) => () => action().catch((error: unknown) => {
    vscode.window.showErrorMessage(`Decisión SDD no registrada: ${error instanceof Error ? error.message : String(error)}`);
  });
  context.subscriptions.push(
    vscode.commands.registerCommand('sdd.approvals.configureHostDatabase', async () => {
      const value = await vscode.window.showInputBox({
        title: 'Conexión PostgreSQL del host SDD',
        prompt: 'URL del rol host, distinto del rol MCP. Se guarda en SecretStorage de VS Code.',
        password: true,
        ignoreFocusOut: true,
      });
      if (value === undefined) return;
      if (!/^postgresql\+psycopg:\/\//.test(value.trim())) {
        vscode.window.showErrorMessage('La conexión del host debe ser una URL postgresql+psycopg.');
        return;
      }
      await context.secrets.store(HOST_DATABASE_SECRET, value.trim());
      vscode.window.showInformationMessage('Conexión BD del host SDD guardada en VS Code.');
    }),
    vscode.commands.registerCommand('sdd.approvals.clearHostDatabase', async () => {
      await context.secrets.delete(HOST_DATABASE_SECRET);
      vscode.window.showInformationMessage('Conexión BD del host SDD eliminada.');
    }),
    vscode.commands.registerCommand('sdd.approvals.approveRequirements', (locator?: { project_name: string; change_id: string }) => run(() => approveRequirements(locator, onApproved))()),
    vscode.commands.registerCommand('sdd.approvals.revokeRequirements', (locator?: { project_name: string; change_id: string }) => run(() => revokeRequirements(locator))()),
    vscode.commands.registerCommand('sdd.approvals.acceptFinal', run(acceptFinal)),
  );
}
