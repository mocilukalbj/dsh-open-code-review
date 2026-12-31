import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ADMISSION_RANGE, DEFAULT_HOST, VERIFIED_HOSTS, compareVersions, satisfiesAdmission } from '../scripts/hosts.js';

test('rolling admission admits verified hosts and later in-window hosts', () => {
  for (const host of VERIFIED_HOSTS) assert.ok(satisfiesAdmission(host), `${host} must be admitted`);
  for (const host of ['0.3.0-rc.3', '0.3.0-rc.6', '0.3.0', '0.4.0-rc.3', '0.4.0-rc.10', '0.4.0']) {
    assert.ok(satisfiesAdmission(host), `${host} must be admitted`);
  }
});

test('rolling admission refuses pre-window, alpha and next-generation hosts', () => {
  for (const host of ['0.2.2-rc.5', '0.3.0-rc.0', '0.3.1-alpha.1', '0.3.1-rc.1', '0.3.1', '0.4.0-alpha.1', '0.4.0-alpha.3', '0.4.1-alpha.1', '0.4.1-rc.1', '0.4.1', '0.5.0-rc.1', '0.5.0', '1.0.0']) {
    assert.equal(satisfiesAdmission(host), false, `${host} must be refused`);
  }
  for (const host of ['not-a-version', '0.4.0-', '0.4', '', undefined, null]) {
    assert.equal(satisfiesAdmission(host), false, `${String(host)} must be refused`);
  }
});

test('version precedence follows semver prerelease rules', () => {
  const chain = ['0.4.0-0', '0.4.0-alpha.1', '0.4.0-alpha.3', '0.4.0-rc.1', '0.4.0-rc.2', '0.4.0-rc.10', '0.4.0'];
  for (let index = 0; index < chain.length - 1; index += 1) {
    assert.equal(compareVersions(chain[index], chain[index + 1]), -1, `${chain[index]} < ${chain[index + 1]}`);
    assert.equal(compareVersions(chain[index + 1], chain[index]), 1);
  }
  assert.equal(compareVersions('0.3.0-rc.2', '0.3.0-rc.2'), 0);
  assert.equal(compareVersions('0.3.0-rc.5', '0.4.0-rc.1'), -1);
  assert.throws(() => compareVersions('foo', '0.4.0'), TypeError);
});

test('manifest exposes the admission range and the default verified host', () => {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.equal(manifest.engines.dsh, ADMISSION_RANGE);
  assert.equal(new Set(VERIFIED_HOSTS).size, VERIFIED_HOSTS.length);
  assert.ok(VERIFIED_HOSTS.includes(DEFAULT_HOST));
  // Committed dev host is DEFAULT_HOST; CI legs rewrite it to the selected
  // verified host before running tests, so assert membership either way.
  assert.ok(VERIFIED_HOSTS.includes(manifest.devDependencies['@deepseek-ai/dsh-tools']));
  assert.ok(satisfiesAdmission(manifest.devDependencies['@deepseek-ai/dsh-tools']));
  for (const [name, range] of Object.entries(manifest.peerDependencies)) {
    if (name.startsWith('@deepseek-ai/dsh-')) assert.equal(range, ADMISSION_RANGE, name);
  }
});
