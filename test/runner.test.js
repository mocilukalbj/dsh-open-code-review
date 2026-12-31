import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createRunner, redact } from '../lib/runner.js';

function fixture(options = {}) {
  const events = [];
  const caller = new AbortController();
  const lifetime = new AbortController();
  const config = {
    ocrPath: process.execPath,
    ocrHome: options.ocrHome || '',
    maxOutputBytes: 4096,
    forwardEnv: options.forwardEnv || [],
  };
  let spec;
  const ctx = {
    sandboxPolicy: { resolve: () => ({ mode: options.mode || 'read-only', workspaceRoot: '/repo' }) },
    sandbox: { confine: async argv => {
      events.push('confine');
      if (options.deny) throw new Error('sandbox unavailable');
      return { argv: ['sandbox-runner', ...argv], denialSignatures: ['permission denied'], runnerFailureRules: [] };
    } },
    get: () => undefined,
    subprocess: { spawn: input => {
      events.push('spawn'); spec = input;
      const done = options.pending ? new Promise(resolve => input.signal.addEventListener('abort', () => resolve({ exitCode: null, signal: 'SIGTERM' }), { once: true })) : Promise.resolve({ exitCode: options.exitCode ?? 0, signal: null });
      return {
        done,
        terminate: () => events.push('terminate'),
        waitForExit: async () => { events.push('wait'); return true; },
        collected: {
          stdout: { readFrom: () => ({ text: options.stdout || '{}', lossy: !!options.lossy }) },
          stderr: { readFrom: () => ({ text: options.stderr || '', lossy: false }) },
        },
      };
    } },
  };
  return { events, caller, lifetime, config, ctx, getSpec: () => spec,
    run: (args = {}, timeout = 60000, runOptions = {}) => createRunner(ctx, config, lifetime.signal)(['delegate', 'preview'], '/repo', { signal: caller.signal, name: 'ocr_preview', callId: 'test' }, args, timeout, runOptions) };
}

test('uses the host sandbox and scrubbed subprocess seam, disables telemetry, then joins processes', async () => {
  const ocrHome = path.join(tmpdir(), 'ocr-home');
  const f = fixture({ ocrHome });
  await f.run();
  assert.deepEqual(f.events, ['confine', 'spawn', 'terminate', 'wait']);
  assert.equal(f.getSpec().argv[0], 'sandbox-runner');
  assert.equal(f.getSpec().env.OCR_NO_UPDATE, '1');
  assert.equal(f.getSpec().env.OTEL_METRICS_EXPORTER, 'none');
  assert.equal(f.getSpec().env.OCR_HOME, ocrHome);
  assert.equal(f.getSpec().env.DEEPSEEK_API_KEY, undefined);
  assert.equal(f.getSpec().stdio.stdin, 'ignore');
});

test('rejects relative ocrHome path and loader-injection forwardEnv entries before spawn', async () => {
  const f = fixture({ ocrHome: 'relative/ocr-home' });
  await assert.rejects(f.run(), /ocrHome must be an absolute/);
  assert.ok(!f.events.includes('spawn'));

  for (const key of ['LD_PRELOAD', 'NODE_OPTIONS', 'DYLD_INSERT_LIBRARIES']) {
    const blocked = fixture({ forwardEnv: [key] });
    await assert.rejects(blocked.run(), /Unsupported forwardEnv/);
    assert.ok(!blocked.events.includes('spawn'));
  }
});

test('handles omitted exec.signal without crashing', async () => {
  const f = fixture();
  const run = createRunner(f.ctx, f.config, f.lifetime.signal);
  const out = await run(['delegate', 'preview'], '/repo', { name: 'ocr_preview', callId: 'no-signal' }, {}, 60000);
  assert.equal(out, '{}');
});

test('sandbox refusal never falls back to unconfined execution', async () => {
  const f = fixture({ deny: true });
  await assert.rejects(f.run(), /sandbox unavailable/);
  assert.deepEqual(f.events, ['confine']);
});

test('escalation without host approval fails before spawn', async () => {
  const f = fixture();
  await assert.rejects(f.run({ sandbox_permissions: 'danger-full-access', justification: 'Needs OCR session persistence' }));
  assert.ok(!f.events.includes('spawn'));
  await assert.rejects(f.run({ sandbox_permissions: 'danger-full-access' }));
});

test('nonzero exit with valid JSON is still an error by default, but structured under returnOutcome', async () => {
  const f = fixture({ exitCode: 1, stdout: '{"comments":[]}', stderr: 'provider failed sk-secret123456' });
  await assert.rejects(f.run(), /provider failed/);
  const outcome = await f.run({}, 60000, { returnOutcome: true });
  assert.equal(outcome.exitCode, 1);
  assert.equal(outcome.stdout, '{"comments":[]}');
  assert.equal(outcome.stderr, 'provider failed [redacted]');
});

test('sandbox denial and truncated JSON always throw even under returnOutcome', async () => {
  await assert.rejects(fixture({ exitCode: 1, stderr: 'permission denied' }).run({}, 60000, { returnOutcome: true }), /sandbox: file access denied/);
  await assert.rejects(fixture({ lossy: true }).run({}, 60000, { returnOutcome: true }), /exceeded/);
});

for (const reason of ['caller', 'lifetime']) {
  test(`${reason} cancellation stops and joins the process`, async () => {
    const f = fixture({ pending: true });
    const p = f.run();
    setTimeout(() => f[reason].abort(new Error(`${reason} stopped`)), 20);
    await assert.rejects(p, new RegExp(`${reason} stopped`));
    assert.deepEqual(f.events.slice(-2), ['terminate', 'wait']);
  });
}

test('deadline is surfaced as a failure', async () => {
  const f = fixture({ pending: true });
  const hold = setTimeout(() => {}, 1000);
  try { await assert.rejects(f.run({}, 15), /timed out/); }
  finally { clearTimeout(hold); }
});

test('diagnostic credential shapes are redacted', () => {
  assert.equal(
    redact('Authorization: Bearer sk-secret123456 api_key=12345 github_pat_1234567890abcdef secret=top'),
    'Authorization: [redacted] [redacted] api_key=[redacted] [redacted] secret=[redacted]',
  );
});

test('quoted and query credential shapes are redacted', () => {
  const out = redact('{"api_key":"supersecretvalue"} GET /x?key=plainsecret&ok=1 api_key="quotedval"');
  assert.ok(!out.includes('supersecretvalue'), out);
  assert.ok(!out.includes('plainsecret'), out);
  assert.ok(!out.includes('quotedval'), out);
  assert.ok(out.includes('[redacted]'), out);
});
