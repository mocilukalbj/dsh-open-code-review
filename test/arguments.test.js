import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { buildArguments, parseResult, repository, resolveRepository } from '../lib/arguments.js';

test('range and commit scopes stay identical across preview and rules', () => {
  for (const scope of [{ from: 'main' }, { from: 'main', to: 'feature' }, { commit: 'abc123' }]) {
    const preview = buildArguments('preview', scope);
    const rules = buildArguments('rules', { ...scope, paths: ['src/a.ts'] });
    assert.deepEqual(preview.slice(3), rules.slice(3, -2));
  }
  assert.ok(buildArguments('preview', { from: 'main' }).includes('--to=HEAD'));
});

test('rejects ambiguous modes and option injection', () => {
  for (const args of [{ commit: 'a', from: 'b' }, { to: 'HEAD' }, { from: '--output=/tmp/pwn' }, { commit: 'bad\nref' }, { from: '' }]) {
    assert.throws(() => buildArguments('preview', args));
  }
});

test('paths, background and background_file remain literal argv, including leading-dash filenames', () => {
  const payload = '$(touch /tmp/never) `echo test` " and \' literal';
  const argv = buildArguments('preview', { background: payload });
  assert.ok(argv.includes(`--background=${payload}`));
  assert.ok(buildArguments('preview', { background_file: 'docs/req notes.md' }).includes('--background-file=docs/req notes.md'));
  assert.ok(buildArguments('rules', { background_file: 'docs/req.md', paths: ['src/a.ts'] }).includes('--background-file=docs/req.md'));
  assert.throws(() => buildArguments('preview', { background: 'x', background_file: 'docs/req.md' }), /mutually exclusive/);
  assert.deepEqual(buildArguments('rules', { paths: ['-strange.js', 'src/a b.ts'] }).slice(-3), ['--', '-strange.js', 'src/a b.ts']);
  for (const file of ['../a', 'src/../../a', '/etc/passwd', 'C:\\secret', '..\\secret', 'bad\0name']) {
    assert.throws(() => buildArguments('rules', { paths: [file] }));
  }
  assert.throws(() => buildArguments('rules', { paths: [] }));
  assert.throws(() => buildArguments('rules', { paths: Array(201).fill('a.js') }));
});

test('review supports OCR 1.15.2 flags and validates incompatible combinations', () => {
  const full = buildArguments('review', {
    from: 'main',
    analysis: true,
    plan: true,
    effort: 'high',
    background_file: 'docs/spec.md',
    max_tokens_budget: 250000,
    analysis_max_tokens_budget: 80000,
    provider: 'anthropic',
    model: 'claude-opus-4-6',
  });
  assert.deepEqual(full, [
    'review', '--format=json', '--audience=agent',
    '--from=main', '--to=HEAD',
    '--analysis', '--plan', '--effort=high',
    '--max-tokens-budget=250000', '--analysis-max-tokens-budget=80000',
    '--provider=anthropic', '--model=claude-opus-4-6',
    '--background-file=docs/spec.md',
  ]);

  const preview = buildArguments('review', { commit: 'abc123', preview: true });
  assert.ok(preview.includes('--preview'));
  const resumed = buildArguments('review', { resume: 'sess-123' });
  assert.ok(resumed.includes('--resume=sess-123'));

  assert.throws(() => buildArguments('review', { preview: true, analysis: true }), /preview cannot be combined with analysis/);
  assert.throws(() => buildArguments('review', { preview: true, resume: 's1' }), /preview cannot be combined with resume/);
  assert.throws(() => buildArguments('review', { analysis: true, resume: 's1' }), /analysis cannot be combined with resume/);
  assert.throws(() => buildArguments('review', { analysis_max_tokens_budget: 1000 }), /requires analysis/);
  assert.throws(() => buildArguments('review', { effort: 'extreme' }), /Invalid effort/);
  assert.throws(() => buildArguments('review', { resume: '--bad' }), /Invalid resume/);
  assert.throws(() => buildArguments('review', { max_tokens_budget: -1 }), /non-negative integer/);
});

test('scan builds full-file arguments and validates paths and flags', () => {
  const argv = buildArguments('scan', {
    paths: ['lib', 'scripts/check-package.js'],
    exclude: '**/*.test.js',
    background: 'Security audit',
    batch: 'by-directory',
    no_plan: true,
    no_dedup: true,
    no_summary: true,
    max_tokens_budget: 100000,
    provider: 'openai',
    model: 'gpt-5.4',
  });
  assert.deepEqual(argv, [
    'scan', '--format=json', '--audience=agent',
    '--no-plan', '--no-dedup', '--no-summary',
    '--path=lib,scripts/check-package.js',
    '--exclude=**/*.test.js',
    '--background=Security audit',
    '--batch=by-directory',
    '--max-tokens-budget=100000',
    '--provider=openai',
    '--model=gpt-5.4',
  ]);
  assert.ok(buildArguments('scan', { preview: true }).includes('--preview'));
  assert.throws(() => buildArguments('scan', { from: 'main' }), /does not accept/);
  assert.throws(() => buildArguments('scan', { preview: true, resume: 's1' }), /preview cannot be combined with resume/);
  assert.throws(() => buildArguments('scan', { background_file: 'a.md' }), /not supported/);
  assert.throws(() => buildArguments('scan', { paths: ['a,b.js'] }), /commas/);
  assert.throws(() => buildArguments('scan', { paths: ['../escape'] }), /repository-relative/);
  assert.throws(() => buildArguments('scan', { batch: 'random' }), /Invalid batch/);
});

test('uses the session workspace, prefers workingDirectory when mounted, never harness process cwd', async () => {
  const workspace = path.join(tmpdir(), 'project');
  const exec = { agent: { session: { header: { cwd: workspace } } } };
  assert.equal(repository({}, exec), workspace);
  assert.equal(repository({ repo: 'subproject' }, exec), path.join(workspace, 'subproject'));
  assert.throws(() => repository({}, {}), /No session workspace/);
  assert.throws(() => repository({ repo: 'relative' }, {}), /absolute/);

  const moved = path.join(tmpdir(), 'moved-project');
  const ctx = {
    get: name => name === 'workingDirectory' ? { ensure: async () => moved } : undefined,
  };
  assert.equal(await resolveRepository({}, exec, ctx, new AbortController().signal), moved);
  assert.equal(await resolveRepository({ repo: 'pkg' }, exec, ctx, new AbortController().signal), path.join(moved, 'pkg'));

  const noWdCtx = { get: () => undefined };
  assert.equal(await resolveRepository({}, exec, noWdCtx, new AbortController().signal), workspace);

  const emptyWdCtx = { get: name => name === 'workingDirectory' ? { ensure: async () => '' } : undefined };
  await assert.rejects(resolveRepository({}, exec, emptyWdCtx, new AbortController().signal), /invalid directory path/);

  const aborted = AbortSignal.abort(new Error('cancelled'));
  await assert.rejects(resolveRepository({}, exec, ctx, aborted), /cancelled/);
});

test('rejects malformed, incompatible, and incomplete JSON across delegate and managed modes', () => {
  for (const output of ['', 'log\n{}', 'null', '[]', '{}', '{"schema_version":"2","reviewable_files":[]}']) {
    assert.throws(() => parseResult('preview', output));
  }
  const valid = { schema_version: '1', reviewable_files: [] };
  assert.deepEqual(parseResult('preview', JSON.stringify(valid)), valid);
  assert.throws(() => parseResult('rules', JSON.stringify(valid)), /groups/);

  assert.throws(() => parseResult('review', '{}'), /status or comments/);
  assert.throws(() => parseResult('review', '{"status":"complete"}'), /status or comments/);
  assert.deepEqual(parseResult('review', '{"status":"complete","comments":null}'), { status: 'complete', comments: null });
  assert.deepEqual(parseResult('scan', '{"status":"complete","comments":[]}'), { status: 'complete', comments: [] });
  assert.deepEqual(parseResult('review', '{"reviewable_count":2,"files":[]}', { preview: true }), { reviewable_count: 2, files: [] });
  assert.throws(() => parseResult('scan', '{"files":[]}', { preview: true }), /reviewable_count/);
});
