// SPDX-License-Identifier: Apache-2.0
import { parseArgs } from 'node:util';
import { buildArguments, parseResult, resolveRepository } from './arguments.js';
import { checkHealth } from './health.js';
import { redact } from './runner.js';
import {
  effectiveReportStatus,
  isCleanReportStatus,
  renderDelegatePreviewText,
  renderManagedReportText,
  settleManagedReport,
} from './report.js';

/** Split slash-command input into argv tokens, honoring single and double quotes. */
export function tokenizeCommandInput(input = '') {
  const tokens = [];
  for (const match of String(input).matchAll(/"([^"]*)"|'([^']*)'|([^\s'"]+)|(['"])/g)) {
    const [, doubleQuoted, singleQuoted, bare, unmatched] = match;
    if (unmatched) throw new Error('Unclosed quote in command arguments.');
    tokens.push(doubleQuoted ?? singleQuoted ?? bare);
  }
  return tokens;
}

function parseIntFlag(raw, label) {
  if (!/^\d+$/.test(raw)) throw new Error(`--${label} must be a non-negative integer.`);
  const value = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value)) throw new Error(`--${label} is out of range.`);
  return value;
}

export function parsePreviewCommandArgs(rawInput) {
  const { values } = parseArgs({
    args: tokenizeCommandInput(rawInput),
    strict: true,
    allowPositionals: false,
    options: {
      repo: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      commit: { type: 'string', short: 'c' },
      exclude: { type: 'string' },
      rule: { type: 'string' },
      background: { type: 'string', short: 'b' },
      'background-file': { type: 'string', short: 'B' },
    },
  });
  const { 'background-file': backgroundFile, ...rest } = values;
  return backgroundFile === undefined ? rest : { ...rest, background_file: backgroundFile };
}

export function parseReviewCommandArgs(rawInput) {
  const { values } = parseArgs({
    args: tokenizeCommandInput(rawInput),
    strict: true,
    allowPositionals: false,
    options: {
      repo: { type: 'string' },
      from: { type: 'string' },
      to: { type: 'string' },
      commit: { type: 'string', short: 'c' },
      exclude: { type: 'string' },
      rule: { type: 'string' },
      background: { type: 'string', short: 'b' },
      'background-file': { type: 'string', short: 'B' },
      preview: { type: 'boolean', short: 'p' },
      analysis: { type: 'boolean' },
      plan: { type: 'boolean' },
      effort: { type: 'string' },
      resume: { type: 'string' },
      'max-tokens-budget': { type: 'string' },
      'analysis-max-tokens-budget': { type: 'string' },
      provider: { type: 'string' },
      model: { type: 'string' },
    },
  });
  const {
    'background-file': backgroundFile,
    'max-tokens-budget': maxTokensBudget,
    'analysis-max-tokens-budget': analysisMaxTokensBudget,
    ...rest
  } = values;
  const out = { ...rest };
  if (backgroundFile !== undefined) out.background_file = backgroundFile;
  if (maxTokensBudget !== undefined) out.max_tokens_budget = parseIntFlag(maxTokensBudget, 'max-tokens-budget');
  if (analysisMaxTokensBudget !== undefined) {
    out.analysis_max_tokens_budget = parseIntFlag(analysisMaxTokensBudget, 'analysis-max-tokens-budget');
  }
  return out;
}

export function parseScanCommandArgs(rawInput) {
  const { values } = parseArgs({
    args: tokenizeCommandInput(rawInput),
    strict: true,
    allowPositionals: false,
    options: {
      repo: { type: 'string' },
      path: { type: 'string', multiple: true },
      exclude: { type: 'string' },
      rule: { type: 'string' },
      background: { type: 'string', short: 'b' },
      preview: { type: 'boolean', short: 'p' },
      resume: { type: 'string' },
      batch: { type: 'string' },
      'no-plan': { type: 'boolean' },
      'no-dedup': { type: 'boolean' },
      'no-summary': { type: 'boolean' },
      'max-tokens-budget': { type: 'string' },
      provider: { type: 'string' },
      model: { type: 'string' },
    },
  });
  const {
    path: rawPaths,
    'no-plan': noPlan,
    'no-dedup': noDedup,
    'no-summary': noSummary,
    'max-tokens-budget': maxTokensBudget,
    ...rest
  } = values;
  const out = { ...rest };
  if (rawPaths !== undefined) {
    const paths = rawPaths.flatMap(entry => entry.split(',')).map(item => item.trim()).filter(Boolean);
    if (paths.length === 0) throw new Error('--path needs at least one repository-relative path.');
    out.paths = paths;
  }
  if (noPlan) out.no_plan = true;
  if (noDedup) out.no_dedup = true;
  if (noSummary) out.no_summary = true;
  if (maxTokensBudget !== undefined) out.max_tokens_budget = parseIntFlag(maxTokensBudget, 'max-tokens-budget');
  return out;
}

function errorText(error) {
  return redact(error instanceof Error ? error.message : String(error));
}

export function registerCommands(cmdCtx, { config, run, lifetimeSignal, track }) {
  cmdCtx.commands.register({
    name: 'ocr-health',
    description: 'Check that the bundled or configured Open Code Review binary is runnable under the DSH sandbox.',
    handler: async ({ agent, rawInput = '', signal }) => {
      if (String(rawInput).trim().length > 0) {
        return { kind: 'error', text: '/ocr-health takes no arguments.' };
      }
      return track(async () => {
        signal.throwIfAborted();
        lifetimeSignal.throwIfAborted();
        let cwd;
        try {
          cwd = await resolveRepository({}, { agent }, cmdCtx, signal);
        } catch (error) {
          signal.throwIfAborted();
          lifetimeSignal.throwIfAborted();
          return { kind: 'error', text: `Could not resolve session working directory: ${errorText(error)}` };
        }
        const health = await checkHealth({
          config, run, cwd,
          exec: { agent, signal, name: 'ocr_health', callId: 'cmd:ocr-health' },
          lifetimeSignal,
        });
        return { kind: health.status === 'ok' ? 'success' : 'error', text: health.detail };
      });
    },
  });

  cmdCtx.commands.register({
    name: 'ocr-preview',
    description: 'Preview reviewable Git changes with Open Code Review without calling a model.',
    handler: async ({ agent, rawInput, signal }) => track(async () => {
      signal.throwIfAborted();
      lifetimeSignal.throwIfAborted();
      try {
        const args = parsePreviewCommandArgs(rawInput);
        const cwd = await resolveRepository(args, { agent }, cmdCtx, signal);
        const argv = buildArguments('preview', args);
        const stdout = await run(argv, cwd, { agent, signal, name: 'ocr_preview', callId: 'cmd:ocr-preview' }, args, config.delegateTimeoutMs);
        const data = parseResult('preview', stdout);
        return { kind: 'success', text: renderDelegatePreviewText(data) };
      } catch (error) {
        signal.throwIfAborted();
        lifetimeSignal.throwIfAborted();
        return { kind: 'error', text: errorText(error) };
      }
    }),
  });

  if (!config.enableManagedReview) return;

  cmdCtx.commands.register({
    name: 'ocr-review',
    description: 'Run an OCR-managed diff review using OCR’s configured model. Pass --preview to inspect scope without a model.',
    handler: async ({ agent, rawInput, signal }) => track(async () => {
      signal.throwIfAborted();
      lifetimeSignal.throwIfAborted();
      try {
        const args = parseReviewCommandArgs(rawInput);
        const cwd = await resolveRepository(args, { agent }, cmdCtx, signal);
        const argv = buildArguments('review', args);
        const timeout = args.preview ? config.delegateTimeoutMs : config.reviewTimeoutMs;
        const outcome = await run(argv, cwd, { agent, signal, name: 'ocr_review', callId: 'cmd:ocr-review' }, args, timeout, { returnOutcome: true });
        const report = settleManagedReport('review', outcome, { preview: !!args.preview });
        const status = effectiveReportStatus(report, { preview: !!args.preview });
        return {
          kind: isCleanReportStatus(status) ? 'success' : 'error',
          text: renderManagedReportText('review', report, { preview: !!args.preview }),
        };
      } catch (error) {
        signal.throwIfAborted();
        lifetimeSignal.throwIfAborted();
        return { kind: 'error', text: errorText(error) };
      }
    }),
  });

  cmdCtx.commands.register({
    name: 'ocr-scan',
    description: 'Run an OCR-managed full-file scan without requiring a Git diff. Pass --preview to inspect scope without a model.',
    handler: async ({ agent, rawInput, signal }) => track(async () => {
      signal.throwIfAborted();
      lifetimeSignal.throwIfAborted();
      try {
        const args = parseScanCommandArgs(rawInput);
        const cwd = await resolveRepository(args, { agent }, cmdCtx, signal);
        const argv = buildArguments('scan', args);
        const timeout = args.preview ? config.delegateTimeoutMs : config.reviewTimeoutMs;
        const outcome = await run(argv, cwd, { agent, signal, name: 'ocr_scan', callId: 'cmd:ocr-scan' }, args, timeout, { returnOutcome: true });
        const report = settleManagedReport('scan', outcome, { preview: !!args.preview });
        const status = effectiveReportStatus(report, { preview: !!args.preview });
        return {
          kind: isCleanReportStatus(status) ? 'success' : 'error',
          text: renderManagedReportText('scan', report, { preview: !!args.preview }),
        };
      } catch (error) {
        signal.throwIfAborted();
        lifetimeSignal.throwIfAborted();
        return { kind: 'error', text: errorText(error) };
      }
    }),
  });
}
