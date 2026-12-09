import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import { lstat, open, readFile, readdir, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join } from 'node:path';

export interface PlaywrightHtmlRuntimeConfiguration {
  nodePath: string;
  nodeSha256: string;
  nodeVersion: string;
  playwrightPath: string;
  playwrightSha256: string;
  playwrightCorePath: string;
  playwrightCoreSha256: string;
  playwrightVersion: string;
  chromiumPath: string;
  chromiumSha256: string;
  chromiumVersion: string;
}

export interface VerifiedPlaywrightHtmlRuntime extends PlaywrightHtmlRuntimeConfiguration {
  runtimeDigest: string;
}

export type HtmlAssertion =
  | { type: 'text' | 'title'; value: string }
  | { type: 'visible'; selector: string }
  | { type: 'count'; selector: string; expected: number };

export interface PlaywrightHtmlManifest {
  version: 1;
  target: string;
  assertions: HtmlAssertion[];
}

const HASH = /^[a-f0-9]{64}$/;
const VERSION = /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/;
const MAX_MANIFEST_BYTES = 32_768;
const MAX_PACKAGE_BYTES = 512 * 1024 * 1024;
const MAX_PACKAGE_FILES = 20_000;

export function parsePlaywrightHtmlRuntimeConfiguration(input: unknown): PlaywrightHtmlRuntimeConfiguration {
  const keys = ['nodePath', 'nodeSha256', 'nodeVersion', 'playwrightPath', 'playwrightSha256',
    'playwrightCorePath', 'playwrightCoreSha256', 'playwrightVersion', 'chromiumPath',
    'chromiumSha256', 'chromiumVersion'];
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => ![...keys, 'runtimeDigest'].includes(key))
    || keys.some(key => !Object.hasOwn(input, key))) {
    throw new Error('Configura el runtime Playwright HTML completo en ajustes de usuario.');
  }
  const value = input as Record<string, unknown>;
  for (const key of ['nodePath', 'playwrightPath', 'playwrightCorePath', 'chromiumPath']) {
    if (typeof value[key] !== 'string' || !isAbsolute(value[key] as string)) {
      throw new Error(`La ruta ${key} debe ser absoluta y configurada por el host.`);
    }
  }
  if (basename(value.chromiumPath as string) !== 'chrome') throw new Error('Selecciona el binario chrome de Chromium con sus recursos.');
  for (const key of ['nodeSha256', 'playwrightSha256', 'playwrightCoreSha256', 'chromiumSha256']) {
    if (typeof value[key] !== 'string' || !HASH.test(value[key] as string)) {
      throw new Error(`La configuración ${key} requiere un SHA256 fijado por el host.`);
    }
  }
  for (const key of ['nodeVersion', 'playwrightVersion', 'chromiumVersion']) {
    if (typeof value[key] !== 'string' || !(value[key] as string).trim() || (value[key] as string).length > 128) {
      throw new Error(`La versión ${key} debe estar fijada por el host.`);
    }
  }
  if (!/^v?22\./.test(value.nodeVersion as string) || !VERSION.test(value.playwrightVersion as string)) {
    throw new Error('El runner Playwright HTML requiere Node 22 y una versión Playwright fijada.');
  }
  return Object.fromEntries(keys.map(key => [key, value[key]])) as unknown as PlaywrightHtmlRuntimeConfiguration;
}

async function hashFile(path: string): Promise<string> {
  const info = await lstat(path);
  if (info.isSymbolicLink() || !info.isFile() || !(info.mode & 0o111)) {
    throw new Error(`El binario fijado no es un archivo ejecutable regular: ${path}`);
  }
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return createHash('sha256').update(await file.readFile()).digest('hex');
  } finally { await file.close(); }
}

export async function hashRuntimeDirectory(path: string): Promise<string> {
  const root = await realpath(path);
  const rootInfo = await lstat(path);
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) throw new Error(`Paquete Playwright inválido: ${path}`);
  const files: Array<{ path: string; mode: number; sha256: string }> = [];
  let bytes = 0;
  const visit = async (directory: string, prefix: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const child = join(directory, entry.name);
      const name = prefix ? `${prefix}/${entry.name}` : entry.name;
      const metadata = await lstat(child);
      if (metadata.isSymbolicLink()) throw new Error(`El paquete Playwright no admite symlinks: ${name}`);
      if (metadata.isDirectory()) await visit(child, name);
      else if (metadata.isFile()) {
        bytes += metadata.size;
        if (bytes > MAX_PACKAGE_BYTES || files.length >= MAX_PACKAGE_FILES) {
          throw new Error('El paquete Playwright supera el límite de hash seguro.');
        }
        files.push({ path: name, mode: metadata.mode & 0o777,
          sha256: createHash('sha256').update(await readFile(child)).digest('hex') });
      } else throw new Error(`Tipo de archivo no admitido en el paquete Playwright: ${name}`);
    }
  };
  await visit(root, '');
  return createHash('sha256').update(JSON.stringify(files)).digest('hex');
}

function executableVersion(path: string, args: string[]): string {
  try {
    return execFileSync(path, args, { encoding: 'utf8', env: {}, timeout: 10_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    throw new Error(`No se pudo verificar el binario fijado: ${path}`);
  }
}

export async function verifyPlaywrightHtmlRuntime(input: unknown): Promise<VerifiedPlaywrightHtmlRuntime> {
  const config = parsePlaywrightHtmlRuntimeConfiguration(input);
  const [nodePath, playwrightPath, playwrightCorePath, chromiumPath] = await Promise.all([
    realpath(config.nodePath), realpath(config.playwrightPath), realpath(config.playwrightCorePath), realpath(config.chromiumPath),
  ]);
  const [nodeDigest, playwrightDigest, coreDigest, chromiumDigest] = await Promise.all([
    hashFile(nodePath), hashRuntimeDirectory(playwrightPath), hashRuntimeDirectory(playwrightCorePath), hashRuntimeDirectory(dirname(chromiumPath)),
  ]);
  if (nodeDigest !== config.nodeSha256 || playwrightDigest !== config.playwrightSha256
    || coreDigest !== config.playwrightCoreSha256 || chromiumDigest !== config.chromiumSha256) {
    throw new Error('El hash de Node, Playwright o Chromium no coincide con la fijación del host.');
  }
  const nodeVersion = executableVersion(nodePath, ['--version']);
  const chromiumVersion = executableVersion(chromiumPath, ['--version']);
  const playwrightPackage = JSON.parse(await readFile(join(playwrightPath, 'package.json'), 'utf8')) as { name?: string; version?: string };
  const corePackage = JSON.parse(await readFile(join(playwrightCorePath, 'package.json'), 'utf8')) as { name?: string; version?: string };
  if (nodeVersion !== `v${config.nodeVersion.replace(/^v/, '')}` || nodeVersion.split('.')[0] !== 'v22'
    || playwrightPackage.name !== 'playwright' || corePackage.name !== 'playwright-core'
    || playwrightPackage.version !== config.playwrightVersion || corePackage.version !== config.playwrightVersion
    || chromiumVersion !== config.chromiumVersion) {
    throw new Error('La versión real de Node, Playwright o Chromium difiere de la fijación del host.');
  }
  const normalized = { ...config, nodePath, playwrightPath, playwrightCorePath, chromiumPath };
  return { ...normalized,
    runtimeDigest: createHash('sha256').update(JSON.stringify({
      config: normalized, runner: playwrightHtmlRunnerDigest,
    })).digest('hex') };
}

function validRelativePath(path: unknown): path is string {
  return typeof path === 'string' && path.length > 0 && path.length <= 512
    && !/[\\\0\r\n:]/.test(path) && !path.startsWith('/')
    && path.split('/').every(part => part && part !== '.' && part !== '..' && part !== '.git');
}

function validSelector(selector: unknown): selector is string {
  return typeof selector === 'string' && selector.length > 0 && selector.length <= 256
    && !/[<>\0\r\n]/.test(selector) && !/\b(?:xpath|text|role|label|placeholder|testid)=/i.test(selector)
    && !selector.includes('>>');
}

export function validatePlaywrightHtmlManifest(value: unknown, expectedOutputs: readonly string[]): PlaywrightHtmlManifest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Manifest Playwright HTML debe ser un objeto JSON.');
  const manifest = value as Record<string, unknown>;
  if (Object.keys(manifest).sort().join(',') !== 'assertions,target,version' || manifest.version !== 1
    || !validRelativePath(manifest.target) || !manifest.target.toLowerCase().endsWith('.html')) {
    throw new Error('Manifest Playwright HTML inválido; se requiere version=1 y un target HTML relativo.');
  }
  const target = manifest.target;
  if (!expectedOutputs.some(output => target === output || target.startsWith(`${output}/`))) {
    throw new Error('El target HTML debe estar dentro de expected_outputs autorizados.');
  }
  if (!Array.isArray(manifest.assertions) || manifest.assertions.length < 1 || manifest.assertions.length > 32) {
    throw new Error('El manifest requiere entre 1 y 32 assertions declarativas.');
  }
  const assertions = manifest.assertions.map((entry): HtmlAssertion => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('Assertion Playwright HTML inválida.');
    const assertion = entry as Record<string, unknown>;
    if (assertion.type === 'text' || assertion.type === 'title') {
      if (Object.keys(assertion).sort().join(',') !== 'type,value'
        || typeof assertion.value !== 'string' || !assertion.value.trim()
        || assertion.value.length > (assertion.type === 'text' ? 4000 : 512)) {
        throw new Error(`Assertion ${assertion.type} inválida.`);
      }
      return { type: assertion.type, value: assertion.value };
    }
    if (assertion.type === 'visible') {
      if (Object.keys(assertion).sort().join(',') !== 'selector,type' || !validSelector(assertion.selector)) {
        throw new Error('Assertion visible requiere un selector CSS acotado.');
      }
      return { type: 'visible', selector: assertion.selector };
    }
    if (assertion.type === 'count') {
      if (Object.keys(assertion).sort().join(',') !== 'expected,selector,type'
        || !validSelector(assertion.selector) || !Number.isInteger(assertion.expected)
        || (assertion.expected as number) < 0 || (assertion.expected as number) > 10_000) {
        throw new Error('Assertion count requiere selector CSS y conteo entero acotados.');
      }
      return { type: 'count', selector: assertion.selector, expected: assertion.expected as number };
    }
    throw new Error('Tipo de assertion Playwright HTML desconocido.');
  });
  return { version: 1, target: manifest.target, assertions };
}

export async function readPlaywrightHtmlManifest(
  workspace: string, artifactPath: string, expectedOutputs: readonly string[],
): Promise<PlaywrightHtmlManifest> {
  if (!/^tests\/sdd\/[a-f0-9-]{36}\/[1-9][0-9]*\/test_[a-f0-9]{32}\.json$/.test(artifactPath)) {
    throw new Error('Ruta de manifest Playwright HTML fuera del contrato del host.');
  }
  let directory = await open(workspace, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    for (const component of artifactPath.split('/').slice(0, -1)) {
      const next = await open(`/proc/self/fd/${directory.fd}/${component}`,
        constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
      await directory.close();
      directory = next;
    }
    const file = await open(`/proc/self/fd/${directory.fd}/${artifactPath.split('/').at(-1)}`,
      constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const metadata = await file.stat();
      if (!metadata.isFile() || metadata.size > MAX_MANIFEST_BYTES) throw new Error('Manifest Playwright HTML excede el límite permitido.');
      const text = await file.readFile('utf8');
      return validatePlaywrightHtmlManifest(JSON.parse(text), expectedOutputs);
    } finally { await file.close(); }
  } finally { await directory.close(); }
}

export function playwrightHtmlRunnerArgs(
  artifactPath: string, expectedOutputs: readonly string[],
): string[] {
  return ['/runtime/node', '-e', PLAYWRIGHT_HTML_RUNNER, artifactPath, JSON.stringify(expectedOutputs)];
}

const PLAYWRIGHT_HTML_RUNNER = String.raw`const fs=require('node:fs'),path=require('node:path'),{pathToFileURL,fileURLToPath}=require('node:url');
const marker='__SDD_PLAYWRIGHT_HTML_RESULT__';
function result(tests_run,failures,errors,detail){process.stdout.write(marker+JSON.stringify({tests_run,failures,errors,detail})+'\n');process.exitCode=errors?2:failures?1:0;}
function validPath(value){return typeof value==='string'&&value.length>0&&value.length<=512&&!/[\\\0\r\n:]/.test(value)&&!value.startsWith('/')&&value.split('/').every(p=>p&&p!=='.'&&p!=='..'&&p!=='.git');}
function parse(value,outputs){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join(',')!=='assertions,target,version'||value.version!==1||!validPath(value.target)||!value.target.toLowerCase().endsWith('.html'))throw Error('invalid manifest');
 if(!outputs.some(output=>value.target===output||value.target.startsWith(output+'/')))throw Error('unauthorized target');
 if(!Array.isArray(value.assertions)||value.assertions.length<1||value.assertions.length>32)throw Error('invalid assertions');
 for(const a of value.assertions){
  if(!a||typeof a!=='object'||Array.isArray(a))throw Error('invalid assertion');
  if(a.type==='text'||a.type==='title'){if(Object.keys(a).sort().join(',')!=='type,value'||typeof a.value!=='string'||!a.value.trim()||a.value.length>(a.type==='text'?4000:512))throw Error('invalid text assertion');}
  else if(a.type==='visible'){if(Object.keys(a).sort().join(',')!=='selector,type'||typeof a.selector!=='string'||!a.selector||a.selector.length>256||/[<>\0\r\n]/.test(a.selector)||/\b(?:xpath|text|role|label|placeholder|testid)=/i.test(a.selector)||a.selector.includes('>>'))throw Error('invalid visible assertion');}
  else if(a.type==='count'){if(Object.keys(a).sort().join(',')!=='expected,selector,type'||typeof a.selector!=='string'||!a.selector||a.selector.length>256||/[<>\0\r\n]/.test(a.selector)||/\b(?:xpath|text|role|label|placeholder|testid)=/i.test(a.selector)||a.selector.includes('>>')||!Number.isInteger(a.expected)||a.expected<0||a.expected>10000)throw Error('invalid count assertion');}
  else throw Error('unknown assertion');
 }
 return value;
}
function safeTarget(root,relative){
 let current=root;
 for(const part of relative.split('/')){
  current=path.join(current,part);
  const stat=fs.lstatSync(current);
  if(stat.isSymbolicLink())throw Error('symlink target');
  if(current!==path.join(root,...relative.split('/'))&&!stat.isDirectory())throw Error('target parent is not a directory');
  if(current===path.join(root,...relative.split('/'))&&!stat.isFile())throw Error('target is not a regular file');
 }
 return current;
}
(async()=>{
 try{
  const workspace='/workspace',manifestPath=process.argv[1],outputs=JSON.parse(process.argv[2]);
  if(!Array.isArray(outputs)||outputs.some(x=>!validPath(x)))throw Error('invalid host output scope');
  const manifest=parse(JSON.parse(fs.readFileSync(path.join(workspace,manifestPath),'utf8')),outputs);
  let target;
  try{target=safeTarget(workspace,manifest.target);}
  catch(error){if(error&&error.code==='ENOENT'){result(1,1,0,'target_missing');return;}throw error;}
  const {chromium}=require('playwright');
  const browser=await chromium.launch({headless:true,executablePath:'/runtime/browser/chrome',args:['--no-sandbox','--disable-dev-shm-usage','--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--disable-default-apps','--disable-extensions','--host-resolver-rules=MAP * ~NOTFOUND']});
  try{
   const context=await browser.newContext({serviceWorkers:'block'});
   const targetUrl=pathToFileURL(target).href;
   await context.route('**/*',route=>{
    const request=route.request(),url=request.url();
    if(request.isNavigationRequest()&&url===targetUrl)return route.continue();
    return route.abort();
   });
   const page=await context.newPage();page.setDefaultTimeout(5000);
   await page.goto(targetUrl,{waitUntil:'networkidle',timeout:15000});
   let failures=0;
   for(const a of manifest.assertions){
    let passed=false;
    if(a.type==='title')passed=await page.title()===a.value;
    else if(a.type==='text')passed=(await page.locator('body').innerText()).includes(a.value);
    else if(a.type==='visible'){const locator=page.locator(a.selector);passed=await locator.count()>0&&await locator.first().isVisible();}
    else {passed=await page.locator(a.selector).count()===a.expected;}
    if(!passed)failures++;
   }
   await context.close();result(manifest.assertions.length,failures,0,'assertions');
  }finally{await browser.close();}
 }catch(error){process.stderr.write(String(error&&error.stack||error)+'\n');result(1,0,1,'infrastructure');}
})();`;

export const playwrightHtmlRunnerDigest = createHash('sha256').update(PLAYWRIGHT_HTML_RUNNER).digest('hex');
