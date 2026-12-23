#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const packRoot = path.resolve(repo, process.argv[2] ?? 'target/npm-pack');
const manifestFile = path.join(packRoot, 'manifest.json');
assert.ok(existsSync(manifestFile), `missing ${manifestFile}; run node scripts/packages/pack.mjs first`);
const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));

const expectedNames = {
  'epiora-explain': '@epiora/explain',
  'epiora-tools': '@epiora/tools',
  'epiora-mcp': '@epiora/mcp',
  'epiora-cli': '@epiora/cli',
};

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function npmCli() {
  const exeDir = path.dirname(process.execPath);
  const candidates = [
    path.join(exeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.resolve(exeDir, '../lib/node_modules/npm/bin/npm-cli.js'),
    path.resolve(exeDir, '../node_modules/npm/bin/npm-cli.js'),
    '/usr/local/lib/node_modules/npm/bin/npm-cli.js',
    '/usr/share/nodejs/npm/bin/npm-cli.js',
  ];
  const found = candidates.find((file) => existsSync(file));
  assert.ok(found, `npm-cli.js not found beside ${process.execPath}`);
  return found;
}

function runNpm(args, cwd) {
  const out = spawnSync(process.execPath, [npmCli(), ...args], {
    cwd,
    encoding: 'utf8',
    env: process.env,
    timeout: 180_000,
  });
  if (out.status !== 0) {
    throw new Error(`npm ${args.join(' ')} failed in ${cwd}\nstdout:\n${out.stdout}\nstderr:\n${out.stderr}`);
  }
  return out;
}

for (const [dir, expected] of Object.entries(expectedNames)) {
  const pkg = readJson(path.join(repo, 'packages', dir, 'package.json'));
  assert.equal(pkg.name, expected, `${dir} has not been renamed`);
  assert.equal(pkg.license, 'AGPL-3.0-only', `${dir} licence`);
  assert.equal(pkg.engines?.node, '>=24', `${dir} engines.node`);
  assert.ok(Array.isArray(pkg.files), `${dir} files must be explicit`);
  assert.equal(manifest[dir]?.name, expected, `${dir} tarball name`);
}
for (const dir of ['epiora-tools', 'epiora-mcp', 'epiora-cli']) {
  const pkg = readJson(path.join(repo, 'packages', dir, 'package.json'));
  assert.notEqual(pkg.private, true, `${dir} must be publishable`);
  assert.equal(pkg.repository?.url, 'git+https://github.com/dorrabbkhan/Epiora.git', `${dir} provenance repository`);
}
const explainPkg = readJson(path.join(repo, 'packages', 'epiora-explain', 'package.json'));
const toolsPkg = readJson(path.join(repo, 'packages', 'epiora-tools', 'package.json'));
assert.equal(explainPkg.private, true, 'epiora-explain is internal and must stay private');
assert.ok(toolsPkg.bundleDependencies?.includes('@epiora/explain'), '@epiora/tools must bundle its private explain package');

const publicTarballs = ['epiora-tools', 'epiora-mcp', 'epiora-cli'].map((dir) => {
  const tarball = manifest[dir].tarball;
  assert.ok(existsSync(tarball), `missing tarball ${tarball}`);
  return tarball;
});

const install = mkdtempSync(path.join(tmpdir(), 'epiora-npx-smoke-'));
writeFileSync(
  path.join(install, 'package.json'),
  `${JSON.stringify({ name: 'epiora-npx-smoke', private: true, version: '0.0.0', type: 'module' }, null, 2)}\n`,
);
runNpm(['install', ...publicTarballs, '--no-audit', '--no-fund'], install);

const fixtureDir = path.join(install, 'fixture-input');
mkdirSync(fixtureDir, { recursive: true });
copyFileSync(path.join(repo, 'fixtures', 'data', 'oswego.csv'), path.join(fixtureDir, 'oswego.csv'));
copyFileSync(
  path.join(repo, 'fixtures', 'legacy', 'samples', 'ei7', 'Sample', 'Sample.mdb'),
  path.join(fixtureDir, 'Sample.mdb'),
);
const blocker = path.join(install, 'network-block.mjs');
copyFileSync(path.join(repo, 'packages', 'epiora-mcp', 'test', 'network-block.mjs'), blocker);
await import(pathToFileURL(blocker).href);

const requireFromInstall = createRequire(path.join(install, 'package.json'));
async function installedModule(specifier) {
  const resolved = requireFromInstall.resolve(specifier);
  return import(pathToFileURL(resolved).href);
}

const { Client } = await installedModule('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = await installedModule('@modelcontextprotocol/sdk/client/stdio.js');

function inheritedEnv() {
  return Object.fromEntries(Object.entries(process.env).filter(([key, value]) => {
    const lower = key.toLowerCase();
    return typeof value === 'string' && !(lower.startsWith('npm_config_') && lower.includes('proxy'));
  }));
}

function npxInvocation(args) {
  if (process.platform === 'win32') return { command: 'cmd.exe', args: ['/d', '/s', '/c', 'npx', ...args] };
  return { command: 'npx', args };
}

const env = inheritedEnv();
env.NODE_OPTIONS = `--import=${pathToFileURL(blocker).href}`;

const mcpNpx = npxInvocation(['--no-install', '@epiora/mcp', '--allow', fixtureDir]);
const transport = new StdioClientTransport({
  command: mcpNpx.command,
  args: mcpNpx.args,
  env,
  cwd: install,
  stderr: 'pipe',
});
let serverStderr = '';
transport.stderr?.on('data', (chunk) => {
  serverStderr += chunk.toString();
});
const client = new Client({ name: 'epiora-npx-smoke', version: '0' }, { capabilities: {} });
const serverProcess = { state: 'not spawned', code: null, signal: null, error: null };
const startTransport = transport.start.bind(transport);
transport.start = () => {
  const pending = startTransport();
  const child = transport._process;
  if (child) {
    serverProcess.state = 'spawned';
    child.once('error', (error) => {
      serverProcess.error = error instanceof Error ? error.message : String(error);
    });
    child.once('exit', (code, signal) => {
      serverProcess.state = 'exited';
      serverProcess.code = code;
      serverProcess.signal = signal;
    });
  }
  return pending;
};

function mcpDiagnostics() {
  return [
    `MCP server process state: ${serverProcess.state}`,
    `MCP server exit code: ${serverProcess.code ?? '<none>'}`,
    `MCP server exit signal: ${serverProcess.signal ?? '<none>'}`,
    `MCP server spawn error: ${serverProcess.error ?? '<none>'}`,
    `MCP server stderr:\n${serverStderr || '<empty>'}`,
  ].join('\n');
}

async function mcpStep(step, operation) {
  try {
    return await operation();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`MCP ${step} failed: ${message}\n${mcpDiagnostics()}`);
  }
}

try {
  await mcpStep('connect', () => client.connect(transport));
  const listed = await mcpStep('listTools', () => client.listTools());
  assert.ok(listed.tools.some((tool) => tool.name === 'run_calculator'), 'run_calculator missing from npx MCP server');

  const described = await mcpStep('describe_calculator', () => client.callTool({ name: 'describe_calculator', arguments: { id: 'proportion' } }));
  assert.notEqual(described.isError, true, `describe_calculator failed: ${JSON.stringify(described.content)}`);
  assert.equal(described.structuredContent.result.id, 'proportion');

  for (const file of ['oswego.csv', 'Sample.mdb']) {
    const opened = await mcpStep(`open_file ${file}`, () => client.callTool({ name: 'open_file', arguments: { path: path.join(fixtureDir, file) } }));
    assert.notEqual(opened.isError, true, `open_file ${file} failed: ${JSON.stringify(opened.content)}`);
    assert.ok(opened.structuredContent.result.datasets.length > 0, `open_file ${file} returned no dataset`);
  }
} finally {
  await client.close().catch(() => {});
}
assert.equal(serverStderr, '', `npx MCP server wrote stderr:\n${serverStderr}`);

const corpusCase = readJson(path.join(repo, 'fixtures', 'calc', 'proportion', 'finite_population.json'));
const calcPairs = Object.entries(corpusCase.inputs).map(([key, value]) => [key, String(value)]);
const cliNpx = npxInvocation([
  '--no-install',
  'epiora',
  'calc',
  'proportion',
  ...calcPairs.flatMap(([key, value]) => ['--in', `${key}=${value}`]),
]);
const cli = spawnSync(cliNpx.command, cliNpx.args, {
  cwd: install,
  env,
  encoding: 'utf8',
  timeout: 180_000,
});
function calcDiagnostics(prefix) {
  return [
    prefix,
    `epiora calc status: ${cli.status ?? '<none>'}`,
    `epiora calc signal: ${cli.signal ?? '<none>'}`,
    `epiora calc spawn error: ${cli.error ? cli.error.message : '<none>'}`,
    `epiora calc stdout:\n${cli.stdout || '<empty>'}`,
    `epiora calc stderr:\n${cli.stderr || '<empty>'}`,
  ].join('\n');
}

assert.equal(cli.status, 0, calcDiagnostics('epiora calc failed'));
let envelope;
try {
  envelope = JSON.parse(cli.stdout);
} catch (error) {
  throw new Error(calcDiagnostics('epiora calc stdout was not JSON'), { cause: error });
}
assert.ok(envelope.result, 'epiora calc envelope has no result');
assert.ok(envelope.receipt, 'epiora calc envelope has no receipt');
assert.equal(typeof envelope.explain, 'string');
console.log(`npx smoke passed in ${install}: MCP tools ${expectedNames['epiora-mcp']}, CLI calc proportion`);
