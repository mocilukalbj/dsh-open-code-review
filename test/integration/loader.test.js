import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, mkdir, rm, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { Context } from '@deepseek-ai/cordis';
import Loader from '@deepseek-ai/cordis-plugin-loader';
import yaml from 'js-yaml';
import { setTimeout as delay } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../../', import.meta.url));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

// DSH 0.2.2 split dispatch away from the tool registry: `ctx.tools.execute()` now delegates a raw
// call batch to a mounted executor, and the batch input/output shape changed. Older hosts still
// accept one legacy call object and return its result directly.
const [toolsMajor, toolsMinor, toolsPatch] = require('@deepseek-ai/dsh-tools/package.json').version
  .split('-')[0].split('.').map(Number);
const batchDispatch = toolsMajor > 0 || toolsMinor > 2 || (toolsMinor === 2 && toolsPatch >= 2);
// DSH 0.3.0 replaced the executor mount with a root native registry, and removed
// `ctx.tools.schemas()` in favour of `get()`/`getAll()` on the same service.
const registryNativeDispatch = toolsMajor > 0 || toolsMinor >= 3;
const toolNames = ctx => (ctx.tools.schemas ? ctx.tools.schemas() : ctx.tools.getAll()).map(tool => tool.name);

async function load(config = {}, { withCommands = false } = {}) {
  if (process.env.DSH_TEST_VERSION) {
    for (const service of ['tools', 'skill', 'subprocess', 'sandbox', 'sandbox-policy', 'commands', 'working-directory']) {
      const actual = require(`@deepseek-ai/dsh-${service}/package.json`).version;
      assert.equal(actual, process.env.DSH_TEST_VERSION, `integration must use the selected DSH ${service} version`);
    }
  }
  const ctx = new Context();
  const loaderFiber = ctx.plugin(Loader);
  await loaderFiber.await();
  const rows = yaml.load(await readFile(new URL('./cordis.yml', import.meta.url), 'utf8'));
  if (withCommands) {
    rows.push({ id: 'commands', name: '@deepseek-ai/dsh-commands' });
  }
  if (registryNativeDispatch) {
    // DSH 0.3.0 `session-projection` injects `sessionData`; dsh-base provides it through the
    // persisted variant (the plain `dsh-session-data` package has no loader-mountable export).
    rows.push({ id: 'session-data-persisted', name: '@deepseek-ai/dsh-session-data-persisted' });
    // The deployment mounts one native root registry; dsh-base ships this provider.
    rows.push({ id: 'tool-registry-native', name: '@deepseek-ai/dsh-tool-registry-native' });
  } else if (batchDispatch) {
    // The deployment mounts one executor; dsh-base ships this native provider.
    rows.push({ id: 'tool-executor-native', name: '@deepseek-ai/dsh-tool-executor-native' });
  }
  const bundle = yaml.load(await readFile(path.join(root, 'cordis.patch.yml'), 'utf8'));
  rows.push(...bundle[0].insert.map(row => ({ ...row, config })));
  for (const row of rows) {
    // Resolve the actual package entry; the row itself comes from the shipped bundle.
    const entryPath = row.name === 'dsh-open-code-review' ? path.join(root, 'lib/index.js') : require.resolve(row.name);
    row.name = pathToFileURL(entryPath).href;
  }
  await ctx.loader.root.update(rows);
  await ctx.loader.await();
  for (const entry of ctx.loader.entries()) if (entry.fiber) await entry.fiber.await();
  assert.ok(ctx.get('tools'), 'real DSH tools service must be ready');
  assert.ok(toolNames(ctx).includes('ocr_preview'), 'bundle must register tools');
  return ctx;
}

/** Run one call and return the settled result on either dispatch generation. */
async function dispatch(ctx, { callId, name, args, signal }) {
  if (!batchDispatch) return ctx.tools.execute({ callId, name, arguments: args, signal });
  const batch = await ctx.tools.execute({
    calls: [{ type: 'tool-call', id: callId, name, arguments: JSON.stringify(args) }],
    signal,
  });
  return batch.results[0].result;
}

let calls = 0;
async function call(ctx, name, args) {
  const result = await dispatch(ctx, { callId: `integration-${++calls}`, name, args, signal: new AbortController().signal });
  assert.equal(result.isError, false, JSON.stringify(result));
  return result.value;
}

test('real Loader + DSH sandbox/subprocess + pinned OCR 1.15.2: health, workspace, background_file, range, commit, rules and unload (without commands service)', async t => {
  const repo = await mkdtemp(path.join(tmpdir(), 'dsh-ocr-integration-'));
  t.after(() => rm(repo, { recursive: true, force: true }));
  git(repo, 'init', '-b', 'main');
  await mkdir(path.join(repo, 'src'));
  await writeFile(path.join(repo, 'src/index.js'), 'export function getName(user) { return user?.name; }\n');
  await mkdir(path.join(repo, '.opencodereview'));
  await writeFile(path.join(repo, '.opencodereview/rule.json'), JSON.stringify({ rules: [{ path: '**/*.js', rule: 'Check nullable user access. BASE_RULE_MARKER' }] }));
  await writeFile(path.join(repo, 'docs-context.md'), 'Ensure null-safety for user records.\n');
  git(repo, 'add', '.');
  git(repo, '-c', 'user.name=Integration', '-c', 'user.email=integration@example.invalid', 'commit', '-m', 'baseline');
  git(repo, 'checkout', '-b', 'feature');
  await writeFile(path.join(repo, 'src/index.js'), 'export function getName(user) { return user.name.toUpperCase(); }\n');
  await writeFile(path.join(repo, '.opencodereview/rule.json'), JSON.stringify({ rules: [{ path: '**/*.js', rule: 'Check nullable user access. FEATURE_RULE_MARKER' }] }));
  git(repo, 'add', '.');
  git(repo, '-c', 'user.name=Integration', '-c', 'user.email=integration@example.invalid', 'commit', '-m', 'feature');
  const commit = git(repo, 'rev-parse', 'HEAD');
  await writeFile(path.join(repo, 'src/new.js'), 'export const value = 1;\n');
  const before = git(repo, 'status', '--porcelain');
  const ctx = await load();
  t.after(() => ctx.fiber.dispose());
  const skill = await ctx.skills.get('open-code-review');
  assert.ok(skill.content.includes('ocr_preview'));
  assert.ok(skill.invocation.userInvocable && skill.invocation.modelInvocable);
  assert.ok(toolNames(ctx).includes('ocr_health'));
  assert.ok(!toolNames(ctx).includes('ocr_review'));
  assert.ok(!toolNames(ctx).includes('ocr_scan'));

  const health = await call(ctx, 'ocr_health', { repo });
  assert.equal(health.status, 'ok', JSON.stringify(health));
  assert.equal(health.source, 'bundled');
  assert.match(health.version, /1\.15\.2/);

  const workspace = await call(ctx, 'ocr_preview', { repo, background_file: 'docs-context.md' });
  assert.equal(workspace.mode, 'workspace');
  assert.match(workspace.background || '', /null-safety/);
  assert.ok(workspace.reviewable_files.some(file => file.path === 'src/new.js'));
  const range = await call(ctx, 'ocr_preview', { repo, from: 'main', to: 'feature' });
  assert.equal(range.mode, 'range');
  assert.equal(range.merge_base, git(repo, 'rev-parse', 'main'));
  assert.ok(range.reviewable_files.some(file => file.path === 'src/index.js'));
  const single = await call(ctx, 'ocr_preview', { repo, commit });
  assert.equal(single.mode, 'commit');
  const rules = await call(ctx, 'ocr_rules', { repo, from: 'main', to: 'feature', paths: ['src/index.js'] });
  assert.ok(JSON.stringify(rules).includes('FEATURE_RULE_MARKER'));
  const baseRules = await call(ctx, 'ocr_rules', { repo, commit: 'main', paths: ['src/index.js'] });
  // Upstream loads the rule config from the current checkout even in commit mode.
  assert.ok(JSON.stringify(baseRules).includes('FEATURE_RULE_MARKER'));
  assert.equal(git(repo, 'status', '--porcelain'), before, 'review tools must not modify the repository');

  await ctx.loader.resolve('open-code-review').fiber.dispose();
  assert.ok(!toolNames(ctx).some(name => name.startsWith('ocr_')));
  assert.equal(await ctx.skills.get('open-code-review'), undefined);
});

test('full OCR mode and real DSH commands service: slash commands, scan preview, review preview and clean unload', async t => {
  const repo = await mkdtemp(path.join(tmpdir(), 'dsh-ocr-commands-'));
  t.after(() => rm(repo, { recursive: true, force: true }));
  git(repo, 'init', '-b', 'main');
  await mkdir(path.join(repo, 'src'));
  await writeFile(path.join(repo, 'src/app.js'), 'export const add = (a, b) => a + b;\n');
  git(repo, 'add', '.');
  git(repo, '-c', 'user.name=Integration', '-c', 'user.email=integration@example.invalid', 'commit', '-m', 'init');
  const commit = git(repo, 'rev-parse', 'HEAD');
  await writeFile(path.join(repo, 'src/app.js'), 'export const add = (a, b) => a - b;\n');

  const ctx = await load({ enableManagedReview: true }, { withCommands: true });
  t.after(() => ctx.fiber.dispose());
  assert.ok(toolNames(ctx).includes('ocr_review'));
  assert.ok(toolNames(ctx).includes('ocr_scan'));
  assert.ok(toolNames(ctx).includes('ocr_llm_test'));

  const invalid = await dispatch(ctx, { callId: 'invalid', name: 'ocr_preview', args: { repo: root, from: 'a', commit: 'b' }, signal: new AbortController().signal });
  assert.equal(invalid.isError, true);
  assert.ok(JSON.stringify(invalid).includes('cannot be combined'));

  // OCR 1.14.13+ workspace `review --preview` creates a temporary snapshot directory;
  // under full read-only confinement (Linux bwrap/Landlock, macOS Seatbelt) that must
  // fail closed rather than bypassing confinement. Windows ACL read-only has partial
  // temp enforcement, so either sandbox denial or a valid preview is accepted there.
  const workspaceReview = await dispatch(ctx, { callId: 'ro-ws-review', name: 'ocr_review', args: { repo, preview: true }, signal: new AbortController().signal });
  if (process.platform !== 'win32' || workspaceReview.isError) {
    assert.equal(workspaceReview.isError, true);
    assert.match(JSON.stringify(workspaceReview), /sandbox: file access denied/);
  } else {
    assert.equal(workspaceReview.value.reviewable_count, 1);
  }

  // Commit-scoped `ocr_review --preview` and `ocr_scan --preview` run read-only inside the real DSH sandbox.
  const reviewPreview = await call(ctx, 'ocr_review', { repo, commit, preview: true });
  assert.equal(reviewPreview.reviewable_count, 1);
  const scanPreview = await call(ctx, 'ocr_scan', { repo, preview: true, paths: ['src'] });
  assert.equal(scanPreview.reviewable_count, 1);

  // Exercise real @deepseek-ai/dsh-commands registrations and handlers.
  const fakeAgent = {
    session: {
      id: 'integration-session',
      header: { cwd: repo },
      inheritedEventCount: 0,
      seq: 0,
      snapshotEvents: () => [],
    },
  };
  const names = ctx.commands.list(fakeAgent).map(item => item.name);
  for (const expected of ['ocr-health', 'ocr-preview', 'ocr-review', 'ocr-scan']) {
    assert.ok(names.includes(expected), `expected command ${expected} in ${JSON.stringify(names)}`);
  }

  const signal = new AbortController().signal;
  const healthCmd = await ctx.commands.find(fakeAgent, 'ocr-health').handler({ agent: fakeAgent, rawInput: '', signal });
  assert.equal(healthCmd.kind, 'success', healthCmd.text);
  assert.match(healthCmd.text, /1\.15\.2/);

  const previewCmd = await ctx.commands.find(fakeAgent, 'ocr-preview').handler({ agent: fakeAgent, rawInput: '', signal });
  assert.equal(previewCmd.kind, 'success', previewCmd.text);
  assert.match(previewCmd.text, /src\/app\.js/);

  const reviewCmd = await ctx.commands.find(fakeAgent, 'ocr-review').handler({ agent: fakeAgent, rawInput: `--commit ${commit} --preview`, signal });
  assert.equal(reviewCmd.kind, 'success', reviewCmd.text);
  assert.match(reviewCmd.text, /src\/app\.js/);

  const scanCmd = await ctx.commands.find(fakeAgent, 'ocr-scan').handler({ agent: fakeAgent, rawInput: '--preview --path src', signal });
  assert.equal(scanCmd.kind, 'success', scanCmd.text);
  assert.match(scanCmd.text, /src\/app\.js/);

  await ctx.loader.resolve('open-code-review').fiber.dispose();
  assert.equal(ctx.commands.find(fakeAgent, 'ocr-health'), undefined);
  assert.equal(ctx.commands.find(fakeAgent, 'ocr-preview'), undefined);
  assert.equal(ctx.commands.find(fakeAgent, 'ocr-review'), undefined);
  assert.equal(ctx.commands.find(fakeAgent, 'ocr-scan'), undefined);
});

test('unloading an active tool joins its real sandboxed subprocess', { timeout: 15000 }, async t => {
  const repo = await mkdtemp(path.join(tmpdir(), 'dsh-ocr-unload-'));
  t.after(() => rm(repo, { recursive: true, force: true }));
  // A deterministic long-running executable fixture, with no model or network access.
  await writeFile(path.join(repo, 'delegate'), 'console.log(process.pid); setInterval(() => {}, 1000);\n');
  const ctx = await load({ ocrPath: process.execPath });
  t.after(() => ctx.fiber.dispose());
  let handle;
  const spawn = ctx.subprocess.spawn.bind(ctx.subprocess);
  ctx.subprocess.spawn = options => (handle = spawn(options));
  const resultPromise = dispatch(ctx, { callId: 'unload', name: 'ocr_preview', args: { repo }, signal: new AbortController().signal });
  let pid;
  for (let attempt = 0; attempt < 200; attempt++) {
    pid = Number(handle?.collected.stdout.readFrom(0).text.trim());
    if (pid > 0) break;
    await delay(20);
  }
  assert.ok(pid > 0, 'sandboxed executable must have started');
  await ctx.loader.resolve('open-code-review').fiber.dispose();
  const result = await resultPromise;
  assert.equal(result.isError, true);
  assert.ok(JSON.stringify(result).includes('unloaded'));
  // Linux bwrap reports a namespace PID, not a host PID. Observe the owned range.
  assert.equal(await handle.waitForExit(AbortSignal.timeout(1000)), true, 'unload must join the subprocess range');
});
