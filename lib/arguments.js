// SPDX-License-Identifier: Apache-2.0
import path from 'node:path';

function text(value, label, max = 8000) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0') || value.length > max) {
    throw new Error(`${label} must be a non-empty string without NUL, at most ${max} characters.`);
  }
  return value;
}

function safeIdentifier(value, label, max = 256) {
  const checked = text(value, label, max);
  if (checked.startsWith('-') || /[\r\n]/.test(checked)) {
    throw new Error(`Invalid ${label}: must not start with - or contain newlines.`);
  }
  return checked;
}

function safeRelativePath(file, label = 'path', { forbidComma = false } = {}) {
  text(file, label, 32768);
  if (path.posix.isAbsolute(file) || path.win32.isAbsolute(file) || file.split(/[\\/]/).includes('..')) {
    throw new Error(`${label} must be repository-relative and cannot contain .. segments.`);
  }
  if (forbidComma && file.includes(',')) {
    throw new Error(`${label} cannot contain commas when passed to --path.`);
  }
  return file;
}

function nonNegativeInteger(value, label) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative integer.`);
  }
  return value;
}

export function reviewScope(args) {
  if (args.commit && (args.from || args.to)) throw new Error('commit cannot be combined with from/to.');
  if (args.to && !args.from) throw new Error('to requires from.');
  const argv = [];
  for (const key of ['from', 'to', 'commit']) {
    if (args[key] === undefined) continue;
    const ref = text(args[key], key, 1024);
    if (ref.startsWith('-') || /[\r\n]/.test(ref)) throw new Error(`Invalid ${key}: Git refs must not start with - or contain newlines.`);
    argv.push(`--${key}=${ref}`);
  }
  if (args.from && !args.to) argv.push('--to=HEAD');
  return argv;
}

export function repository(args = {}, exec = {}) {
  const base = exec.agent?.session?.header?.cwd;
  if (!base && !args.repo) throw new Error('No session workspace. Supply an absolute repo path.');
  if (args.repo !== undefined) text(args.repo, 'repo', 32768);
  if (!base && !path.isAbsolute(args.repo)) throw new Error('repo must be absolute without a session workspace.');
  return path.resolve(base || args.repo, args.repo || '.');
}

/** Prefer DSH's workingDirectory service when mounted, falling back to session.header.cwd or explicit absolute repo. */
export async function resolveRepository(args = {}, exec = {}, ctx, signal) {
  if (args.repo !== undefined) text(args.repo, 'repo', 32768);
  const wd = exec.agent ? ctx?.get?.('workingDirectory') : undefined;
  if (wd && typeof wd.ensure === 'function') {
    const base = await wd.ensure(exec.agent, signal);
    signal?.throwIfAborted();
    if (typeof base !== 'string' || !base.trim() || !path.isAbsolute(base)) {
      throw new Error('workingDirectory.ensure() returned an invalid directory path.');
    }
    return path.resolve(base, args.repo || '.');
  }
  return repository(args, exec);
}

const EFFORTS = new Set(['low', 'medium', 'high']);
const BATCH_STRATEGIES = new Set(['none', 'by-language', 'by-directory']);

function appendBackgroundArgs(argv, args, { allowFile = true } = {}) {
  if (args.background !== undefined && args.background_file !== undefined) {
    throw new Error('background and background_file are mutually exclusive.');
  }
  if (args.background !== undefined) argv.push(`--background=${text(args.background, 'background')}`);
  if (args.background_file !== undefined) {
    if (!allowFile) throw new Error('background_file is not supported for this operation.');
    argv.push(`--background-file=${text(args.background_file, 'background_file', 32768)}`);
  }
}

export function buildArguments(operation, args = {}) {
  if (operation === 'health') return ['--version'];
  if (operation === 'llm-test') return ['llm', 'test'];

  if (operation === 'scan') {
    if (args.commit || args.from || args.to) throw new Error('scan does not accept commit/from/to.');
    if (args.preview && args.resume) throw new Error('preview cannot be combined with resume.');
    const argv = ['scan', '--format=json', '--audience=agent'];
    if (args.preview) argv.push('--preview');
    if (args.no_plan) argv.push('--no-plan');
    if (args.no_dedup) argv.push('--no-dedup');
    if (args.no_summary) argv.push('--no-summary');
    if (args.paths !== undefined) {
      if (!Array.isArray(args.paths) || args.paths.length < 1 || args.paths.length > 200) {
        throw new Error('paths must contain 1–200 repository-relative paths.');
      }
      const cleaned = args.paths.map(file => safeRelativePath(file, 'path', { forbidComma: true }));
      argv.push(`--path=${cleaned.join(',')}`);
    }
    if (args.exclude !== undefined) argv.push(`--exclude=${text(args.exclude, 'exclude')}`);
    if (args.rule !== undefined) argv.push(`--rule=${text(args.rule, 'rule', 32768)}`);
    appendBackgroundArgs(argv, args, { allowFile: false });
    if (args.batch !== undefined) {
      if (!BATCH_STRATEGIES.has(args.batch)) throw new Error(`Invalid batch strategy: ${args.batch}. Expected none, by-language, or by-directory.`);
      argv.push(`--batch=${args.batch}`);
    }
    if (args.resume !== undefined) argv.push(`--resume=${safeIdentifier(args.resume, 'resume')}`);
    if (args.max_tokens_budget !== undefined) argv.push(`--max-tokens-budget=${nonNegativeInteger(args.max_tokens_budget, 'max_tokens_budget')}`);
    if (args.provider !== undefined) argv.push(`--provider=${safeIdentifier(args.provider, 'provider')}`);
    if (args.model !== undefined) argv.push(`--model=${safeIdentifier(args.model, 'model')}`);
    return argv;
  }

  const scope = reviewScope(args);
  const argv = operation === 'preview' ? ['delegate', 'preview', '--format=json', ...scope]
    : operation === 'rules' ? ['delegate', 'rule', '--format=json', ...scope]
    : operation === 'review' ? ['review', '--format=json', '--audience=agent', ...scope]
    : null;
  if (!argv) throw new Error(`Unknown OCR operation: ${operation}`);

  if (operation === 'review') {
    if (args.preview && args.analysis) throw new Error('preview cannot be combined with analysis.');
    if (args.preview && args.resume) throw new Error('preview cannot be combined with resume.');
    if (args.analysis && args.resume) throw new Error('analysis cannot be combined with resume.');
    if (args.analysis_max_tokens_budget !== undefined && !args.analysis) {
      throw new Error('analysis_max_tokens_budget requires analysis: true.');
    }
    if (args.preview) argv.push('--preview');
    if (args.analysis) argv.push('--analysis');
    if (args.plan) argv.push('--plan');
    if (args.effort !== undefined) {
      if (!EFFORTS.has(args.effort)) throw new Error(`Invalid effort: ${args.effort}. Expected low, medium, or high.`);
      argv.push(`--effort=${args.effort}`);
    }
    if (args.resume !== undefined) argv.push(`--resume=${safeIdentifier(args.resume, 'resume')}`);
    if (args.max_tokens_budget !== undefined) argv.push(`--max-tokens-budget=${nonNegativeInteger(args.max_tokens_budget, 'max_tokens_budget')}`);
    if (args.analysis_max_tokens_budget !== undefined) {
      argv.push(`--analysis-max-tokens-budget=${nonNegativeInteger(args.analysis_max_tokens_budget, 'analysis_max_tokens_budget')}`);
    }
    if (args.provider !== undefined) argv.push(`--provider=${safeIdentifier(args.provider, 'provider')}`);
    if (args.model !== undefined) argv.push(`--model=${safeIdentifier(args.model, 'model')}`);
  }

  if (args.exclude !== undefined) argv.push(`--exclude=${text(args.exclude, 'exclude')}`);
  appendBackgroundArgs(argv, args, { allowFile: true });
  if (args.rule !== undefined) argv.push(`--rule=${text(args.rule, 'rule', 32768)}`);

  if (operation === 'rules') {
    if (!Array.isArray(args.paths) || args.paths.length < 1 || args.paths.length > 200) throw new Error('paths must contain 1–200 repository-relative paths.');
    for (const file of args.paths) safeRelativePath(file, 'Rule paths');
    argv.push('--', ...args.paths);
  }
  return argv;
}

export function parseResult(operation, stdout, options = {}) {
  if (operation === 'llm-test') return { message: stdout.trim() };
  if (operation === 'health') return { output: stdout.trim() };
  let data;
  try { data = JSON.parse(stdout); } catch { throw new Error('OCR returned invalid JSON. No review result is available; do not interpret this as a clean review.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('OCR returned an unexpected result shape.');
  if (operation === 'preview' || operation === 'rules') {
    if (data.schema_version !== '1') throw new Error(`Unsupported OCR delegation schema: ${data.schema_version}.`);
    const field = operation === 'preview' ? 'reviewable_files' : 'groups';
    if (!Array.isArray(data[field])) throw new Error(`OCR result is missing ${field}.`);
  } else if ((operation === 'review' || operation === 'scan') && options.preview) {
    if (!Number.isInteger(data.reviewable_count)) throw new Error('OCR preview result is missing reviewable_count.');
  } else if (operation === 'review' || operation === 'scan') {
    if (typeof data.status !== 'string' || !(data.comments === null || Array.isArray(data.comments))) {
      throw new Error('OCR report is missing required status or comments fields.');
    }
  }
  return data;
}
