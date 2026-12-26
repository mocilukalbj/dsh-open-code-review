import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { checkHealth, parseOcrVersion } from '../lib/health.js';
import {
  effectiveReportStatus,
  isCleanReportStatus,
  renderDelegatePreviewText,
  renderManagedReportText,
  settleManagedReport,
} from '../lib/report.js';
import {
  parsePreviewCommandArgs,
  parseReviewCommandArgs,
  parseScanCommandArgs,
  registerCommands,
  tokenizeCommandInput,
} from '../lib/commands.js';

const VERSION_OUTPUT = [
  'open-code-review v1.15.2 (e5fa828b) linux/amd64',
  'built at: 2026-12-25T13:54:32Z',
  'https://github.com/alibaba/open-code-review',
  '',
].join('\n');

test('parseOcrVersion extracts recognized versions and rejects unrelated tools', () => {
  assert.equal(parseOcrVersion(VERSION_OUTPUT), 'v1.15.2');
  assert.equal(parseOcrVersion('open-code-review 1.15.2 darwin/arm64\n'), '1.15.2');
  assert.equal(parseOcrVersion('other-tool 1.0.0\n'), '');
});

test('checkHealth diagnoses ok, unrecognized output, nonzero exit, missing binary and propagates abort', async () => {
  const ok = await checkHealth({
    config: { ocrPath: process.execPath },
    run: async () => ({ exitCode: 0, signal: null, stdout: VERSION_OUTPUT, stderr: '' }),
    cwd: tmpdir(),
    exec: { signal: new AbortController().signal },
  });
  assert.equal(ok.status, 'ok');
  assert.equal(ok.source, 'custom');
  assert.equal(ok.version, 'v1.15.2');

  const bogus = await checkHealth({
    config: { ocrPath: process.execPath },
    run: async () => ({ exitCode: 0, signal: null, stdout: 'not-ocr 9.9.9\n', stderr: '' }),
    cwd: tmpdir(),
    exec: { signal: new AbortController().signal },
  });
  assert.equal(bogus.status, 'error');
  assert.match(bogus.detail, /Could not identify Open Code Review/);

  const nonzero = await checkHealth({
    config: { ocrPath: process.execPath },
    run: async () => ({ exitCode: 2, signal: null, stdout: '', stderr: 'broken binary' }),
    cwd: tmpdir(),
    exec: { signal: new AbortController().signal },
  });
  assert.equal(nonzero.status, 'error');
  assert.match(nonzero.detail, /exit 2/);

  const badPath = await checkHealth({
    config: { ocrPath: 'relative/ocr' },
    run: async () => { throw new Error('should not spawn'); },
    cwd: tmpdir(),
    exec: { signal: new AbortController().signal },
  });
  assert.equal(badPath.status, 'unavailable');

  const aborted = AbortSignal.abort(new Error('caller cancelled'));
  await assert.rejects(checkHealth({
    config: { ocrPath: process.execPath },
    run: async () => { throw new Error('failed after abort'); },
    cwd: tmpdir(),
    exec: { signal: aborted },
  }), /caller cancelled/);
});

test('settleManagedReport preserves valid partial-failure JSON on nonzero exit and refuses to report clean', () => {
  const reportPayload = {
    status: 'complete',
    review_status: 'complete',
    session_id: 'sess-42',
    comments: [{ path: 'src/a.js', start_line: 12, severity: 'high', content: 'Null dereference' }],
    warnings: [{ message: 'One file timed out' }],
    manifest: {
      schema_version: 'ocr.run-manifest/v1',
      terminal_state: 'partial',
      coverage: { selected: [{ path: 'src/a.js' }, { path: 'src/b.js' }], completed: [{ path: 'src/a.js' }], failed: [{ path: 'src/b.js' }] },
    },
    analysis_meta: { execution_status: 'failed' },
    analysis: 'No analysis available',
  };

  const settled = settleManagedReport('review', {
    exitCode: 1,
    signal: null,
    stdout: JSON.stringify(reportPayload),
    stderr: 'partial operational failure',
  });
  assert.equal(settled.failed, true);
  assert.equal(settled.exit_code, 1);
  assert.equal(settled.status, 'failed');
  assert.equal(settled.upstream_status, 'complete');
  assert.equal(settled.comments.length, 1);
  assert.equal(effectiveReportStatus(settled), 'failed');
  assert.equal(isCleanReportStatus(effectiveReportStatus(settled)), false);

  const rendered = renderManagedReportText('review', settled);
  assert.match(rendered, /OCR review: failed/);
  assert.match(rendered, /Coverage: 1\/2 \(1 failed\)/);
  assert.match(rendered, /Analysis: failed/);
  assert.match(rendered, /src\/a\.js:12 \[high\] Null dereference/);

  // Non-zero exit without valid report JSON must still throw, redacting secrets in stdout fallback.
  assert.throws(() => settleManagedReport('review', { exitCode: 1, signal: null, stdout: '', stderr: 'auth failed' }), /auth failed/);
  assert.throws(() => settleManagedReport('review', { exitCode: 1, signal: null, stdout: 'token error sk-secret123456', stderr: '' }), /\[redacted\]/);
  assert.throws(() => settleManagedReport('review', { exitCode: 1, signal: null, stdout: '{"comments":[]}', stderr: 'bad shape' }), /bad shape/);
  assert.throws(() => settleManagedReport('review', { exitCode: 1, signal: null, stdout: '{"reviewable_count":1}', stderr: 'preview err' }, { preview: true }), /preview err/);

  // Unknown manifest schema must never settle as clean.
  const unknownManifest = settleManagedReport('review', {
    exitCode: 0,
    signal: null,
    stdout: JSON.stringify({ status: 'success', comments: [], manifest: { schema_version: 'v99', terminal_state: 'complete' } }),
    stderr: '',
  });
  assert.equal(effectiveReportStatus(unknownManifest), 'unknown');
  assert.equal(isCleanReportStatus('unknown'), false);
});

test('slash command argument tokenization and parsers preserve quoted strings and reject bad flags', () => {
  assert.deepEqual(tokenizeCommandInput('--from main --background "check retry logic" -B \'docs/spec 1.md\''), [
    '--from', 'main', '--background', 'check retry logic', '-B', 'docs/spec 1.md',
  ]);
  assert.throws(() => tokenizeCommandInput('--background "unclosed'), /Unclosed quote/);

  assert.deepEqual(parsePreviewCommandArgs('--from main -B "docs/req.md"'), {
    from: 'main', background_file: 'docs/req.md',
  });
  assert.deepEqual(parseReviewCommandArgs('--analysis --effort high --max-tokens-budget 50000 -b "auth change"'), {
    analysis: true, effort: 'high', max_tokens_budget: 50000, background: 'auth change',
  });
  assert.throws(() => parseReviewCommandArgs('--max-tokens-budget abc'), /non-negative integer/);
  assert.deepEqual(parseScanCommandArgs('--path lib,scripts --path test --no-plan --preview'), {
    paths: ['lib', 'scripts', 'test'], no_plan: true, preview: true,
  });
});

test('registerCommands wires /ocr-health, /ocr-preview, and opt-in /ocr-review & /ocr-scan with workingDirectory', async () => {
  const workspace = path.join(tmpdir(), 'cmd-workspace');
  const makeHarness = ({ enableManagedReview = false, wdError = null, runImpl }) => {
    const commands = new Map();
    const cmdCtx = {
      commands: { register: def => commands.set(def.name, def) },
      get: name => name === 'workingDirectory'
        ? { ensure: async () => { if (wdError) throw wdError; return workspace; } }
        : undefined,
    };
    const lifetime = new AbortController();
    registerCommands(cmdCtx, {
      config: { ocrPath: process.execPath, enableManagedReview, delegateTimeoutMs: 60000, reviewTimeoutMs: 60000 },
      run: runImpl,
      lifetimeSignal: lifetime.signal,
      track: fn => fn(),
    });
    return { commands, lifetime };
  };

  // Default mode exposes only deterministic commands.
  const calls = [];
  const base = makeHarness({
    enableManagedReview: false,
    runImpl: async (argv, cwd, _exec, _args, _timeout, opts) => {
      calls.push({ argv, cwd, opts });
      if (argv[0] === '--version') return { exitCode: 0, signal: null, stdout: VERSION_OUTPUT, stderr: '' };
      return JSON.stringify({
        schema_version: '1', mode: 'range', from: 'main', to: 'HEAD', merge_base: 'deadbeef',
        total_files: 2, reviewable_count: 1, excluded_count: 1, total_insertions: 10, total_deletions: 2,
        reviewable_files: [{ path: 'src/a.js', status: 'modified', insertions: 10, deletions: 2 }],
        excluded_files: [{ path: 'dist/a.js', status: 'added', insertions: 0, deletions: 0, exclude_reason: 'gitignore' }],
      });
    },
  });
  assert.deepEqual([...base.commands.keys()], ['ocr-health', 'ocr-preview']);

  const signal = new AbortController().signal;
  const agent = { session: { header: { cwd: '/unused-when-wd-mounted' } } };
  const badHealth = await base.commands.get('ocr-health').handler({ agent, rawInput: '--json', signal });
  assert.equal(badHealth.kind, 'error');
  assert.match(badHealth.text, /takes no arguments/);

  const okHealth = await base.commands.get('ocr-health').handler({ agent, rawInput: '', signal });
  assert.equal(okHealth.kind, 'success');
  assert.match(okHealth.text, /v1\.15\.2/);
  assert.equal(calls[0].cwd, workspace);

  const previewRes = await base.commands.get('ocr-preview').handler({ agent, rawInput: '--from main --background "check auth"', signal });
  assert.equal(previewRes.kind, 'success');
  assert.match(previewRes.text, /OCR preview \(range\): 1 reviewable \/ 2 total/);
  assert.match(previewRes.text, /src\/a\.js/);
  assert.match(previewRes.text, /dist\/a\.js \(gitignore\)/);

  // Unusable workingDirectory returns structured error without throwing, unless aborted.
  const brokenWd = makeHarness({ wdError: new Error('ENOENT: missing dir'), runImpl: async () => '' });
  const errHealth = await brokenWd.commands.get('ocr-health').handler({ agent, rawInput: '', signal });
  assert.equal(errHealth.kind, 'error');
  assert.match(errHealth.text, /ENOENT/);
  await assert.rejects(
    brokenWd.commands.get('ocr-health').handler({ agent, rawInput: '', signal: AbortSignal.abort(new Error('stopped')) }),
    /stopped/,
  );

  // Managed mode exposes /ocr-review and /ocr-scan and propagates partial failures as kind: 'error'.
  const managed = makeHarness({
    enableManagedReview: true,
    runImpl: async argv => {
      if (argv[0] === 'review') {
        return {
          exitCode: 1, signal: null,
          stdout: JSON.stringify({
            status: 'complete', comments: [{ path: 'a.js', start_line: 3, severity: 'medium', content: 'Check error' }],
            manifest: { schema_version: 'ocr.run-manifest/v1', terminal_state: 'partial' },
          }),
          stderr: 'worker timeout',
        };
      }
      return {
        exitCode: 0, signal: null,
        stdout: JSON.stringify({ reviewable_count: 1, files: [{ path: 'lib/index.js', will_review: true }] }),
        stderr: '',
      };
    },
  });
  assert.deepEqual([...managed.commands.keys()], ['ocr-health', 'ocr-preview', 'ocr-review', 'ocr-scan']);

  const revRes = await managed.commands.get('ocr-review').handler({ agent, rawInput: '--from main --analysis', signal });
  assert.equal(revRes.kind, 'error');
  assert.match(revRes.text, /a\.js:3 \[medium\] Check error/);

  const scanRes = await managed.commands.get('ocr-scan').handler({ agent, rawInput: '--preview --path lib', signal });
  assert.equal(scanRes.kind, 'success');
  assert.match(scanRes.text, /OCR scan preview: 1 file\(s\) selected/);
  assert.match(scanRes.text, /lib\/index\.js/);

  // Delegate preview renderer handles zero excluded files cleanly.
  const minimalPreview = renderDelegatePreviewText({ schema_version: '1', mode: 'workspace', reviewable_files: [], excluded_files: [] });
  assert.match(minimalPreview, /0 reviewable \/ 0 total/);
});
