// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol';
import { buildArguments, parseResult } from './arguments.js';
import { enumerateOcrCandidates, validateOcrPath } from './detect.js';
import { checkHealth } from './health.js';
import { createRunner, redact } from './runner.js';
import { liveConfigView, readDelegateTimeoutMs, readEnableManagedReview, readOcrPath, readVolatileValue } from './config-view.js';

export { liveConfigView, readDelegateTimeoutMs, readEnableManagedReview, readOcrPath, readVolatileValue } from './config-view.js';

// Host half of the web settings card: detection, validation, read-only
// provider status, an explicit LLM connectivity test, and apply/disable
// persistence for the two volatile plugin settings (`ocrPath`,
// `enableManagedReview`). Persistence goes through the host settings
// service (`ctx.settings.update`), which owns the profile patch file
// (locks, atomic write, reconcile/restore); this module never writes
// `~/.opencodereview/config.json` and never returns API key values.
// Missing optional services degrade to named structured errors; the
// delegate tools registered in lib/index.js are unaffected.

export const REMOTE_NAMESPACE = 'openCodeReview';
export const SETTINGS_NAMESPACE = 'open-code-review';
export const PACKAGE_NAME = 'dsh-open-code-review';
export const REMOTE_METHODS = ['probe', 'validate', 'providerStatus', 'llmTest', 'apply', 'disable'];
export const SETTINGS_UNAVAILABLE_ERROR = 'settings service unavailable in this profile; edit cordis.patch.yml config: manually';

const MAX_DETAIL_CHARS = 4000;
const MAX_PROBE_CANDIDATES = 8;

/** npm before brew, mirroring the detection channel convention. */
export function inferInstallChannel(candidate) {
  const text = String(candidate ?? '');
  if (/(^|[\\/])node_modules([\\/]|$)/.test(text)) return 'npm';
  if (/Cellar|Homebrew/.test(text)) return 'brew';
  return 'unknown';
}

/** Strict single-object Remote request validation (unknown keys refused). */
export function validateRemoteRequest(request, allowedKeys = []) {
  if (request === undefined) return { ok: true, request: {} };
  if (!request || typeof request !== 'object' || Array.isArray(request)) {
    return { ok: false, error: 'request must be an object' };
  }
  for (const key of Object.keys(request)) {
    if (!allowedKeys.includes(key)) return { ok: false, error: `unknown request field: ${key}` };
  }
  return { ok: true, request };
}

export function isSettingsConflict(error) {
  if (error?.code === 'SETTINGS_CONFLICT' || error?.name === 'SettingsConflictError') return true;
  const text = `${error?.name ?? ''} ${error?.code ?? ''} ${error instanceof Error ? error.message : String(error ?? '')}`;
  return /SETTINGS_CONFLICT/.test(text);
}

export function buildApplyPatch(ocrPath) {
  return { ocrPath, enableManagedReview: true };
}

export function buildDisablePatch() {
  return { enableManagedReview: false };
}

export const REQUEST_FIELDS = {
  probe: ['manualPath'],
  validate: ['path'],
  providerStatus: [],
  llmTest: ['path'],
  apply: ['ocrPath', 'revision'],
  disable: ['revision'],
};

// The gateway's $mount contribution check requires every parameter to carry
// a strict codec (it reads codec.mode); src-json results need none. The
// parser only checks shape here — field-level validation stays in each
// method (validateRemoteRequest), which mirrors these field lists.
export function strictRequestCodec(typeSymbol, fields) {
  return {
    mode: 'strict',
    typeSymbol,
    create: () => ({
      parse(value) {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('request must be an object');
        for (const key of Object.keys(value)) {
          if (!fields.includes(key)) throw new Error(`unknown request field: ${key}`);
        }
        return value;
      },
    }),
  };
}

export function cardDescriptors(packageName = PACKAGE_NAME) {
  return REMOTE_METHODS.map(method => ({
    id: `${packageName}#${REMOTE_NAMESPACE}/${method}`,
    service: REMOTE_NAMESPACE,
    namespace: REMOTE_NAMESPACE,
    method,
    invocation: { kind: 'direct' },
    parameters: [{
      name: 'request',
      wire: 'request',
      source: 'json',
      codec: strictRequestCodec(`${packageName}#${REMOTE_NAMESPACE}/${method}-request`, REQUEST_FIELDS[method] ?? []),
    }],
    result: { mode: 'src-json' },
  }));
}

function sanitizeName(value) {
  if (typeof value !== 'string') return '';
  return redact(value.trim().replace(/\s+/g, ' ')).slice(0, 256);
}

/**
 * Read-only provider status from the effective OCR home
 * (`ocrHome` when configured, else `~/.opencodereview`). Only provider
 * and model names are returned; key-shaped values are never read out.
 */
export function readProviderStatus({ config, homedir, fsImpl } = {}) {
  const homeDir = homedir ?? os.homedir();
  const fsAccess = fsImpl ?? fs;
  const ocrHome = typeof readVolatileValue(config, 'ocrHome', '') === 'string'
    ? readVolatileValue(config, 'ocrHome', '')
    : '';
  let baseDir;
  if (ocrHome) {
    if (!path.isAbsolute(ocrHome) || ocrHome.includes('\0')) {
      return {
        configured: false,
        configPath: '',
        detail: 'Configured ocrHome is not an absolute path without NUL; provider status unavailable. Fix ocrHome in the plugin config. Delegate mode is unaffected.',
      };
    }
    baseDir = ocrHome;
  } else {
    baseDir = path.join(homeDir, '.opencodereview');
  }
  const configPath = path.join(baseDir, 'config.json');
  let text;
  try {
    const stat = fsAccess.statSync(configPath);
    if (!stat.isFile() || stat.size > 1024 * 1024) {
      return {
        configured: false,
        configPath,
        detail: 'OCR config.json is not a readable file within size limits; provider status unavailable. Delegate mode is unaffected.',
      };
    }
    text = fsAccess.readFileSync(configPath, 'utf8');
  } catch {
    return {
      configured: false,
      configPath,
      detail: 'No OCR provider configured for managed mode (no config.json found). Delegate mode is unaffected.',
    };
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return {
      configured: false,
      configPath,
      detail: 'OCR config.json is not valid JSON; provider status unavailable. Delegate mode is unaffected.',
    };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return {
      configured: false,
      configPath,
      detail: 'OCR config.json has an unexpected shape; provider status unavailable. Delegate mode is unaffected.',
    };
  }
  const provider = sanitizeName(data.provider);
  const model = sanitizeName(data.model);
  const configured = provider.length > 0;
  return {
    configured,
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    configPath,
    detail: redact(configured
      ? `OCR provider ${provider}${model ? ` with model ${model}` : ''} is configured in config.json. API keys are never shown.`
      : 'OCR config.json has no provider set; managed mode is not configured. Delegate mode is unaffected.'),
  };
}

function describeFailure(error) {
  return redact(error instanceof Error ? error.message : String(error)).slice(-1000);
}

function validRevision(revision) {
  if (revision === undefined) return true;
  if (Number.isInteger(revision) && revision >= 0) return true;
  return typeof revision === 'string' && revision.length > 0 && revision.length <= 256;
}

/**
 * Remote service behind the web settings card. Every method takes one
 * `request` object (the gateway reads parameter names from source) and
 * returns a structured result instead of throwing across the wire.
 */
export class OpenCodeReviewCardService extends TypertRemoteService {
  constructor(ctx, deps = {}) {
    super(ctx, REMOTE_NAMESPACE);
    this._deps = {
      config: deps.config ?? {},
      lifetimeSignal: deps.lifetimeSignal,
      getSettings: typeof deps.getSettings === 'function' ? deps.getSettings : () => undefined,
      enumerateCandidates: typeof deps.enumerateCandidates === 'function'
        ? deps.enumerateCandidates
        : () => enumerateOcrCandidates({ fs: deps.fs ?? fs }),
      homedir: deps.homedir ?? os.homedir(),
      fsImpl: deps.fs ?? fs,
      makeRunner: typeof deps.makeRunner === 'function'
        ? deps.makeRunner
        : cfg => createRunner(ctx, cfg, deps.lifetimeSignal),
      checkHealth: typeof deps.checkHealth === 'function' ? deps.checkHealth : checkHealth,
      cwd: deps.cwd ?? process.cwd(),
    };
  }

  _current() {
    return {
      ocrPath: readOcrPath(this._deps.config),
      enableManagedReview: readEnableManagedReview(this._deps.config),
    };
  }

  _tempConfig(ocrPath) {
    return { ...liveConfigView(this._deps.config), ocrPath };
  }

  async _probeCandidate(candidate) {
    const cfg = this._tempConfig(candidate);
    try {
      const run = this._deps.makeRunner(cfg);
      const health = await this._deps.checkHealth({
        config: cfg,
        run,
        cwd: this._deps.cwd,
        exec: {},
        args: {},
        lifetimeSignal: this._deps.lifetimeSignal,
        timeoutMs: Math.min(readDelegateTimeoutMs(cfg), 10_000),
      });
      if (health?.status === 'ok') {
        return {
          ok: true,
          version: typeof health.version === 'string' ? health.version : '',
          detail: redact(health.detail || ''),
          sandboxDenied: false,
        };
      }
      const detail = redact(health?.detail || 'OCR --version probe did not succeed.');
      return { ok: false, detail, sandboxDenied: /sandbox/i.test(detail) };
    } catch (error) {
      const detail = describeFailure(error);
      return { ok: false, detail, sandboxDenied: /sandbox/i.test(detail) };
    }
  }

  async probe(request) {
    const current = this._current();
    const checked = validateRemoteRequest(request, ['manualPath']);
    if (!checked.ok) return { candidates: [], diagnostics: [checked.error], current };
    const diagnostics = [];
    let paths;
    if (checked.request.manualPath !== undefined) {
      const verdict = validateOcrPath(checked.request.manualPath, { fs: this._deps.fsImpl });
      if (!verdict.ok) return { candidates: [], diagnostics: [verdict.reason], current };
      paths = [verdict.path];
    } else {
      try {
        paths = this._deps.enumerateCandidates();
      } catch (error) {
        return { candidates: [], diagnostics: [`detection failed: ${describeFailure(error)}`], current };
      }
      if (!Array.isArray(paths)) paths = [];
      if (paths.length > MAX_PROBE_CANDIDATES) {
        diagnostics.push(`truncated: ${paths.length - MAX_PROBE_CANDIDATES} further candidate(s) not probed`);
        paths = paths.slice(0, MAX_PROBE_CANDIDATES);
      }
    }
    const candidates = [];
    for (const candidate of paths) {
      const verdict = validateOcrPath(candidate, { fs: this._deps.fsImpl });
      if (!verdict.ok) {
        diagnostics.push(`${redact(String(candidate)).slice(0, 512)}: ${verdict.reason}`);
        continue;
      }
      const probed = await this._probeCandidate(verdict.path);
      if (probed.ok) {
        let realpath = verdict.path;
        try {
          realpath = this._deps.fsImpl.realpathSync(verdict.path);
        } catch {
          // Display-only: keep the literal candidate path.
        }
        candidates.push({
          path: verdict.path,
          version: probed.version,
          channel: inferInstallChannel(realpath),
          realpath,
        });
      } else {
        diagnostics.push(`${probed.sandboxDenied ? 'sandbox-denied' : 'probe failed'}: ${verdict.path}: ${probed.detail.slice(-500)}`);
      }
    }
    let revision;
    try {
      const settings = this._deps.getSettings();
      const described = await settings?.describe?.();
      const entry = Array.isArray(described) ? described.find(candidate => candidate && candidate.ns === SETTINGS_NAMESPACE) : undefined;
      if (entry && validRevision(entry.revision)) revision = entry.revision;
    } catch {
      // Best-effort: the client falls back to its config-form snapshot.
    }
    return { candidates, diagnostics, current, ...(revision !== undefined ? { revision } : {}) };
  }

  async validate(request) {
    const checked = validateRemoteRequest(request, ['path']);
    if (!checked.ok) return { ok: false, reason: checked.error };
    if (typeof checked.request.path !== 'string') return { ok: false, reason: 'path must be a string' };
    const verdict = validateOcrPath(checked.request.path, { fs: this._deps.fsImpl });
    if (!verdict.ok) return { ok: false, reason: verdict.reason };
    const probed = await this._probeCandidate(verdict.path);
    if (probed.ok) return { ok: true, version: probed.version };
    return { ok: false, reason: `${probed.sandboxDenied ? 'sandbox-denied: ' : ''}${probed.detail.slice(-1000)}` };
  }

  async providerStatus(request) {
    const checked = validateRemoteRequest(request, []);
    if (!checked.ok) return { configured: false, configPath: '', detail: checked.error };
    try {
      return readProviderStatus({
        config: this._deps.config,
        homedir: this._deps.homedir,
        fsImpl: this._deps.fsImpl,
      });
    } catch (error) {
      return { configured: false, configPath: '', detail: describeFailure(error) };
    }
  }

  async llmTest(request) {
    const checked = validateRemoteRequest(request, ['path']);
    if (!checked.ok) return { ok: false, detail: checked.error };
    let ocrPath = this._current().ocrPath;
    if (checked.request.path !== undefined) {
      if (typeof checked.request.path !== 'string' || !checked.request.path) {
        return { ok: false, detail: 'path must be a non-empty string' };
      }
      const verdict = validateOcrPath(checked.request.path, { fs: this._deps.fsImpl });
      if (!verdict.ok) return { ok: false, detail: verdict.reason };
      ocrPath = verdict.path;
    }
    const cfg = this._tempConfig(ocrPath);
    try {
      const run = this._deps.makeRunner(cfg);
      const stdout = await run(buildArguments('llm-test'), this._deps.cwd, {}, {}, readDelegateTimeoutMs(cfg));
      const message = parseResult('llm-test', String(stdout)).message;
      return { ok: true, detail: redact(message).trim().slice(-MAX_DETAIL_CHARS) || 'OCR LLM test succeeded.' };
    } catch (error) {
      return { ok: false, detail: describeFailure(error).slice(-MAX_DETAIL_CHARS) };
    }
  }

  async _updateSettings(patch, revision) {
    let settings;
    try {
      settings = this._deps.getSettings();
    } catch {
      settings = undefined;
    }
    if (!settings || typeof settings.update !== 'function') {
      return { ok: false, error: SETTINGS_UNAVAILABLE_ERROR };
    }
    try {
      await settings.update(SETTINGS_NAMESPACE, patch, revision);
    } catch (error) {
      if (isSettingsConflict(error)) return { ok: false, error: 'conflict: re-run probe and retry' };
      return { ok: false, error: describeFailure(error) || 'settings update failed' };
    }
    let nextRevision;
    try {
      const described = await settings.describe?.();
      const entries = Array.isArray(described) ? described : [];
      const entry = entries.find(candidate => candidate && candidate.ns === SETTINGS_NAMESPACE);
      if (entry && validRevision(entry.revision)) {
        nextRevision = entry.revision;
      }
    } catch {
      // The write already succeeded; revision lookup is best-effort.
    }
    return { ok: true, revision: nextRevision };
  }

  async apply(request) {
    const failed = error => ({ ok: false, error, reloadRequired: false, restartRequired: false });
    const checked = validateRemoteRequest(request, ['ocrPath', 'revision']);
    if (!checked.ok) return failed(checked.error);
    if (!validRevision(checked.request.revision)) return failed('revision must be a non-negative integer or a short string');
    if (typeof checked.request.ocrPath !== 'string' || !checked.request.ocrPath) {
      return failed('ocrPath must be a non-empty string');
    }
    const verdict = validateOcrPath(checked.request.ocrPath, { fs: this._deps.fsImpl });
    if (!verdict.ok) return failed(verdict.reason);
    const probed = await this._probeCandidate(verdict.path);
    if (!probed.ok) {
      return failed(`${probed.sandboxDenied ? 'sandbox-denied: ' : ''}${probed.detail.slice(-1000)}`);
    }
    const updated = await this._updateSettings(buildApplyPatch(verdict.path), checked.request.revision);
    if (!updated.ok) return failed(updated.error);
    return { ok: true, revision: updated.revision, reloadRequired: true, restartRequired: true };
  }

  async disable(request) {
    const failed = error => ({ ok: false, error, reloadRequired: false, restartRequired: false });
    const checked = validateRemoteRequest(request, ['revision']);
    if (!checked.ok) return failed(checked.error);
    if (!validRevision(checked.request.revision)) return failed('revision must be a non-negative integer or a short string');
    const updated = await this._updateSettings(buildDisablePatch(), checked.request.revision);
    if (!updated.ok) return failed(updated.error);
    return { ok: true, revision: updated.revision, reloadRequired: true, restartRequired: true };
  }
}

// Mark methods once at module load, before any service instance exists:
// super() registers the service synchronously, so marking in the
// constructor would leave an empty-methods window for listeners that
// react to the provide during construction.
for (const method of REMOTE_METHODS) {
  Remote(OpenCodeReviewCardService.prototype[method], {
    name: method,
    private: false,
    static: false,
    addInitializer(callback) { callback.call(Object.create(OpenCodeReviewCardService.prototype)); },
  });
}

/**
 * Construct the Remote service when the host composition can register
 * services; otherwise skip silently (headless/minimal compositions keep
 * working with delegate tools only).
 */
export function installCardRemote(ctx, deps = {}) {
  if (!ctx || typeof ctx.reflect?.provide !== 'function') return undefined;
  return new OpenCodeReviewCardService(ctx, deps);
}

