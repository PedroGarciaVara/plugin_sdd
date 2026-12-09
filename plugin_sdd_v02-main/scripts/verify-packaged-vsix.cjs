#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');

const repoRoot = path.resolve(__dirname, '..');
const requiredImports = [
  '@modelcontextprotocol/sdk/client/index.js',
  '@modelcontextprotocol/sdk/client/stdio.js',
  '@github/copilot-sdk',
  'sql.js',
];

function fail(message) {
  throw new Error(message);
}

function versionedVsixPath() {
  const manifestPath = path.join(repoRoot, 'package.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (!manifest.name || !manifest.version) {
    fail(`No se pudo determinar name/version en ${manifestPath}`);
  }
  return path.join(repoRoot, `${manifest.name}-${manifest.version}.vsix`);
}

function listArchiveEntries(vsixPath) {
  let output;
  try {
    output = execFileSync('unzip', ['-Z1', vsixPath], {
      encoding: 'utf8',
      timeout: 30_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    const detail = error.stderr?.toString().trim();
    fail(`No se pudo listar el VSIX "${vsixPath}" con unzip${detail ? `: ${detail}` : ''}`);
  }

  const entries = output.split(/\r?\n/).filter(Boolean);
  for (const entry of entries) {
    const normalized = entry.replace(/\\/g, '/');
    if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) || normalized.split('/').includes('..')) {
      fail(`El VSIX contiene una ruta insegura: ${JSON.stringify(entry)}`);
    }
  }
  return new Set(entries);
}

function packageRootFor(resolvedPath, packageName) {
  let directory = path.dirname(resolvedPath);
  while (true) {
    const packageJsonPath = path.join(directory, 'package.json');
    if (fs.existsSync(packageJsonPath)) {
      try {
        if (JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')).name === packageName) {
          return { directory, manifest: JSON.parse(fs.readFileSync(packageJsonPath, 'utf8')) };
        }
      } catch (error) {
        fail(`No se pudo leer ${packageJsonPath}: ${error.message}`);
      }
    }
    const parent = path.dirname(directory);
    if (parent === directory) break;
    directory = parent;
  }
  fail(`No se encontró el package.json de ${packageName} sobre ${resolvedPath}`);
}

function formatLoadError(specifier, error) {
  const code = error.code ? ` (${error.code})` : '';
  const message = String(error.message || error).split('\n')[0];
  return `No se pudo cargar "${specifier}" desde el VSIX${code}: ${message}`;
}

function main() {
  if (process.argv.length > 3) {
    fail('Uso: node scripts/verify-packaged-vsix.cjs [ruta/al/archivo.vsix]');
  }
  const vsixPath = path.resolve(process.argv[2] || versionedVsixPath());
  if (!fs.existsSync(vsixPath) || !fs.statSync(vsixPath).isFile()) {
    fail(`No existe el VSIX: ${vsixPath}`);
  }

  const entries = listArchiveEntries(vsixPath);
  const expectedFiles = [
    'extension/package.json',
    'extension/dist/extension.js',
    'extension/node_modules/@modelcontextprotocol/sdk/package.json',
    'extension/node_modules/@github/copilot-sdk/package.json',
    'extension/node_modules/sql.js/package.json',
  ];
  for (const file of expectedFiles) {
    if (!entries.has(file)) fail(`El VSIX no contiene ${file}`);
  }

  if (Number(process.versions.node.split('.')[0]) !== 22) {
    fail(`Este verificador debe ejecutarse con Node 22; versión actual: ${process.versions.node}`);
  }

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'plugin-sdd-vsix-'));
  try {
    try {
      execFileSync('unzip', ['-q', vsixPath, '-d', tempRoot], {
        timeout: 120_000,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      const detail = error.stderr?.toString().trim();
      fail(`No se pudo extraer el VSIX "${vsixPath}"${detail ? `: ${detail}` : ''}`);
    }

    const extensionRoot = path.join(tempRoot, 'extension');
    const extensionEntry = path.join(extensionRoot, 'dist', 'extension.js');
    const packagedManifest = JSON.parse(fs.readFileSync(path.join(extensionRoot, 'package.json'), 'utf8'));
    const packagedRequire = createRequire(extensionEntry);
    const integrity = packagedRequire(path.join(extensionRoot, 'dist', 'runtime', 'releaseIntegrity.js'))
      .verifyReleaseIntegrity(extensionRoot);
    if (integrity.extensionVersion !== packagedManifest.version) fail('La versión del VSIX no supera la verificación de integridad.');
    const loaded = [];
    const packageVersions = new Map();

    for (const specifier of requiredImports) {
      let resolved;
      try {
        resolved = packagedRequire.resolve(specifier);
        packagedRequire(specifier);
      } catch (error) {
        fail(formatLoadError(specifier, error));
      }

      const packageName = specifier.startsWith('@modelcontextprotocol/sdk/')
        ? '@modelcontextprotocol/sdk'
        : specifier.startsWith('@github/copilot-sdk')
          ? '@github/copilot-sdk'
          : 'sql.js';
      const { directory, manifest } = packageRootFor(resolved, packageName);
      const declaredVersion = packagedManifest.dependencies?.[packageName];
      if (!declaredVersion) fail(`El package.json del VSIX no declara la dependencia de producción ${packageName}`);
      if (/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(declaredVersion) && manifest.version !== declaredVersion) {
        fail(`${packageName}: VSIX declara ${declaredVersion}, pero incluye ${manifest.version}`);
      }
      packageVersions.set(packageName, `${manifest.version} (declarado ${declaredVersion})`);

      if (packageName === 'sql.js') {
        const wasmPath = path.join(directory, 'dist', 'sql-wasm.wasm');
        if (!fs.existsSync(wasmPath)) fail(`sql.js está cargado, pero falta su runtime WebAssembly: ${wasmPath}`);
      }
      loaded.push(specifier);
    }

    console.log(`VSIX verificado: ${vsixPath}`);
    console.log(`Node: ${process.versions.node}`);
    console.log(`Integridad release: VSIX ${integrity.extensionVersion}, Agent Plugin ${integrity.agentPluginVersion}`);
    for (const [name, version] of packageVersions) console.log(`Dependencia: ${name} ${version}`);
    for (const specifier of loaded) console.log(`Carga correcta: ${specifier}`);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  console.error(`Error: ${error.message}`);
  process.exitCode = 1;
}
