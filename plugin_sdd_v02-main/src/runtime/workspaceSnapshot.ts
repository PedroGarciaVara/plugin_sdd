import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { chmod, lstat, mkdir, open, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const MAX_BYTES = 256 * 1024 * 1024;
const MAX_FILES = 20000;

/** Host-owned scope; never accept absolute paths, traversal, or overlapping roots. */
export function normalizeSnapshotPaths(input: unknown = []): string[] {
  if (!Array.isArray(input) || input.length > 100) throw new Error('Rutas de snapshot inválidas.');
  const paths = input.map(value => {
    if (typeof value !== 'string' || !value || value.length > 512 || /[\\\0\r\n]/.test(value)
      || value.split('/').some(part => !part || ['.', '..', '.git'].includes(part))) {
      throw new Error('El snapshot requiere rutas relativas sin enlaces ni escapes.');
    }
    return value;
  }).sort();
  if (paths.some((value, i) => paths.some((other, j) => i !== j && (value === other || value.startsWith(other + '/'))))) {
    throw new Error('Las rutas del snapshot no pueden solaparse.');
  }
  return paths;
}

/** All regular workspace files except Git internals; symlinks and special files fail closed. */
export async function workspaceManifest(root: string, destination?: string, snapshotPaths: readonly string[] = []): Promise<{ digest: string; files: number }> {
  root = await realpath(root);
  const scope = normalizeSnapshotPaths(snapshotPaths);
  const manifest: Array<{ path: string; mode: number; sha256: string }> = [];
  let total = 0;
  const visit = async (directory: string, relative: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const entry of entries) {
      if (entry.name === '.git') continue;
      const path = join(directory, entry.name);
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      if (scope.length && !scope.some(path => name === path || name.startsWith(path + '/') || path.startsWith(name + '/'))) continue;
      const before = await lstat(path);
      if (before.isSymbolicLink()) throw new Error(`El snapshot rechaza enlaces simbólicos: ${name}`);
      if (before.isDirectory()) {
        if (destination) await mkdir(join(destination, name), { recursive: true, mode: 0o700 });
        await visit(path, name);
      } else if (before.isFile()) {
        total += before.size;
        if (total > MAX_BYTES || manifest.length >= MAX_FILES) throw new Error('El workspace supera la cuota de snapshot (256 MiB / 20000 archivos).');
        const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
        let data: Buffer;
        try {
          const stat = await handle.stat();
          if (stat.ino !== before.ino || stat.dev !== before.dev) throw new Error('El workspace cambió durante el snapshot.');
          data = await handle.readFile();
          const after = await handle.stat();
          if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs) throw new Error('El workspace cambió durante el snapshot.');
        } finally { await handle.close(); }
        const mode = before.mode & 0o777;
        manifest.push({ path: name, mode, sha256: createHash('sha256').update(data).digest('hex') });
        if (destination) {
          const target = join(destination, name);
          await writeFile(target, data, { flag: 'wx', mode: 0o600 });
          await chmod(target, mode & 0o755);
        }
      } else throw new Error(`Tipo de archivo no admitido en snapshot: ${name}`);
    }
  };
  await visit(root, '');
  return { digest: createHash('sha256').update(JSON.stringify(manifest)).digest('hex'), files: manifest.length };
}

export async function freezeWorkspace(root: string, storage: string, snapshotPaths: readonly string[] = []): Promise<{ path: string; digest: string; dispose: () => Promise<void> }> {
  const path = join(storage, `snapshot-${randomUUID()}`);
  await mkdir(path, { recursive: true, mode: 0o700 });
  try {
    const captured = await workspaceManifest(root, path, snapshotPaths);
    if ((await workspaceManifest(root, undefined, snapshotPaths)).digest !== captured.digest) throw new Error('El workspace cambió durante el snapshot.');
    return { path, digest: captured.digest, dispose: () => rm(path, { recursive: true, force: true }) };
  } catch (error) {
    await rm(path, { recursive: true, force: true });
    throw error;
  }
}
