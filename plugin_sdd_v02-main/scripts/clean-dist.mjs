import { readdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
await rm(join(dist, 'agent-plugin-staging'), { recursive: true, force: true });

async function clean(directory) {
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); }
  catch { return; }
  for (const entry of entries) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) await clean(file);
    else if (entry.isFile() && /\.(?:js|js\.map|d\.ts)$/u.test(entry.name)) await rm(file);
  }
}

await clean(dist);
