import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { enumerateOcrCandidates, findGlobalOcrPath, validateOcrPath } from '../lib/detect.js';
import { checkHealth } from '../lib/health.js';

const VERSION_OUTPUT = [
  'open-code-review v1.15.2 (e5fa828b) linux/amd64',
  'built at: 2026-12-25T13:54:32Z',
  'https://github.com/alibaba/open-code-review',
  '',
].join('\n');

const HOST_BIN = process.platform === 'win32' ? 'opencodereview.exe' : 'opencodereview';

function tempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocr-detect-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function emptyHome(root) {
  const home = path.join(root, 'home');
  fs.mkdirSync(home, { recursive: true });
  return home;
}

function writeFakeBinary(file, { executable = true } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'fake native OCR binary\n');
  fs.chmodSync(file, executable ? 0o755 : 0o644);
  return file;
}

function writeShim(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
}

test('finds a native binary directly in a PATH directory', t => {
  const root = tempRoot(t);
  const binDir = path.join(root, 'bin');
  const fake = writeFakeBinary(path.join(binDir, HOST_BIN));
  // Host platform (not injected 'linux'): PATH splitting must match the
  // tempdir path shape of the machine running the test (C:\... on Windows).
  const options = { env: { PATH: binDir }, platform: process.platform, arch: process.arch, homedir: emptyHome(root) };
  assert.deepEqual(enumerateOcrCandidates(options), [fake]);
  assert.equal(findGlobalOcrPath(options), fake);
});

test('follows .cmd shim text to a native sibling outside the standard roots', t => {
  const root = tempRoot(t);
  const globalDir = path.join(root, 'global');
  const native = writeFakeBinary(path.join(root, 'vendor', 'opencodereview.exe'));
  writeShim(path.join(globalDir, 'ocr.cmd'), '@ECHO off\r\n"%dp0%\\..\\vendor\\opencodereview.exe" %*\r\n');
  const options = { env: { PATH: globalDir }, platform: 'win32', arch: 'x64', homedir: emptyHome(root) };
  assert.deepEqual(enumerateOcrCandidates(options), [native]);
});

test('derives the native sibling from a shim referencing open-code-review/bin/ocr.js', t => {
  const root = tempRoot(t);
  const prefix = path.join(root, 'prefix');
  const binDir = path.join(prefix, 'bin');
  const native = writeFakeBinary(path.join(
    prefix, 'lib', 'node_modules', '@alibaba-group', 'ocr-win32-x64', 'bin', 'opencodereview.exe',
  ));
  writeShim(
    path.join(binDir, 'ocr.cmd'),
    '@ECHO off\r\nCALL node "%dp0%\\..\\lib\\node_modules\\@alibaba-group\\open-code-review\\bin\\ocr.js" %*\r\n',
  );
  const options = { env: { PATH: binDir }, platform: 'win32', arch: 'x64', homedir: emptyHome(root) };
  assert.deepEqual(enumerateOcrCandidates(options), [native]);
});

test('follows a PATH symlink to ocr.js to the native platform sibling', t => {
  if (process.platform === 'win32') return t.skip('symlink fixture needs POSIX symlinks');
  const root = tempRoot(t);
  const prefix = path.join(root, 'prefix');
  const launcher = path.join(
    prefix, 'lib', 'node_modules', '@alibaba-group', 'open-code-review', 'bin', 'ocr.js',
  );
  const native = writeFakeBinary(path.join(
    prefix, 'lib', 'node_modules', '@alibaba-group', 'ocr-linux-x64', 'bin', 'opencodereview',
  ));
  writeShim(launcher, '#!/usr/bin/env node\n');
  const binDir = path.join(prefix, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  fs.symlinkSync(launcher, path.join(binDir, 'ocr'));
  const options = { env: { PATH: binDir }, platform: 'linux', arch: 'x64', homedir: emptyHome(root) };
  // Symlink following resolves through realpath (/var -> /private/var on macOS).
  assert.deepEqual(enumerateOcrCandidates(options), [fs.realpathSync(native)]);
});

test('.cmd/.bat/.ps1 and other non-native names are rejected as the final binary', t => {
  const root = tempRoot(t);
  for (const name of ['ocr.cmd', 'ocr.bat', 'ocr.ps1', 'opencodereview.cmd', 'opencodereview.ps1', 'opencodereview.js', 'ocr.js', 'ocr', 'ocr.exe']) {
    const verdict = validateOcrPath(path.join(root, name), { platform: 'win32' });
    assert.equal(verdict.ok, false, name);
    assert.match(verdict.reason, /must be named opencodereview\.exe/, name);
  }
  for (const name of ['ocr.cmd', 'ocr.ps1', 'opencodereview.js', 'ocr']) {
    const verdict = validateOcrPath(path.join(root, name), { platform: 'linux' });
    assert.equal(verdict.ok, false, name);
  }

  // A shim whose referenced native binary does not exist yields no candidate;
  // the shim itself is never returned.
  const globalDir = path.join(root, 'global');
  writeShim(path.join(globalDir, 'ocr.cmd'), '@ECHO off\r\n"%dp0%\\node_modules\\@alibaba-group\\ocr-win32-x64\\bin\\opencodereview.exe" %*\r\n');
  const options = { env: { PATH: globalDir }, platform: 'win32', arch: 'x64', homedir: emptyHome(root) };
  assert.deepEqual(enumerateOcrCandidates(options), []);
});

test('validation rejects relative, NUL, empty, missing, directory and non-executable paths', t => {
  const root = tempRoot(t);
  assert.equal(validateOcrPath('relative/opencodereview').ok, false);
  assert.match(validateOcrPath('relative/opencodereview').reason, /absolute/);
  assert.equal(validateOcrPath('./opencodereview').ok, false);
  assert.equal(validateOcrPath('opencodereview').ok, false);
  assert.equal(validateOcrPath('').ok, false);
  assert.equal(validateOcrPath('   ').ok, false);
  assert.equal(validateOcrPath(null).ok, false);
  assert.equal(validateOcrPath(42).ok, false);
  assert.match(validateOcrPath(`${root}\0/opencodereview`).reason, /NUL/);
  assert.match(validateOcrPath(path.join(root, 'missing', HOST_BIN)).reason, /does not exist/);

  const dirCandidate = path.join(root, 'dir', HOST_BIN);
  fs.mkdirSync(dirCandidate, { recursive: true });
  assert.match(validateOcrPath(dirCandidate).reason, /not a regular file/);

  if (process.platform !== 'win32') {
    const notExecutable = writeFakeBinary(path.join(root, 'bin', 'opencodereview'), { executable: false });
    assert.match(validateOcrPath(notExecutable).reason, /not executable/);
    const executable = writeFakeBinary(path.join(root, 'bin2', 'opencodereview'));
    assert.deepEqual(validateOcrPath(executable), { ok: true, path: executable });
  }
});

test('returns empty when no global candidate exists', t => {
  const root = tempRoot(t);
  const emptyBin = path.join(root, 'empty-bin');
  fs.mkdirSync(emptyBin, { recursive: true });
  const options = { env: { PATH: emptyBin }, platform: process.platform, arch: process.arch, homedir: emptyHome(root) };
  assert.deepEqual(enumerateOcrCandidates(options), []);
  assert.equal(findGlobalOcrPath(options), '');
});

test('checkHealth appends a global-candidate hint without changing bundled semantics', async t => {
  const root = tempRoot(t);
  const exec = { signal: new AbortController().signal };
  const runOk = async () => ({ exitCode: 0, signal: null, stdout: VERSION_OUTPUT, stderr: '' });
  const candidate = path.join(root, 'global', 'opencodereview');

  const plain = await checkHealth({
    config: {}, run: runOk, cwd: root, exec,
    findGlobalCandidate: () => '',
  });
  assert.equal(plain.status, 'ok');
  assert.equal(plain.source, 'bundled');
  assert.equal(plain.version, 'v1.15.2');
  assert.equal(plain.detail, `Open Code Review v1.15.2 (bundled) is runnable: ${plain.executable}`);
  assert.ok(!plain.detail.includes('Hint:'));

  const hinted = await checkHealth({
    config: {}, run: runOk, cwd: root, exec,
    findGlobalCandidate: () => candidate,
  });
  assert.equal(hinted.status, plain.status);
  assert.equal(hinted.source, 'bundled');
  assert.equal(hinted.version, plain.version);
  assert.equal(hinted.executable, plain.executable);
  assert.equal(
    hinted.detail,
    `${plain.detail} Hint: a global Open Code Review binary was found at ${candidate}; set ocrPath to use it for managed review instead of the bundled binary.`,
  );

  const failing = await checkHealth({
    config: {},
    run: async () => ({ exitCode: 2, signal: null, stdout: '', stderr: 'broken binary' }),
    cwd: root, exec,
    findGlobalCandidate: () => candidate,
  });
  assert.equal(failing.status, 'error');
  assert.match(failing.detail, /exit 2/);
  assert.match(failing.detail, /Hint: a global Open Code Review binary was found at /);
});

test('checkHealth shows no hint when ocrPath is set or detection fails', async t => {
  const root = tempRoot(t);
  const exec = { signal: new AbortController().signal };
  const runOk = async () => ({ exitCode: 0, signal: null, stdout: VERSION_OUTPUT, stderr: '' });
  const candidate = path.join(root, 'global', 'opencodereview');

  const custom = await checkHealth({
    config: { ocrPath: process.execPath }, run: runOk, cwd: root, exec,
    findGlobalCandidate: () => candidate,
  });
  assert.equal(custom.status, 'ok');
  assert.equal(custom.source, 'custom');
  assert.ok(!custom.detail.includes('Hint:'));

  const detectorThrows = await checkHealth({
    config: {}, run: runOk, cwd: root, exec,
    findGlobalCandidate: () => { throw new Error('detector exploded'); },
  });
  assert.equal(detectorThrows.status, 'ok');
  assert.ok(!detectorThrows.detail.includes('Hint:'));
});

test('a symlink named opencodereview resolving to a JS launcher is rejected', t => {
  if (process.platform === 'win32') return t.skip('symlink fixture needs POSIX symlinks');
  const root = tempRoot(t);
  const launcher = writeFakeBinary(path.join(root, 'bin', 'ocr.js'));
  const linkDir = path.join(root, 'link');
  fs.mkdirSync(linkDir, { recursive: true });
  const link = path.join(linkDir, 'opencodereview');
  fs.symlinkSync(launcher, link);
  const verdict = validateOcrPath(link);
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /resolves to ocr\.js/);
});

test('win32 validation rejects drive-relative paths', t => {
  const verdict = validateOcrPath('C:opencodereview.exe', { platform: 'win32' });
  assert.equal(verdict.ok, false);
  assert.match(verdict.reason, /absolute/);
  // A drive-absolute path passes the absoluteness check (then fails existence here).
  assert.match(validateOcrPath('C:\\bin\\opencodereview.exe', { platform: 'win32' }).reason, /does not exist/);
});

test('follows %~dp0 without a separator and $basedir shim tokens', t => {
  const root = tempRoot(t);
  const globalDir = path.join(root, 'global');
  const native = writeFakeBinary(path.join(
    globalDir, 'node_modules', '@alibaba-group', 'ocr-win32-x64', 'bin', 'opencodereview.exe',
  ));
  writeShim(path.join(globalDir, 'ocr.cmd'), '"%~dp0node_modules/@alibaba-group/ocr-win32-x64/bin/opencodereview.exe" %*\n');
  const options = { env: { PATH: globalDir }, platform: 'win32', arch: 'x64', homedir: emptyHome(root) };
  assert.deepEqual(enumerateOcrCandidates(options), [native]);

  const root2 = tempRoot(t);
  const global2 = path.join(root2, 'global');
  const native2 = writeFakeBinary(path.join(
    global2, 'node_modules', '@alibaba-group', 'ocr-win32-x64', 'bin', 'opencodereview.exe',
  ));
  writeShim(path.join(global2, 'ocr.ps1'), '"$basedir/node_modules/@alibaba-group/ocr-win32-x64/bin/opencodereview.exe"\n');
  const options2 = { env: { PATH: global2 }, platform: 'win32', arch: 'x64', homedir: emptyHome(root2) };
  assert.deepEqual(enumerateOcrCandidates(options2), [native2]);
});
