// Single source of truth for DSH host admission vs. verification.
//
// Admission is the rolling `engines.dsh` window: the host refuses bundles
// outside it, so a new rc kernel inside the window loads without a plugin
// release. Verification stays an explicit list (`VERIFIED_HOSTS`) exercised
// by the integration suite and the CI matrix. A host inside the window but
// not in `VERIFIED_HOSTS` is admitted, not claimed.
//
// Each clause covers one verified line (rc builds and the final release).
// The `<x.y.1-0` bounds keep alpha prereleases and later patch lines of the
// next minor out (e.g. `0.4.0-alpha.*`, `0.4.1-alpha.1`), so a new line still
// needs its own verified admission in a plugin release.
export const ADMISSION_RANGE = '>=0.3.0-rc.1 <0.3.1-0 || >=0.4.0-rc.1 <0.4.1-0';
export const VERIFIED_HOSTS = ['0.3.0-rc.1', '0.3.0-rc.2', '0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-rc.1', '0.4.0-rc.2'];
export const DEFAULT_HOST = '0.4.0-rc.2';

const VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

function parseVersion(version) {
  if (typeof version !== 'string') return null;
  const match = VERSION_RE.exec(version);
  if (!match) return null;
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ? match[4].split('.') : null,
  };
}

function compareIdentifiers(left, right) {
  const leftNumeric = /^\d+$/.test(left);
  const rightNumeric = /^\d+$/.test(right);
  if (leftNumeric && rightNumeric) return Number(left) < Number(right) ? -1 : Number(left) > Number(right) ? 1 : 0;
  if (leftNumeric) return -1;
  if (rightNumeric) return 1;
  return left < right ? -1 : left > right ? 1 : 0;
}

// Semver precedence: numeric core first, a release outranks its prereleases,
// numeric prerelease identifiers rank below alphanumeric ones, and a shorter
// identifier list ranks below a longer one with an equal prefix.
export function compareVersions(leftVersion, rightVersion) {
  const left = parseVersion(leftVersion);
  const right = parseVersion(rightVersion);
  if (!left || !right) throw new TypeError(`Invalid version: ${!left ? leftVersion : rightVersion}`);
  for (let index = 0; index < 3; index += 1) {
    if (left.core[index] !== right.core[index]) return left.core[index] < right.core[index] ? -1 : 1;
  }
  if (!left.prerelease && !right.prerelease) return 0;
  if (!left.prerelease) return 1;
  if (!right.prerelease) return -1;
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    if (index >= left.prerelease.length) return -1;
    if (index >= right.prerelease.length) return 1;
    const order = compareIdentifiers(left.prerelease[index], right.prerelease[index]);
    if (order !== 0) return order;
  }
  return 0;
}

export function satisfiesAdmission(version) {
  if (!parseVersion(version)) return false;
  return ADMISSION_RANGE.split('||').some(clause => clause.trim().split(/\s+/).every(token => {
    const match = /^(>=|<=|>|<|=)(.+)$/.exec(token);
    if (!match) return false;
    const order = compareVersions(version, match[2]);
    switch (match[1]) {
      case '>=': return order >= 0;
      case '<=': return order <= 0;
      case '>': return order > 0;
      case '<': return order < 0;
      default: return order === 0;
    }
  }));
}
