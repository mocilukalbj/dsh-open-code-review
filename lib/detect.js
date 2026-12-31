// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { constants } from 'node:fs';

// Pure-filesystem detection of a globally installed Open Code Review binary.
// This module never spawns a process: version probing stays with the
// sandboxed runner (see lib/health.js), which receives a candidate through
// the ordinary `ocrPath` config. A `.cmd`/`.ps1` shim is only a signpost —
// the persistable result is always the native `opencodereview[.exe]` binary
// it points at, mirroring the README rule for `ocrPath`.

const MAX_SHIM_BYTES = 64 * 1024;
const BREW_PREFIXES = ['/opt/homebrew', '/usr/local', '/home/linuxbrew/.linuxbrew'];

export function nativeBinaryName(platform = process.platform) {
  return platform === 'win32' ? 'opencodereview.exe' : 'opencodereview';
}

function platformPackageName(platform, arch) {
  return `ocr-${platform}-${arch}`;
}

function basenameAny(candidate) {
  const parts = String(candidate).split(/[\\/]+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
}

function isFile(fsImpl, candidate) {
  try {
    return fsImpl.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

function readBoundedText(fsImpl, candidate) {
  try {
    const stat = fsImpl.statSync(candidate);
    if (!stat.isFile() || stat.size > MAX_SHIM_BYTES) return '';
    return fsImpl.readFileSync(candidate, 'utf8');
  } catch {
    return '';
  }
}

/**
 * Validate one manual or discovered candidate before it can be persisted as
 * `ocrPath`. Stricter than the runtime `packagedBinary` custom branch:
 * absolute, NUL-free, exactly the native basename (never a `.cmd`/`.bat`/
 * `.ps1`/`.js` shim or bare `ocr`), an existing regular file, and executable
 * on POSIX (mirroring lib/runner.js bundled-binary check).
 */
export function validateOcrPath(candidate, options = {}) {
  const platform = options.platform ?? process.platform;
  const fsImpl = options.fs ?? fs;
  if (typeof candidate !== 'string') return { ok: false, reason: 'path must be a string' };
  const trimmed = candidate.trim();
  if (!trimmed) return { ok: false, reason: 'path is empty' };
  if (trimmed.includes('\0')) return { ok: false, reason: 'path must not contain NUL' };
  const absolute = platform === 'win32'
    ? path.win32.isAbsolute(trimmed)
    : path.isAbsolute(trimmed);
  if (!absolute) return { ok: false, reason: 'path must be an absolute path' };
  const expected = nativeBinaryName(platform);
  const base = basenameAny(trimmed);
  const nameOk = platform === 'win32' ? base.toLowerCase() === expected : base === expected;
  if (!nameOk) return { ok: false, reason: `binary must be named ${expected}, got ${base || trimmed}` };
  let stat;
  try {
    stat = fsImpl.statSync(trimmed);
  } catch {
    return { ok: false, reason: 'path does not exist' };
  }
  if (!stat.isFile()) return { ok: false, reason: 'path is not a regular file' };
  try {
    fsImpl.accessSync(trimmed, platform === 'win32' ? constants.F_OK : constants.X_OK);
  } catch {
    return { ok: false, reason: platform === 'win32' ? 'path is not accessible' : 'binary is not executable' };
  }
  // A symlink (or junction) with the native name must still resolve to a
  // native binary, never to a JS launcher or shim target.
  if (typeof fsImpl.realpathSync === 'function') {
    try {
      const resolvedBase = basenameAny(fsImpl.realpathSync(trimmed));
      const resolvedOk = platform === 'win32' ? resolvedBase.toLowerCase() === expected : resolvedBase === expected;
      if (!resolvedOk) return { ok: false, reason: `path resolves to ${resolvedBase || 'a non-native target'}, not the native OCR binary` };
    } catch {
      // Keep the literal-path verdict when resolution is unavailable.
    }
  }
  return { ok: true, path: trimmed };
}

function segmentsOf(token) {
  return String(token).split(/[\\/]+/).filter(segment => segment !== '' && segment !== '.');
}

// Resolve one shim token (`%dp0%\…\opencodereview.exe`, `..\…`, absolute, …)
// against the shim directory using host path semantics. Returns null for
// tokens still containing unresolved `%VAR%` references.
function resolveShimToken(token, shimDir) {
  let text = String(token).trim().replace(/^[("\u201C]+|[)"\u201D;]+$/g, '');
  if (!text) return null;
  const shimPrefix = /[\\/]$/.test(shimDir) ? shimDir : shimDir + (shimDir.includes('\\') ? '\\' : '/');
  text = text.replace(/%~dp0%?/gi, shimPrefix).replace(/%dp0%/gi, shimPrefix)
    .replace(/\$PSScriptRoot/gi, shimPrefix).replace(/\$basedir/gi, shimPrefix);
  if (text.includes('%') || /\$[A-Za-z_]/.test(text)) return null;
  const rooted = text.startsWith('/') || text.startsWith('\\') || /^[A-Za-z]:[\\/]/.test(text);
  const segments = segmentsOf(text);
  if (!segments.length) return null;
  if (rooted && /^[\\/]{2}/.test(text) && segments.length >= 2) {
    // UNC path: keep server/share as the root instead of duplicating them.
    const rest = segments.slice(2);
    if (process.platform === 'win32') return path.win32.join(`\\\\${segments[0]}\\${segments[1]}`, ...rest);
    return '/' + segments.join('/');
  }
  if (rooted && path.isAbsolute(text)) {
    // Host-absolute token (including a `%dp0%` substitution): re-join its
    // segments under its root so `..` segments normalize on this host.
    const root = path.parse(text).root;
    const rest = segments.filter((s, i) => !(i === 0 && (s === root || /^[A-Za-z]:$/.test(s))));
    return path.join(root, ...rest);
  }
  return path.join(shimDir, ...segments);
}

function nativeSiblingOfLauncher(launcherPath, ctx) {
  // …/@alibaba-group/open-code-review/bin/ocr.js
  //   -> …/@alibaba-group/ocr-<platform>-<arch>/bin/opencodereview[.exe]
  // The platform package shares the `@alibaba-group` parent directory.
  const groupDir = path.dirname(path.dirname(path.dirname(launcherPath)));
  return path.join(groupDir, platformPackageName(ctx.platform, ctx.arch), 'bin', nativeBinaryName(ctx.platform));
}

function isLauncherPath(candidate, ctx) {
  const segments = segmentsOf(candidate).map(s => s.toLowerCase());
  return segments.length >= 3
    && segments[segments.length - 3] === 'open-code-review'
    && segments[segments.length - 2] === 'bin'
    && segments[segments.length - 1] === 'ocr.js';
}

/**
 * Follow shim text (npm `.cmd`/`.ps1` or a launcher script) to raw native
 * candidates: direct `opencodereview[.exe]` references, resolved against the
 * shim directory, plus the native sibling derived from any
 * `open-code-review/bin/ocr.js` reference. Pure text parsing — no spawning.
 */
export function resolveShimCandidates(shimPath, options = {}) {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const fsImpl = options.fs ?? fs;
  const ctx = { platform, arch };
  const text = readBoundedText(fsImpl, shimPath);
  if (!text) return [];
  const shimDir = path.dirname(shimPath);
  const out = [];
  for (const match of text.matchAll(/"([^"]+)"|'([^']+)'|([^\s"']+)/g)) {
    const token = match[1] ?? match[2] ?? match[3] ?? '';
    const lower = token.toLowerCase();
    const resolved = resolveShimToken(token, shimDir);
    if (!resolved) continue;
    if (lower.includes('opencodereview')) out.push(resolved);
    if (isLauncherPath(resolved, ctx)) out.push(nativeSiblingOfLauncher(resolved, ctx));
  }
  return out;
}

function probeDirectory(dir, ctx, raw) {
  const { platform, arch, fsImpl } = ctx;
  const nativeName = nativeBinaryName(platform);
  raw.push(path.join(dir, nativeName));

  const signpostNames = platform === 'win32'
    ? ['ocr.cmd', 'ocr.ps1', 'ocr.exe', 'ocr']
    : ['ocr', nativeName];
  const present = signpostNames.filter(name => isFile(fsImpl, path.join(dir, name)));
  if (!present.length) return;

  // Follow shim/launcher text to the native sibling it references.
  for (const name of present) {
    const shimPath = path.join(dir, name);
    for (const candidate of resolveShimCandidates(shimPath, ctx)) raw.push(candidate);
    try {
      const real = fsImpl.realpathSync(shimPath);
      if (isLauncherPath(real, ctx)) raw.push(nativeSiblingOfLauncher(real, ctx));
    } catch {
      // No symlink to follow in this directory.
    }
  }

  // npm-global layouts relative to the signpost directory and its parent:
  // <root>/node_modules/@alibaba-group/ocr-…/bin/…, <root>/@alibaba-group/…,
  // and the legacy <root>/bin/… — covers %APPDATA%\npm and <prefix>/bin.
  const pkg = platformPackageName(platform, arch);
  for (const root of [dir, path.dirname(dir)]) {
    raw.push(path.join(root, 'node_modules', '@alibaba-group', pkg, 'bin', nativeName));
    raw.push(path.join(root, '@alibaba-group', pkg, 'bin', nativeName));
    raw.push(path.join(root, 'bin', nativeName));
  }
}

function pathDirectories(ctx) {
  const raw = ctx.platform === 'win32'
    ? (ctx.env.Path ?? ctx.env.PATH ?? ctx.env.path ?? '')
    : (ctx.env.PATH ?? ctx.env.Path ?? '');
  const separator = ctx.platform === 'win32' ? ';' : ':';
  return String(raw).split(separator).filter(Boolean);
}

function nvmVersionRoots(ctx) {
  const versionsDir = path.join(ctx.homedir, '.nvm', 'versions', 'node');
  try {
    return ctx.fsImpl.readdirSync(versionsDir, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .sort()
      .map(name => path.join(versionsDir, name));
  } catch {
    return [];
  }
}

function fallbackDirectories(ctx) {
  const dirs = [];
  if (ctx.platform === 'win32') {
    if (ctx.env.NPM_CONFIG_PREFIX) dirs.push(ctx.env.NPM_CONFIG_PREFIX);
    if (ctx.env.APPDATA) dirs.push(path.join(ctx.env.APPDATA, 'npm'));
    return dirs;
  }
  if (ctx.env.NPM_CONFIG_PREFIX) dirs.push(path.join(ctx.env.NPM_CONFIG_PREFIX, 'bin'));
  if (ctx.env.NVM_BIN) dirs.push(ctx.env.NVM_BIN);
  for (const root of nvmVersionRoots(ctx)) dirs.push(path.join(root, 'bin'));
  for (const prefix of BREW_PREFIXES) dirs.push(path.join(prefix, 'bin'));
  return dirs;
}

function explicitCandidates(ctx) {
  const pkg = platformPackageName(ctx.platform, ctx.arch);
  const nativeName = nativeBinaryName(ctx.platform);
  const out = [];
  if (ctx.platform === 'win32') {
    if (ctx.env.APPDATA) {
      out.push(path.join(ctx.env.APPDATA, 'npm', 'node_modules', '@alibaba-group', pkg, 'bin', nativeName));
    }
    return out;
  }
  const prefixes = [];
  if (ctx.env.NPM_CONFIG_PREFIX) prefixes.push(ctx.env.NPM_CONFIG_PREFIX);
  if (ctx.env.NVM_BIN) prefixes.push(path.dirname(ctx.env.NVM_BIN));
  prefixes.push(...nvmVersionRoots(ctx), ...BREW_PREFIXES);
  for (const prefix of prefixes) {
    out.push(path.join(prefix, 'lib', 'node_modules', '@alibaba-group', pkg, 'bin', nativeName));
  }
  return out;
}

/**
 * Enumerate validated native candidates from PATH directories, well-known
 * npm/Homebrew roots, and shim/launcher references — in order, deduplicated
 * by literal path, keeping only candidates passing `validateOcrPath`.
 * Options (`env`, `platform`, `arch`, `homedir`, `fs`) are injectable for
 * tests; defaults read the host process environment.
 */
export function enumerateOcrCandidates(options = {}) {
  const ctx = {
    platform: options.platform ?? process.platform,
    arch: options.arch ?? process.arch,
    env: options.env ?? process.env,
    homedir: options.homedir ?? os.homedir(),
    fsImpl: options.fs ?? fs,
  };
  const raw = [];
  for (const dir of pathDirectories(ctx)) probeDirectory(dir, ctx, raw);
  for (const dir of fallbackDirectories(ctx)) probeDirectory(dir, ctx, raw);
  raw.push(...explicitCandidates(ctx));

  const seen = new Set();
  const candidates = [];
  for (const candidate of raw) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    const verdict = validateOcrPath(candidate, { platform: ctx.platform, fs: ctx.fsImpl });
    if (verdict.ok) candidates.push(verdict.path);
  }
  return candidates;
}

/** First validated global candidate, or '' when none is found. */
export function findGlobalOcrPath(options = {}) {
  return enumerateOcrCandidates(options)[0] ?? '';
}

/** Alias of `findGlobalOcrPath` for probe call sites. */
export const detectGlobalOcr = findGlobalOcrPath;
