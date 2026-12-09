import { createWriteStream } from 'node:fs';
import { lstat, mkdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import yazl from 'yazl';
import { agentPluginAssets, vsixOnlyAssets } from './release-assets.mjs';
import { buildReleaseManifest } from './build-release-manifest.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const archive = join(root, 'dist', 'plugin-sdd-v02-agent-plugin.zip');
await buildReleaseManifest();
await mkdir(dirname(archive), { recursive: true });

const zip = new yazl.ZipFile();
const epoch = new Date('1980-01-01T00:00:00Z');
for (const relativePath of [...agentPluginAssets, ...vsixOnlyAssets, 'release-manifest.json']) {
  const absolutePath = join(root, relativePath);
  if (!(await lstat(absolutePath)).isFile()) throw new Error(`Recurso no regular en el ZIP: ${relativePath}`);
  zip.addBuffer(await readFile(absolutePath), relativePath, { mtime: epoch, mode: 0o100644 });
}
zip.end();
await new Promise((resolveArchive, rejectArchive) => {
  const destination = createWriteStream(archive);
  destination.on('finish', resolveArchive);
  destination.on('error', rejectArchive);
  zip.outputStream.on('error', rejectArchive).pipe(destination);
});
process.stdout.write(`${archive}\n`);
