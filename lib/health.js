// SPDX-License-Identifier: Apache-2.0
import { findGlobalOcrPath } from './detect.js';
import { packagedBinary, redact } from './runner.js';

// `ocr --version` prints "open-code-review <version> [(<commit>)] <os>/<arch>"
const VERSION_PATTERN = /^open-code-review[ \t]+(\S+)/m;
const DEFAULT_HEALTH_TIMEOUT_MS = 10_000;

export function parseOcrVersion(stdout) {
  return VERSION_PATTERN.exec(String(stdout || ''))?.[1] ?? '';
}

function describeError(error) {
  return redact(error instanceof Error ? error.message : String(error));
}

/**
 * Run a sandboxed `ocr --version` health probe against the configured binary.
 * Missing binaries or invalid outputs return structured diagnostics instead of
 * throwing; caller cancellation and plugin unload still propagate immediately.
 */
export async function checkHealth({ config, run, cwd, exec, args = {}, lifetimeSignal, timeoutMs = DEFAULT_HEALTH_TIMEOUT_MS, findGlobalCandidate }) {
  const source = config.ocrPath ? 'custom' : 'bundled';
  // Hint only: a globally installed OCR binary the user could point ocrPath
  // at for managed review. Detection is pure filesystem, never changes the
  // bundled/custom source, status, or executable semantics, and must never
  // break the health probe itself.
  let globalCandidate = '';
  if (!config.ocrPath) {
    try {
      globalCandidate = (findGlobalCandidate ? findGlobalCandidate() : findGlobalOcrPath()) || '';
    } catch {
      globalCandidate = '';
    }
  }
  const withGlobalHint = result => (globalCandidate
    ? { ...result, detail: `${result.detail} Hint: a global Open Code Review binary was found at ${globalCandidate}; set ocrPath to use it for managed review instead of the bundled binary.` }
    : result);
  let executable = '';
  try {
    executable = await packagedBinary(config);
  } catch (error) {
    exec.signal?.throwIfAborted();
    lifetimeSignal?.throwIfAborted();
    return withGlobalHint({
      status: 'unavailable',
      source,
      executable: '',
      version: '',
      detail: describeError(error),
    });
  }

  try {
    const outcome = await run(['--version'], cwd, exec, args, timeoutMs, { returnOutcome: true });
    if (outcome.exitCode !== 0) {
      const cause = outcome.exitCode === null ? `signal ${outcome.signal || 'unknown'}` : `exit ${outcome.exitCode}`;
      const tail = (outcome.stderr || redact(outcome.stdout)).trim().slice(-400);
      return withGlobalHint({
        status: 'error',
        source,
        executable,
        version: '',
        detail: `OCR health check failed (${cause}).${tail ? ` ${tail}` : ''}`,
      });
    }
    const version = parseOcrVersion(outcome.stdout);
    if (!version) {
      return withGlobalHint({
        status: 'error',
        source,
        executable,
        version: '',
        detail: `Could not identify Open Code Review from \`${executable} --version\`.`,
      });
    }
    return withGlobalHint({
      status: 'ok',
      source,
      executable,
      version,
      detail: `Open Code Review ${version} (${source}) is runnable: ${executable}`,
    });
  } catch (error) {
    exec.signal?.throwIfAborted();
    lifetimeSignal?.throwIfAborted();
    return withGlobalHint({
      status: 'error',
      source,
      executable,
      version: '',
      detail: describeError(error),
    });
  }
}
