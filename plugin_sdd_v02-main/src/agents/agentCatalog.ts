import * as vscode from 'vscode';
import { AgentFrontmatter, ParsedAgent, parseAgentDocument, serializeAgentDocument, validateAgent } from './agentFrontmatter';

export interface AgentEntry {
  uri: vscode.Uri;
  fileName: string;
  relativePath: string;
  parsed?: ParsedAgent;
  errors: string[];
}

export class AgentCatalog {
  private agentsDirectory: vscode.Uri | undefined;
  private packagedDirectory: vscode.Uri | undefined;
  private legacyDirectory: vscode.Uri | undefined;
  private initialization: Promise<void> | undefined;

  public initialize(context: vscode.ExtensionContext): Promise<void> {
    this.initialization ??= this.initializeStorage(context);
    return this.initialization;
  }

  public getStorageDirectory(): vscode.Uri {
    if (!this.agentsDirectory) throw new Error('El catálogo de agentes aún no está inicializado.');
    return this.agentsDirectory;
  }

  public getOverlayUri(name: string): vscode.Uri {
    return vscode.Uri.joinPath(this.getStorageDirectory(), `${name}.agent.md`);
  }

  public async listLegacyCandidates(): Promise<string[]> {
    await this.initialization;
    const legacy = this.legacyDirectory;
    if (!legacy) return [];
    let files: [string, vscode.FileType][];
    try { files = await vscode.workspace.fs.readDirectory(legacy); }
    catch { return []; }
    const candidates: string[] = [];
    for (const [fileName, type] of files) {
      if (type !== vscode.FileType.File || !fileName.endsWith('.agent.md')) continue;
      const name = fileName.slice(0, -'.agent.md'.length);
      const target = this.getOverlayUri(name);
      try { await vscode.workspace.fs.stat(target); continue; }
      catch { /* No overlay exists yet. */ }
      candidates.push(name);
    }
    return candidates.sort();
  }

  public async migrateLegacy(names: readonly string[]): Promise<void> {
    const legacy = this.legacyDirectory;
    if (!legacy) throw new Error('No existe el catálogo legado.');
    const allowed = new Set(await this.listLegacyCandidates());
    for (const name of names) {
      if (!allowed.has(name)) throw new Error(`Agente legado no disponible: ${name}`);
      const source = vscode.Uri.joinPath(legacy, `${name}.agent.md`);
      const parsed = parseAgentDocument(Buffer.from(await vscode.workspace.fs.readFile(source)).toString('utf8'));
      if (parsed.frontmatter.name !== name || !parsed.body.trim()) throw new Error(`Agente legado inválido: ${name}`);
      await vscode.workspace.fs.copy(source, this.getOverlayUri(name), { overwrite: false });
    }
  }

  public async list(): Promise<AgentEntry[]> {
    const result: AgentEntry[] = [];
    await this.initialization;
    const packaged = this.packagedDirectory;
    if (!packaged) throw new Error('El catálogo empaquetado de agentes aún no está inicializado.');
    const byFileName = new Map<string, vscode.Uri>();
    for (const root of [packaged, this.getStorageDirectory()]) {
      let files: [string, vscode.FileType][];
      try { files = await vscode.workspace.fs.readDirectory(root); }
      catch (error) { throw new Error(`No se pudo leer el catálogo de agentes en ${root.fsPath}: ${this.errorMessage(error)}`); }
      for (const [fileName, type] of files) {
        if (type === vscode.FileType.File && fileName.endsWith('.agent.md')) byFileName.set(fileName, vscode.Uri.joinPath(root, fileName));
      }
    }
    for (const [fileName, uri] of byFileName) {
      try {
        const text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
        result.push({ uri, fileName, relativePath: this.relativePath(fileName, uri), parsed: parseAgentDocument(text), errors: [] });
      } catch (error) {
        result.push({ uri, fileName, relativePath: this.relativePath(fileName, uri), errors: [this.errorMessage(error)] });
      }
    }
    const names = new Set(result.flatMap((entry) => entry.parsed ? [entry.parsed.frontmatter.name] : []));
    const counts = new Map<string, number>();
    for (const entry of result) {
      const name = entry.parsed?.frontmatter.name;
      if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    for (const entry of result) {
      if (!entry.parsed) continue;
      const validation = validateAgent(entry.parsed.frontmatter, entry.fileName, names);
      entry.errors.push(...validation.errors);
      if ((counts.get(entry.parsed.frontmatter.name) ?? 0) > 1) entry.errors.push('Nombre de agente duplicado.');
    }
    return result.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
  }

  public async save(uri: vscode.Uri, agent: AgentFrontmatter, body: string, existingUri?: vscode.Uri): Promise<void> {
    await this.initialization;
    const entries = await this.list();
    const names = new Set(entries.filter((entry) => entry.uri.toString() !== existingUri?.toString()).flatMap((entry) => entry.parsed ? [entry.parsed.frontmatter.name] : []));
    const filename = uri.path.split('/').pop() ?? '';
    const validation = validateAgent(agent, filename, names);
    if (!body.trim()) validation.errors.push('Las instrucciones Markdown no pueden estar vacías.');
    if (validation.errors.length) throw new Error(validation.errors.join(' '));
    await vscode.workspace.fs.writeFile(uri, Buffer.from(serializeAgentDocument(agent, body), 'utf8'));
  }

  public async create(agent: AgentFrontmatter, body: string): Promise<vscode.Uri> {
    await this.initialization;
    const dir = this.getStorageDirectory();
    const uri = vscode.Uri.joinPath(dir, `${agent.name}.agent.md`);
    if ((await this.list()).some((entry) => entry.parsed?.frontmatter.name === agent.name)) {
      throw new Error(`Ya existe un agente con el nombre ${agent.name}. Edita el existente.`);
    }
    await this.save(uri, agent, body);
    return uri;
  }

  private async initializeStorage(context: vscode.ExtensionContext): Promise<void> {
    const dir = vscode.Uri.joinPath(context.globalStorageUri, 'overrides', 'agents');
    const packaged = vscode.Uri.joinPath(context.extensionUri, 'com.github.copilot', 'agents');
    this.agentsDirectory = dir;
    this.packagedDirectory = packaged;
    this.legacyDirectory = vscode.Uri.joinPath(context.globalStorageUri, 'com.github.copilot', 'agents');
    try {
      await vscode.workspace.fs.createDirectory(dir);
      await vscode.workspace.fs.readDirectory(packaged);
    } catch (error) {
      throw new Error(`No se pudo inicializar el catálogo de agentes: ${this.errorMessage(error)}`);
    }
  }

  private relativePath(fileName: string, uri: vscode.Uri): string {
    return uri.fsPath.startsWith(this.getStorageDirectory().fsPath)
      ? `overrides/agents/${fileName}`
      : `com.github.copilot/agents/${fileName}`;
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Error de IO desconocido.';
  }
}
