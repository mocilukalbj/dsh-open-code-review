// SPDX-License-Identifier: Apache-2.0
// Pure volatile-config readers shared by the delegate tools and the web
// card backend. Kept free of the card's Typert imports so lib/index.js can
// use them without statically loading @deepseek-ai/dsh-typert-protocol:
// the card module is imported lazily, and compositions without that peer
// keep working in delegate mode.

const DEFAULT_DELEGATE_TIMEOUT_MS = 60000;

/** Read one possibly-volatile config field; plain values pass through. */
export function readVolatileValue(config, key, fallback) {
  const value = config && typeof config === 'object' ? config[key] : undefined;
  if (value && typeof value === 'object' && typeof value.get === 'function') {
    try {
      const resolved = value.get();
      return resolved === undefined || resolved === null ? fallback : resolved;
    } catch {
      return fallback;
    }
  }
  return value === undefined || value === null ? fallback : value;
}

export function readOcrPath(config) {
  const value = readVolatileValue(config, 'ocrPath', '');
  return typeof value === 'string' ? value : '';
}

export function readEnableManagedReview(config) {
  const value = readVolatileValue(config, 'enableManagedReview', false);
  return value === true;
}

export function readDelegateTimeoutMs(config) {
  const value = config && typeof config === 'object' ? config.delegateTimeoutMs : undefined;
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_DELEGATE_TIMEOUT_MS;
  return Math.min(300000, Math.max(1000, Math.floor(value)));
}

/**
 * Live plain view over a resolved config: volatile fields read through
 * `.get()` per access, all other fields snapshot (they are plain line
 * config and only change on remount anyway). Existing modules
 * (runner/health/commands) keep reading plain values from this view.
 */
export function liveConfigView(config = {}) {
  const source = config && typeof config === 'object' ? config : {};
  return {
    ...source,
    get ocrPath() { return readOcrPath(source); },
    get enableManagedReview() { return readEnableManagedReview(source); },
  };
}
