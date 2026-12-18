#!/usr/bin/env node
import assert from 'node:assert/strict';
import { chmodSync, cpSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outRoot = path.resolve(repo, process.argv[2] ?? 'target/npm-pack');
const stageRoot = path.join(outRoot, 'stage');
const packDir = path.join(outRoot, 'packs');
const packageNames = ['epiora-explain', 'epiora-tools', 'epiora-mcp', 'epiora-cli'];
const wasmCrates = [
  'epiora-wasm',
  'epiora-import-wasm',
  'epiora-legacy-wasm',
  'epiora-lang-wasm',
  'epiora-bridge-wasm',
  'epiora-model-wasm',
];

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function copyFirstPartyPackage(source, destination, compiledRoot) {
  mkdirSync(destination, { recursive: true });
  copyFileSync(path.join(source, 'package.json'), path.join(destination, 'package.json'));
  const compiledSource = path.join(compiledRoot, path.basename(source), 'src');
  assert.ok(existsSync(compiledSource), `missing compiled sources ${compiledSource}`);
  cpSync(compiledSource, path.join(destination, 'src'), { recursive: true });
  const pkg = readJson(path.join(destination, 'package.json'));
  if (typeof pkg.exports?.['.'] === 'string') pkg.exports['.'] = pkg.exports['.'].replace(/\.ts$/, '.js');
  for (const [name, bin] of Object.entries(pkg.bin ?? {})) {
    pkg.bin[name] = bin.replace(/\.ts$/, '.js');
    chmodSync(path.join(destination, pkg.bin[name]), 0o755);
  }
  writeFileSync(path.join(destination, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
  if (existsSync(path.join(source, 'schemas'))) {
    cpSync(path.join(source, 'schemas'), path.join(destination, 'schemas'), { recursive: true });
  }
  for (const file of ['README.md', 'LICENSE', 'LICENCE']) {
    if (existsSync(path.join(source, file))) copyFileSync(path.join(source, file), path.join(destination, file));
  }
}

function tsPath(file) {
  return file.replaceAll(path.sep, '/');
}

function compilePackages() {
  const packagesRoot = path.join(repo, 'packages');
  const relative = (file) => tsPath(path.relative(outRoot, file));
  const config = {
    compilerOptions: {
      target: 'ES2022',
      lib: ['ES2022'],
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      strict: true,
      noUncheckedIndexedAccess: true,
      exactOptionalPropertyTypes: true,
      resolveJsonModule: true,
      skipLibCheck: true,
      types: ['node'],
      typeRoots: [relative(path.join(packagesRoot, 'node_modules', '@types'))],
      rewriteRelativeImportExtensions: true,
      rootDir: relative(packagesRoot),
      outDir: './compiled',
    },
    include: packageNames.map((name) => `${relative(path.join(packagesRoot, name, 'src'))}/**/*.ts`),
  };
  const configFile = path.join(outRoot, 'tsconfig.pack.json');
  writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
  const tsc = path.join(packagesRoot, 'node_modules', 'typescript', 'bin', 'tsc');
  assert.ok(existsSync(tsc), `missing ${tsc}; run npm ci in packages`);
  const out = spawnSync(process.execPath, [tsc, '-p', configFile], { cwd: repo, encoding: 'utf8', env: process.env });
  if (out.status !== 0) {
    throw new Error(`tsc packaging build failed\nstdout:\n${out.stdout}\nstderr:\n${out.stderr}`);
  }
  return path.join(outRoot, 'compiled');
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
  });
  if (out.status !== 0) {
    throw new Error(`npm ${args.join(' ')} failed in ${cwd}\nstdout:\n${out.stdout}\nstderr:\n${out.stderr}`);
  }
  return out;
}

function tarballName(pkg) {
  return `${pkg.name.replace(/^@/, '').replaceAll('/', '-')}-${pkg.version}.tgz`;
}

function copyWasm(stage) {
  for (const crate of wasmCrates) {
    const source = path.join(repo, 'crates', crate, 'pkg-node');
    const snake = crate.replaceAll('-', '_');
    for (const file of [`${snake}.js`, `${snake}_bg.wasm`]) {
      assert.ok(
        existsSync(path.join(source, file)),
        `missing ${path.join(source, file)}; run scripts/wasm-build.sh node-release ${crate}`,
      );
    }
    const destination = path.join(stage, 'wasm', crate);
    mkdirSync(destination, { recursive: true });
    for (const file of readdirSync(source)) {
      if (file !== 'package.json' && !file.endsWith('.js') && !file.endsWith('.wasm')) continue;
      copyFileSync(path.join(source, file), path.join(destination, file));
    }
  }
}

function stageTools(stage, compiledRoot) {
  copyWasm(stage);
  mkdirSync(path.join(stage, 'resources', 'docs'), { recursive: true });
  copyFileSync(
    path.join(repo, 'docs', 'v1.0-calculators.md'),
    path.join(stage, 'resources', 'docs', 'v1.0-calculators.md'),
  );
  cpSync(path.join(repo, 'app', 'public', 'mdb'), path.join(stage, 'resources', 'mdb'), { recursive: true });

  const explainSource = path.join(repo, 'packages', 'epiora-explain');
  const explainName = readJson(path.join(explainSource, 'package.json')).name;
  const parts = explainName.startsWith('@') ? explainName.split('/') : [explainName];
  assert.equal(parts.length <= 2, true, `unexpected package name ${explainName}`);
  copyFirstPartyPackage(explainSource, path.join(stage, 'node_modules', ...parts), compiledRoot);
}

rmSync(outRoot, { recursive: true, force: true });
mkdirSync(stageRoot, { recursive: true });
mkdirSync(packDir, { recursive: true });
const compiledRoot = compilePackages();

const manifest = {};
for (const name of packageNames) {
  const source = path.join(repo, 'packages', name);
  const stage = path.join(stageRoot, name);
  copyFirstPartyPackage(source, stage, compiledRoot);
  if (name === 'epiora-tools') stageTools(stage, compiledRoot);
  runNpm(['pack', '--pack-destination', packDir], stage);
  const pkg = readJson(path.join(stage, 'package.json'));
  const tarball = path.join(packDir, tarballName(pkg));
  assert.ok(existsSync(tarball), `npm pack did not produce ${tarball}`);
  manifest[name] = { name: pkg.name, version: pkg.version, tarball };
  console.log(`${name}: ${path.relative(repo, tarball)}`);
}
writeFileSync(path.join(outRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
