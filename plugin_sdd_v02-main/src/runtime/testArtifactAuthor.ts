import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import type { PreparedArtifact } from './preparedTestRunner';

export type TestRunnerKind = 'python_unittest' | 'playwright_html';
export interface TestRevisionReservation { test_revision_id: string; runner: TestRunnerKind }

/** No model-supplied path, command, status or hash. The host chooses each filename. */
export class TestArtifactAuthor {
  private readonly files = new Map<string, PreparedArtifact>();
  constructor(private readonly workspace: string, private readonly taskId: string,
    private readonly generation: number, revisions: readonly (string | TestRevisionReservation)[]) {
    const reservations = revisions.map(value => typeof value === 'string'
      ? { test_revision_id: value, runner: 'python_unittest' as const } : value);
    this.revisionIds = reservations.map(value => value.test_revision_id);
    this.runners = new Map(reservations.map(value => [value.test_revision_id, value.runner]));
    if (!/^[a-f0-9-]{36}$/.test(taskId) || !Number.isInteger(generation) || generation < 1
      || reservations.some(value => !/^[a-f0-9-]{36}$/.test(value.test_revision_id)
        || !['python_unittest', 'playwright_html'].includes(value.runner))
      || this.revisionIds.length !== new Set(this.revisionIds).size) throw new Error('Reserva de autoría inválida.');
  }
  private readonly revisionIds: readonly string[];
  private readonly runners: ReadonlyMap<string, TestRunnerKind>;
  async write(revisionId: string, content: string): Promise<PreparedArtifact> {
    const runner = this.runners.get(revisionId);
    if (!runner || typeof content !== 'string'
      || !content.trim() || Buffer.byteLength(content) > 512000 || content.includes('\0')) throw new Error('Contenido o revisión de test no autorizado.');
    const extension = runner === 'playwright_html' ? 'json' : 'py';
    const path = `tests/sdd/${this.taskId}/${this.generation}/test_${revisionId.replaceAll('-', '')}.${extension}`;
    if (process.platform !== 'linux') throw new Error('Autoría segura requiere descriptores de directorio Linux.');
    let directory = await open(this.workspace, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    const sha256 = createHash('sha256').update(content).digest('hex');
    try {
      for (const component of path.split('/').slice(0, -1)) {
        const childPath = `/proc/self/fd/${directory.fd}/${component}`;
        await mkdir(childPath).catch((error: NodeJS.ErrnoException) => { if (error.code !== 'EEXIST') throw error; });
        const child = await open(childPath, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
        await directory.close();
        directory = child;
      }
      const target = `/proc/self/fd/${directory.fd}/test_${revisionId.replaceAll('-', '')}.${extension}`;
      const file = await open(target, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o644)
        .catch(async (error: NodeJS.ErrnoException) => {
          if (error.code !== 'EEXIST') throw error;
          const existing = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
          try {
            const bytes = await existing.readFile();
            if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error('El test ya existe con otro contenido; inicia una generación nueva.');
          } finally { await existing.close(); }
          return undefined;
        });
      if (file) { try { await file.writeFile(content); } finally { await file.close(); } }
    } finally { await directory.close(); }
    const artifact = { test_revision_id: revisionId, path, sha256, runner };
    this.files.set(revisionId, artifact);
    return artifact;
  }
  artifacts(): PreparedArtifact[] {
    if (this.files.size !== this.revisionIds.length) throw new Error('Faltan archivos de tests del catálogo vigente.');
    return this.revisionIds.map(id => this.files.get(id)!);
  }
}
