import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Fingerprint the executable backend and migrations, excluding caches and test data. */
export function backendFingerprint(repoPath: string): string {
  const hash = createHash('sha256');
  const visit = (relative: string): void => {
    const absolute = join(repoPath, relative);
    const stat = lstatSync(absolute);
    if (stat.isDirectory()) {
      for (const name of readdirSync(absolute).sort()) {
        if (name === '__pycache__') continue;
        visit(join(relative, name));
      }
      return;
    }
    if (!stat.isFile()) throw new Error(`Recurso backend no regular: ${relative}`);
    if (!relative.endsWith('.py') && !relative.endsWith('.toml') && !relative.endsWith('.ini')) return;
    hash.update(relative).update('\0').update(readFileSync(absolute)).update('\0');
  };
  for (const relative of ['pyproject.toml', 'alembic.ini', 'alembic/versions', 'src/mcp_sdd']) visit(relative);
  return hash.digest('hex');
}
