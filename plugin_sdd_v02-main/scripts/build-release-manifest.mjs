import { createHash } from 'node:crypto';
import { lstat, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { agentPluginAssets, vsixOnlyAssets } from './release-assets.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

export async function buildReleaseManifest() {
  const extension = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const plugin = JSON.parse(await readFile(join(root, 'plugin.json'), 'utf8'));
  if (extension.name !== plugin.name) throw new Error('VSIX y Agent Plugin tienen nombres incompatibles.');
  const assets = {};
  for (const relativePath of [...agentPluginAssets, ...vsixOnlyAssets]) {
    const absolutePath = join(root, relativePath);
    const stat = await lstat(absolutePath);
    if (!stat.isFile()) throw new Error(`Recurso no regular en el paquete: ${relativePath}`);
    assets[relativePath] = sha256(await readFile(absolutePath));
  }
  const manifest = {
    schemaVersion: 1,
    extension: { name: extension.name, version: extension.version },
    agentPlugin: { name: plugin.name, version: plugin.version },
    assets,
  };
  await writeFile(join(root, 'release-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildReleaseManifest();
}
