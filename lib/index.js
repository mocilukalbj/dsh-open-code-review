// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Schema from '@deepseek-ai/schemastery';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { buildArguments, parseResult, resolveRepository } from './arguments.js';
import { registerCommands } from './commands.js';
import { checkHealth } from './health.js';
import { settleManagedReport } from './report.js';
import { createRunner, redact } from './runner.js';
import { liveConfigView, readEnableManagedReview, readOcrPath } from './config-view.js';

export const name = 'open-code-review';
export const inject = ['tools', 'skills', 'subprocess', 'sandboxPolicy', 'sandbox'];
export const Config = Schema.object({
  ocrPath: Schema.string().default('').volatile().description('Optional absolute native OCR executable. By default use the bundled official binary.'),
  ocrHome: Schema.string().default('').description('Optional absolute directory for OCR_HOME persistent CLI storage (supported in OCR 1.14.5+).'),
  enableManagedReview: Schema.boolean().default(false).volatile().description('Expose full OCR-managed review, scan, LLM connectivity tools, and /ocr-review / /ocr-scan commands. Requires separate OCR model configuration.'),
  delegateTimeoutMs: Schema.natural().min(1000).max(300000).default(60000).description('Time limit for deterministic OCR commands, in milliseconds.'),
  reviewTimeoutMs: Schema.natural().min(1000).max(3600000).default(900000).description('Time limit for OCR-managed reviews and scans, in milliseconds.'),
  maxOutputBytes: Schema.natural().min(4096).max(67108864).default(8388608).description('Maximum captured JSON bytes. Oversized output fails explicitly.'),
  forwardEnv: Schema.array(Schema.string()).default([]).description('Explicit environment-variable names to forward to OCR, e.g. DEEPSEEK_API_KEY. Values are never stored here.'),
});

const scope = {
  repo: { type: 'string', description: 'Repository directory; defaults to the current DSH session workspace.' },
  from: { type: 'string', description: 'Base Git ref; reviews changes since merge-base with to.' },
  to: { type: 'string', description: 'Target Git ref; defaults to HEAD when from is supplied.' },
  commit: { type: 'string', description: 'One commit to review; mutually exclusive with from/to.' },
  rule: { type: 'string', description: 'Optional OCR rule.json path, relative to the repository or absolute.' },
};
const backgroundParams = {
  background: { type: 'string', description: 'Brief requirements and business context (up to 8000 characters). Mutually exclusive with background_file.' },
  background_file: { type: 'string', description: 'Path to a Markdown background context file (relative paths resolve from repo root; max 1 MiB raw / 8000 chars sanitized). Mutually exclusive with background.' },
};
const permissions = {
  sandbox_permissions: { type: 'string', enum: ['workspace-write', 'danger-full-access'], description: 'Optional wider file access for this call only; requires host approval and justification. Omit normally.' },
  justification: { type: 'string', description: 'Reason for the user when requesting sandbox_permissions; both fields must be supplied together.' },
};
const skillPath = fileURLToPath(new URL('../skills/open-code-review/SKILL.md', import.meta.url));

export function apply(ctx, config) {
  const lifetime = new AbortController();
  const pending = new Set();
  // Volatile fields read live through this view; other fields snapshot.
  const live = liveConfigView(config);
  const run = createRunner(ctx, live, lifetime.signal);

  const track = fn => {
    const task = fn();
    pending.add(task);
    return task.finally(() => pending.delete(task));
  };

  ctx.tools.register(defineTool({
    name: 'ocr_health',
    description: 'Check whether the bundled or configured Alibaba Open Code Review binary is runnable under the DSH sandbox and report its version. Does not call an LLM or test model credentials.',
    parameters: { repo: scope.repo, ...permissions },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          status: { type: 'string', required: true, description: 'ok when OCR responded with a recognized version, unavailable if binary missing, error otherwise.' },
          source: { type: 'string', required: true, description: 'bundled or custom (when ocrPath is set).' },
          executable: { type: 'string', required: true, description: 'Resolved absolute binary path, empty when unavailable.' },
          version: { type: 'string', required: true, description: 'Reported OCR version, empty when unavailable or unrecognized.' },
          detail: { type: 'string', required: true, description: 'Human-readable one-line diagnosis.' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.detail }],
    },
    isConcurrencySafe: () => true,
    execute(args, exec) {
      return track(async () => {
        exec.signal?.throwIfAborted();
        lifetime.signal.throwIfAborted();
        let cwd;
        try {
          cwd = (exec.agent || args.repo !== undefined)
            ? await resolveRepository(args, exec, ctx, exec.signal)
            : process.cwd();
        } catch (error) {
          exec.signal?.throwIfAborted();
          lifetime.signal.throwIfAborted();
          return {
            status: 'error',
            source: readOcrPath(config) ? 'custom' : 'bundled',
            executable: '',
            version: '',
            detail: `Could not resolve working directory: ${redact(error instanceof Error ? error.message : String(error))}`,
          };
        }
        return checkHealth({
          config: live, run, cwd, exec, args,
          lifetimeSignal: lifetime.signal,
          timeoutMs: Math.min(config.delegateTimeoutMs, 10_000),
        });
      });
    },
  }));

  const register = (toolName, description, parameters, operation) => {
    const managed = operation === 'review' || operation === 'scan';
    ctx.tools.register(defineTool({
      name: toolName, description, parameters: { ...parameters, ...permissions },
      output: {
        schema: { type: 'object', additionalProperties: true },
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
      },
      // Reviews may share OCR state; serialize calls through the normal host scheduler.
      isConcurrencySafe: () => false,
      execute(args, exec) {
        return track(async () => {
          const cwd = await resolveRepository(args, exec, ctx, exec.signal);
          const argv = buildArguments(operation, args);
          const timeout = managed && !args.preview ? config.reviewTimeoutMs : config.delegateTimeoutMs;
          if (managed) {
            const outcome = await run(argv, cwd, exec, args, timeout, { returnOutcome: true });
            return settleManagedReport(operation, outcome, { preview: !!args.preview });
          }
          const stdout = await run(argv, cwd, exec, args, timeout);
          return parseResult(operation, stdout);
        });
      },
    }));
  };

  register('ocr_preview', 'Select reviewable Git changes with Alibaba Open Code Review. Returns schema_version, scope, merge-base, reviewable_files and exclusions. Does not call an LLM. Load the open-code-review skill for the full host-model review workflow.', {
    ...scope,
    exclude: { type: 'string', description: 'Additional comma-separated exclude globs.' },
    ...backgroundParams,
  }, 'preview');

  register('ocr_rules', 'Resolve OCR review rules for repository-relative paths, grouped by shared rule. Does not call an LLM. Pass the same scope as ocr_preview for content-aware matching. OCR loads rule.json from the current checkout, not historical Git revisions.', {
    ...scope,
    exclude: { type: 'string', description: 'Additional comma-separated exclude globs.' },
    ...backgroundParams,
    paths: { type: 'array', items: { type: 'string' }, required: true, description: '1–200 file paths from ocr_preview.reviewable_files.' },
  }, 'rules');

  const managedRegistered = readEnableManagedReview(config);
  if (managedRegistered) {
    register('ocr_review', 'Run the complete OCR-managed review using its separately configured LLM. Supports workspace, commit, and branch-range reviews, optional Behavior & Impact analysis (--analysis), effort presets, planning, and session resume. Partial operational failures preserve structured JSON findings alongside explicit failed metadata.', {
      ...scope,
      exclude: { type: 'string', description: 'Additional comma-separated exclude globs.' },
      ...backgroundParams,
      preview: { type: 'boolean', description: 'Preview reviewable files without calling an LLM. Mutually exclusive with analysis and resume.' },
      analysis: { type: 'boolean', description: 'Include Behavior & Impact analysis report alongside findings (supported in workspace snapshot, commit, and range modes).' },
      effort: { type: 'string', enum: ['low', 'medium', 'high'], description: 'Review effort preset controlling review rounds (1/2/3).' },
      plan: { type: 'boolean', description: 'Allow opt-in review planning for this run.' },
      resume: { type: 'string', description: 'Resume an interrupted review session ID. Mutually exclusive with preview and analysis.' },
      max_tokens_budget: { type: 'integer', description: 'Cap total review token usage (input+output; 0 = unlimited).' },
      analysis_max_tokens_budget: { type: 'integer', description: 'Separate token budget cap for analysis only (requires analysis: true).' },
      provider: { type: 'string', description: 'Override configured OCR LLM provider for this run.' },
      model: { type: 'string', description: 'Override configured OCR LLM model for this run.' },
    }, 'review');

    register('ocr_scan', 'Run an OCR-managed full-file code scan without requiring a Git diff, using OCR’s separately configured LLM. Set preview: true to inspect candidate files without calling a model.', {
      repo: scope.repo,
      rule: scope.rule,
      paths: { type: 'array', items: { type: 'string' }, description: 'Optional 1–200 repository-relative directories or files to scan (default: whole repo).' },
      exclude: { type: 'string', description: 'Additional comma-separated exclude globs.' },
      background: { type: 'string', description: 'Brief requirements and business context for the scan.' },
      preview: { type: 'boolean', description: 'Preview files selected for scanning without calling an LLM. Mutually exclusive with resume.' },
      resume: { type: 'string', description: 'Resume an interrupted scan session ID.' },
      batch: { type: 'string', enum: ['none', 'by-language', 'by-directory'], description: 'Override scan batching strategy.' },
      no_plan: { type: 'boolean', description: 'Skip the per-file PLAN_TASK pre-pass.' },
      no_dedup: { type: 'boolean', description: 'Skip per-batch comment deduplication.' },
      no_summary: { type: 'boolean', description: 'Skip the post-run project summary task.' },
      max_tokens_budget: { type: 'integer', description: 'Cap total scan token usage (0 = unlimited).' },
      provider: { type: 'string', description: 'Override configured OCR LLM provider for this run.' },
      model: { type: 'string', description: 'Override configured OCR LLM model for this run.' },
    }, 'scan');

    register('ocr_llm_test', 'Test the separately configured OCR LLM endpoint. Makes a model-service request; unnecessary for host-model delegation.', {
      repo: scope.repo,
    }, 'llm-test');
  }

  // Register slash commands when the host profile mounts @deepseek-ai/dsh-commands.
  ctx.inject(['commands'], cmdCtx => {
    // Snapshot the managed gate for commands: slash commands must match the
    // tools registered at load, not flip live when the card saves new values.
    registerCommands(cmdCtx, { config: Object.create(live, { enableManagedReview: { value: managedRegistered, enumerable: true } }), run, lifetimeSignal: lifetime.signal, track });
  });

  const content = readFileSync(skillPath, 'utf8').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  ctx.skills.register({
    name: 'open-code-review',
    description: 'Review workspace changes, branches, PRs or commits using Alibaba OCR file selection and rules, with this DSH agent as reviewer. No additional OCR API key. 中文代码审查。',
    source: 'bundled', path: skillPath, content,
  });

  // Web settings card backend (optional): deferred settings wiring so
  // compositions without the settings service keep delegate mode intact.
  // apply/disable degrade to a named refusal when settings is absent.
  let settingsService;
  ctx.inject(['settings'], child => {
    child.effect(() => {
      settingsService = child.settings;
      let cancel;
      try {
        cancel = child.settings.configure?.({ auto: false }, ctx.fiber);
      } catch {
        cancel = undefined;
      }
      return () => {
        settingsService = undefined;
        try { cancel?.(); } catch { /* already released */ }
      };
    });
  });
  // Loaded lazily: lib/card.js statically imports the Typert protocol, so a
  // composition without that peer must not fail loading delegate mode.
  void import('./card.js').then(module => {
    if (lifetime.signal.aborted) return;
    try {
      module.installCardRemote(ctx, {
        config,
        lifetimeSignal: lifetime.signal,
        getSettings: () => {
          if (settingsService) return settingsService;
          try {
            return ctx.get('settings', false) || undefined;
          } catch {
            return undefined;
          }
        },
      });
    } catch {
      // Card backend is optional; delegate tools above stay registered.
    }
  }).catch(() => {
    // Card module unavailable in this composition; delegate mode unaffected.
  });

  ctx.effect(() => async () => {
    lifetime.abort(new Error('Open Code Review plugin unloaded.'));
    await Promise.allSettled(pending);
  }, 'stop-open-code-review-processes');
}
