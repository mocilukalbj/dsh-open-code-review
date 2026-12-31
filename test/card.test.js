import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol';
import {
  OpenCodeReviewCardService,
  REMOTE_METHODS,
  SETTINGS_UNAVAILABLE_ERROR,
  buildApplyPatch,
  buildDisablePatch,
  cardDescriptors,
  inferInstallChannel,
  installCardRemote,
  isSettingsConflict,
  liveConfigView,
  readEnableManagedReview,
  readOcrPath,
  readProviderStatus,
  validateRemoteRequest,
} from '../lib/card.js';
import { Config, inject } from '../lib/index.js';

async function fakeBinary(t, segments = [process.platform === 'win32' ? 'opencodereview.exe' : 'opencodereview']) {
  const dir = await mkdtemp(path.join(tmpdir(), 'ocr-card-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const bin = path.join(dir, ...segments);
  await mkdir(path.dirname(bin), { recursive: true });
  await writeFile(bin, '#!/bin/sh\necho fake\n');
  await chmod(bin, 0o755);
  return { dir, bin };
}

function fakeRunnerFactory(behaviour = {}) {
  const calls = [];
  const makeRunner = cfg => async (argv) => {
    calls.push({ argv: [...argv], ocrPath: cfg.ocrPath });
    if (argv[0] === 'llm') {
      if (behaviour.llmError) throw new Error(behaviour.llmError);
      return behaviour.llmStdout ?? 'connected to provider';
    }
    if (behaviour.failVersionFor === cfg.ocrPath) {
      return { exitCode: 1, signal: null, stdout: '', stderr: 'boom permission denied' };
    }
    return { exitCode: 0, signal: null, stdout: 'open-code-review v9.9.9 (abc123) linux/amd64\n', stderr: '' };
  };
  return { makeRunner, calls };
}

function fakeSettings(behaviour = {}) {
  const calls = [];
  return {
    calls,
    update: async (ns, patch, revision) => {
      calls.push({ ns, patch, revision });
      if (behaviour.conflict) {
        const error = new Error('revision mismatch');
        error.name = 'SettingsConflictError';
        error.code = 'SETTINGS_CONFLICT';
        throw error;
      }
      if (behaviour.updateError) throw new Error(behaviour.updateError);
    },
    describe: () => [{ ns: 'open-code-review', revision: behaviour.revision ?? 7 }],
  };
}

async function makeService(t, deps = {}) {
  const ctx = new Context();
  t.after(async () => { await ctx.dispose?.(); });
  const svc = installCardRemote(ctx, deps);
  assert.ok(svc instanceof OpenCodeReviewCardService);
  return { ctx, svc };
}

test('volatile config fields: only ocrPath and enableManagedReview are volatile', () => {
  assert.deepEqual(inject, ['tools', 'skills', 'subprocess', 'sandboxPolicy', 'sandbox']);
  assert.equal(Config.dict.ocrPath.meta.volatile, true);
  assert.equal(Config.dict.enableManagedReview.meta.volatile, true);
  assert.equal(Config.dict.ocrHome.meta.volatile, undefined);
  assert.equal(Config.dict.delegateTimeoutMs.meta.volatile, undefined);
});

test('volatile readers tolerate plain configs, volatile refs, and broken refs', () => {
  assert.equal(readOcrPath({ ocrPath: '/x/opencodereview' }), '/x/opencodereview');
  assert.equal(readOcrPath({ ocrPath: { get: () => '/y/opencodereview' } }), '/y/opencodereview');
  assert.equal(readOcrPath({}), '');
  assert.equal(readOcrPath(null), '');
  assert.equal(readOcrPath({ ocrPath: { get: () => { throw new Error('gone'); } } }), '');
  assert.equal(readOcrPath({ ocrPath: 42 }), '');
  assert.equal(readEnableManagedReview({ enableManagedReview: true }), true);
  assert.equal(readEnableManagedReview({ enableManagedReview: { get: () => true } }), true);
  assert.equal(readEnableManagedReview({ enableManagedReview: { get: () => false } }), false);
  assert.equal(readEnableManagedReview({}), false);
});

test('liveConfigView reads volatile fields per access and snapshots plain fields', () => {
  let current = '/one/opencodereview';
  const config = {
    ocrPath: { get: () => current },
    enableManagedReview: { get: () => false },
    delegateTimeoutMs: 1234,
  };
  const view = liveConfigView(config);
  assert.equal(view.ocrPath, '/one/opencodereview');
  current = '/two/opencodereview';
  assert.equal(view.ocrPath, '/two/opencodereview');
  assert.equal(view.enableManagedReview, false);
  assert.equal(view.delegateTimeoutMs, 1234);
  assert.equal({ ...view }.ocrPath, '/two/opencodereview');
});

test('request validation, patches, conflict detection, channel inference, descriptors', () => {
  assert.deepEqual(validateRemoteRequest(undefined, ['path']), { ok: true, request: {} });
  assert.equal(validateRemoteRequest('x', []).ok, false);
  assert.equal(validateRemoteRequest([], []).ok, false);
  assert.equal(validateRemoteRequest({ nope: 1 }, ['path']).error, 'unknown request field: nope');
  assert.deepEqual(buildApplyPatch('/x/opencodereview'), { ocrPath: '/x/opencodereview', enableManagedReview: true });
  assert.deepEqual(buildDisablePatch(), { enableManagedReview: false });
  const conflict = new Error('stale');
  conflict.code = 'SETTINGS_CONFLICT';
  assert.equal(isSettingsConflict(conflict), true);
  assert.equal(isSettingsConflict(new Error('other')), false);
  assert.equal(inferInstallChannel('/home/u/.nvm/lib/node_modules/@alibaba-group/ocr-linux-x64/bin/opencodereview'), 'npm');
  assert.equal(inferInstallChannel('/opt/homebrew/Cellar/open-code-review/1.0/bin/opencodereview'), 'brew');
  assert.equal(inferInstallChannel('/usr/local/bin/opencodereview'), 'unknown');
  const descriptors = cardDescriptors();
  assert.deepEqual(descriptors.map(d => d.method), REMOTE_METHODS);
  assert.equal(descriptors[0].id, 'dsh-open-code-review#openCodeReview/probe');
  assert.equal(descriptors[0].parameters[0].name, 'request');
  const codec = descriptors[0].parameters[0].codec;
  assert.equal(codec.mode, 'strict');
  assert.equal(codec.typeSymbol, 'dsh-open-code-review#openCodeReview/probe-request');
  assert.equal(codec.create().parse({ manualPath: '/x' }).manualPath, '/x');
  assert.throws(() => codec.create().parse({ bogus: 1 }), /unknown request field/);
  assert.throws(() => codec.create().parse('x'), /must be an object/);
  for (const descriptor of descriptors) assert.equal(descriptor.parameters[0].codec.mode, 'strict', descriptor.method);
});

test('provider status is read-only, whitelists names, and never returns key values', async t => {
  const { dir } = await fakeBinary(t);
  const home = path.join(dir, 'home');
  await mkdir(path.join(home, '.opencodereview'), { recursive: true });
  await writeFile(path.join(home, '.opencodereview', 'config.json'), JSON.stringify({
    provider: 'anthropic',
    model: 'claude-test',
    providers: { anthropic: { api_key: 'sk-secretvalue123' } },
  }));
  const status = readProviderStatus({ config: {}, homedir: home });
  assert.equal(status.configured, true);
  assert.equal(status.provider, 'anthropic');
  assert.equal(status.model, 'claude-test');
  assert.ok(status.configPath.endsWith(path.join('.opencodereview', 'config.json')));
  assert.ok(!JSON.stringify(status).includes('sk-secretvalue123'));

  const missing = readProviderStatus({ config: {}, homedir: path.join(dir, 'empty') });
  assert.equal(missing.configured, false);
  assert.match(missing.detail, /Delegate mode is unaffected/);

  const badHome = path.join(dir, 'bad');
  await mkdir(path.join(badHome, '.opencodereview'), { recursive: true });
  await writeFile(path.join(badHome, '.opencodereview', 'config.json'), 'not json');
  assert.equal(readProviderStatus({ config: {}, homedir: badHome }).configured, false);

  const relative = readProviderStatus({ config: { ocrHome: 'relative/home' }, homedir: home });
  assert.equal(relative.configured, false);
  assert.equal(relative.configPath, '');
  assert.match(relative.detail, /ocrHome/);
});

test('remote service registers all six methods and skips silently without reflect.provide', async t => {
  const { ctx, svc } = await makeService(t, {});
  assert.deepEqual(remoteMethods(svc), REMOTE_METHODS.map(method => ({ method, invocation: { kind: 'direct' } })));
  assert.equal(typeof ctx.get('openCodeReview', false)?.probe, 'function');
  assert.equal(installCardRemote({}, {}), undefined);
  assert.equal(installCardRemote(null, {}), undefined);
});

test('probe confirms candidates through the sandboxed runner and reports current config', async t => {
  const { bin } = await fakeBinary(t, ['node_modules', '@alibaba-group', 'ocr-linux-x64', 'bin', process.platform === 'win32' ? 'opencodereview.exe' : 'opencodereview']);
  const { makeRunner, calls } = fakeRunnerFactory();
  const { svc } = await makeService(t, {
    config: { ocrPath: { get: () => '' }, enableManagedReview: { get: () => false }, delegateTimeoutMs: 60000 },
    makeRunner,
    enumerateCandidates: () => [bin],
  });
  const probed = await svc.probe({});
  assert.equal(probed.candidates.length, 1);
  assert.equal(probed.candidates[0].path, bin);
  assert.equal(probed.candidates[0].version, 'v9.9.9');
  assert.equal(probed.candidates[0].channel, 'npm');
  assert.deepEqual(probed.current, { ocrPath: '', enableManagedReview: false });
  assert.deepEqual(calls[0].argv, ['--version']);

  const manual = await svc.probe({ manualPath: bin });
  assert.equal(manual.candidates.length, 1);

  const relative = await svc.probe({ manualPath: 'relative/opencodereview' });
  assert.deepEqual(relative.candidates, []);
  assert.match(relative.diagnostics[0], /absolute/);

  const badRequest = await svc.probe({ bogus: 1 });
  assert.match(badRequest.diagnostics[0], /unknown request field/);
  assert.equal((await svc.probe('nope')).diagnostics[0], 'request must be an object');
});

test('probe distinguishes sandbox denial from ordinary probe failure', async t => {
  const { bin } = await fakeBinary(t);
  const { svc: failing } = await makeService(t, {
    config: {},
    enumerateCandidates: () => [bin],
    makeRunner: fakeRunnerFactory({ failVersionFor: bin }).makeRunner,
  });
  const failed = await failing.probe({});
  assert.deepEqual(failed.candidates, []);
  assert.match(failed.diagnostics[0], /^probe failed: /);

  const { svc: denied } = await makeService(t, {
    config: {},
    enumerateCandidates: () => [bin],
    makeRunner: cfg => async () => ({ exitCode: 1, stdout: '', stderr: 'denied' }),
    checkHealth: async () => ({
      status: 'error',
      detail: '[sandbox: file access denied under workspace-write mode]',
      version: '',
    }),
  });
  const deniedResult = await denied.probe({});
  assert.match(deniedResult.diagnostics[0], /^sandbox-denied: /);
});

test('validate checks the native basename then probes --version', async t => {
  const { dir, bin } = await fakeBinary(t);
  const { svc } = await makeService(t, { config: {}, makeRunner: fakeRunnerFactory().makeRunner });
  assert.deepEqual(await svc.validate({ path: bin }), { ok: true, version: 'v9.9.9' });
  const shim = path.join(dir, 'ocr.cmd');
  await writeFile(shim, '@echo off');
  assert.equal((await svc.validate({ path: shim })).ok, false);
  assert.match((await svc.validate({ path: shim })).reason, /opencodereview/);
  assert.equal((await svc.validate({})).ok, false);
  assert.match((await svc.validate({})).reason, /path must be a string/);
  assert.equal((await svc.validate({ path: bin, extra: 1 })).ok, false);
});

test('llmTest runs the sandboxed llm test argv and redacts failures', async t => {
  const { dir, bin } = await fakeBinary(t);
  const okFactory = fakeRunnerFactory();
  const { svc } = await makeService(t, { config: { ocrPath: bin }, makeRunner: okFactory.makeRunner });
  const ok = await svc.llmTest({});
  assert.equal(ok.ok, true);
  assert.match(ok.detail, /connected/);
  assert.deepEqual(okFactory.calls[0].argv, ['llm', 'test']);

  const { svc: leaking } = await makeService(t, {
    config: {},
    makeRunner: fakeRunnerFactory({ llmError: 'failed api_key=sk-secretvalue123 end' }).makeRunner,
  });
  const failed = await leaking.llmTest({ path: bin });
  assert.equal(failed.ok, false);
  assert.ok(!failed.detail.includes('sk-secretvalue123'));
  assert.match(failed.detail, /\[redacted\]/);

  const shim = path.join(dir, 'ocr.cmd');
  await writeFile(shim, '@echo off');
  const badPath = await svc.llmTest({ path: shim });
  assert.equal(badPath.ok, false);
  assert.match(badPath.detail, /opencodereview/);
});

test('providerStatus method refuses unknown fields and otherwise delegates', async t => {
  const { dir } = await fakeBinary(t);
  const { svc } = await makeService(t, { config: {}, homedir: dir });
  assert.equal((await svc.providerStatus({})).configured, false);
  const bad = await svc.providerStatus({ extra: 1 });
  assert.equal(bad.configured, false);
  assert.match(bad.detail, /unknown request field/);
});

test('apply validates, probes, then persists ocrPath + enableManagedReview via settings', async t => {
  const { bin } = await fakeBinary(t);
  const settings = fakeSettings({ revision: 7 });
  const { svc } = await makeService(t, {
    config: {},
    makeRunner: fakeRunnerFactory().makeRunner,
    getSettings: () => settings,
  });
  const applied = await svc.apply({ ocrPath: bin, revision: 3 });
  assert.deepEqual(applied, { ok: true, revision: 7, reloadRequired: true, restartRequired: true });
  assert.deepEqual(settings.calls, [{
    ns: 'open-code-review',
    patch: { ocrPath: bin, enableManagedReview: true },
    revision: 3,
  }]);
});

test('probe reports the settings revision; apply never returns a stale one', async t => {
  const { bin } = await fakeBinary(t);
  const settings = fakeSettings({ revision: 7 });
  const { svc } = await makeService(t, {
    config: {},
    makeRunner: fakeRunnerFactory().makeRunner,
    getSettings: () => settings,
  });
  const probed = await svc.probe({ manualPath: bin });
  assert.equal(probed.candidates.length, 1);
  assert.equal(probed.revision, 7);
  settings.describe = () => { throw new Error('describe unavailable'); };
  const applied = await svc.apply({ ocrPath: bin, revision: 3 });
  assert.equal(applied.ok, true);
  assert.equal(applied.revision, undefined);
});

test('apply refuses bad input, probe failures, conflicts, and missing settings without writing', async t => {
  const { dir, bin } = await fakeBinary(t);
  const settings = fakeSettings();
  const { svc } = await makeService(t, {
    config: {},
    makeRunner: fakeRunnerFactory({ failVersionFor: bin }).makeRunner,
    getSettings: () => settings,
  });
  const shim = path.join(dir, 'ocr.cmd');
  await writeFile(shim, '@echo off');
  assert.equal((await svc.apply({ ocrPath: shim })).ok, false);
  assert.equal((await svc.apply({ ocrPath: bin, revision: -1 })).ok, false);
  assert.equal((await svc.apply({ ocrPath: bin, extra: 1 })).ok, false);
  const probeFailed = await svc.apply({ ocrPath: bin });
  assert.equal(probeFailed.ok, false);
  assert.equal(probeFailed.restartRequired, false);
  assert.deepEqual(settings.calls, []);

  const { svc: conflicting } = await makeService(t, {
    config: {},
    makeRunner: fakeRunnerFactory().makeRunner,
    getSettings: () => fakeSettings({ conflict: true }),
  });
  assert.deepEqual(await conflicting.apply({ ocrPath: bin, revision: 1 }), {
    ok: false,
    error: 'conflict: re-run probe and retry',
    reloadRequired: false,
    restartRequired: false,
  });

  const { svc: headless } = await makeService(t, {
    config: {},
    makeRunner: fakeRunnerFactory().makeRunner,
    getSettings: () => undefined,
  });
  const refused = await headless.apply({ ocrPath: bin });
  assert.equal(refused.ok, false);
  assert.equal(refused.error, SETTINGS_UNAVAILABLE_ERROR);
});

test('disable persists enableManagedReview=false and preserves ocrPath', async t => {
  const settings = fakeSettings({ revision: 9 });
  const { svc } = await makeService(t, {
    config: { ocrPath: '/global/opencodereview' },
    getSettings: () => settings,
  });
  const disabled = await svc.disable({ revision: 4 });
  assert.deepEqual(disabled, { ok: true, revision: 9, reloadRequired: true, restartRequired: true });
  assert.deepEqual(settings.calls, [{
    ns: 'open-code-review',
    patch: { enableManagedReview: false },
    revision: 4,
  }]);

  const { svc: headless } = await makeService(t, { config: {}, getSettings: () => undefined });
  const refused = await headless.disable({});
  assert.equal(refused.ok, false);
  assert.equal(refused.error, SETTINGS_UNAVAILABLE_ERROR);
  assert.equal((await headless.disable({ revision: 1.5 })).ok, false);
});
