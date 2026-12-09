import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface ReleaseIntegrity {
  extensionVersion: string;
  agentPluginVersion: string;
  manifestSha256: string;
}

const hash = (buffer: Buffer): string => createHash('sha256').update(buffer).digest('hex');

export function verifyReleaseIntegrity(extensionPath: string): ReleaseIntegrity {
  const manifestBuffer = readFileSync(join(extensionPath, 'release-manifest.json'));
  const manifest = JSON.parse(manifestBuffer.toString('utf8')) as {
    schemaVersion: number;
    extension: { name: string; version: string };
    agentPlugin: { name: string; version: string };
    assets: Record<string, string>;
  };
  const extension = JSON.parse(readFileSync(join(extensionPath, 'package.json'), 'utf8')) as { name: string; version: string };
  const plugin = JSON.parse(readFileSync(join(extensionPath, 'plugin.json'), 'utf8')) as { name: string; version: string };
  if (manifest.schemaVersion !== 1 || !manifest.assets || Object.keys(manifest.assets).length === 0) {
    throw new Error('El manifiesto de release SDD es inválido.');
  }
  if (manifest.extension.name !== extension.name || manifest.extension.version !== extension.version
    || manifest.agentPlugin.name !== plugin.name || manifest.agentPlugin.version !== plugin.version) {
    throw new Error('Las versiones del VSIX y Agent Plugin no coinciden con release-manifest.json.');
  }
  for (const [relativePath, expected] of Object.entries(manifest.assets)) {
    if (relativePath.startsWith('/') || relativePath.split('/').includes('..') || !/^[a-f0-9]{64}$/.test(expected)) {
      throw new Error(`Entrada inválida en release-manifest.json: ${relativePath}`);
    }
    // vsce normalizes the root README to readme.md in a VSIX; the Agent Plugin
    // keeps README.md. Both package forms must match the same manifest digest.
    const candidates = relativePath === 'README.md'
      ? [join(extensionPath, 'README.md'), join(extensionPath, 'readme.md')].filter(existsSync)
      : [join(extensionPath, relativePath)];
    if (!candidates.length || candidates.some((path) => !lstatSync(path).isFile() || hash(readFileSync(path)) !== expected)) {
      throw new Error(`Recurso SDD ausente o modificado: ${relativePath}`);
    }
  }
  return {
    extensionVersion: extension.version,
    agentPluginVersion: plugin.version,
    manifestSha256: hash(manifestBuffer),
  };
}
