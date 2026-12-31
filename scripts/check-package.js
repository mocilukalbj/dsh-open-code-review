import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import yaml from 'js-yaml';
import { ADMISSION_RANGE, DEFAULT_HOST, VERIFIED_HOSTS, satisfiesAdmission } from './hosts.js';

const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
const rows = yaml.load(readFileSync(manifest.dsh.bundle.patch, 'utf8'));
assert.equal(rows[0].insert[0].name, manifest.name);
for (const file of ['lib/index.js', 'lib/card.js', 'lib/config-view.js', 'lib/detect.js', 'lib/arguments.js', 'lib/runner.js', 'lib/health.js', 'lib/report.js', 'lib/commands.js', 'client/client.js', 'client-src/client.js', 'skills/open-code-review/SKILL.md', 'README.md', 'README.zh.md', 'LICENSE', 'NOTICE']) {
  assert.ok(existsSync(file), `Missing release file: ${file}`);
}
assert.equal(manifest.dependencies['@alibaba-group/open-code-review'], '1.15.2');
// Install-time zero scripts: consumers install with --ignore-scripts, so the
// shipped client bundle must be prebuilt and committed, never generated at
// install time. `npm run build` regenerates it from client-src/; this check
// fails when the committed bundle is stale.
assert.ok(!manifest.scripts.postinstall && !manifest.scripts.prepare && !manifest.scripts.install, 'Plugin must be installable with zero install-time scripts (consumers use --ignore-scripts).');
assert.equal(manifest.scripts.build, 'node scripts/build-client.js', 'The prebuilt-bundle build script must be declared.');
assert.equal(manifest.dsh.client?.platform, 'web', 'dsh.client.platform must be "web" for the settings card bundle.');
assert.equal(manifest.exports['./client'], './client/client.js', 'exports["./client"] must point at the prebuilt bundle.');
assert.ok(manifest.files.includes('client'), 'files[] must ship the prebuilt client bundle.');
execFileSync(process.execPath, ['--check', 'client/client.js'], { stdio: 'pipe' });
assert.ok(readFileSync('client/client.js', 'utf8').includes('__ModuleLoader__'), 'Client bundle must be a __ModuleLoader__ bundle.');
assert.ok(readFileSync('client/client.js').equals(readFileSync('client-src/client.js')), 'Client bundle is stale: run `npm run build` and commit the regenerated client/client.js.');
assert.equal(manifest.peerDependencies['@deepseek-ai/dsh-typert-protocol'], manifest.engines.dsh, 'dsh-typert-protocol peer must expose the admission range.');
assert.equal(manifest.peerDependenciesMeta?.['@deepseek-ai/dsh-typert-protocol']?.optional, true, 'dsh-typert-protocol must be an OPTIONAL peer: lib/card.js is imported lazily, so delegate mode must load without it.');

// An `engines.dsh` range decides DSH admission alone. Admission is the rolling
// window in scripts/hosts.js; the verified-host claim stays the explicit
// VERIFIED_HOSTS list. Every declared DSH peer must expose exactly the
// admission range, every verified host and the default development host must
// fall inside it, and the boundaries that keep alpha/generational hosts out
// must hold.
assert.equal(manifest.engines.dsh, ADMISSION_RANGE, 'engines.dsh must equal the rolling admission range in scripts/hosts.js.');
assert.equal(new Set(VERIFIED_HOSTS).size, VERIFIED_HOSTS.length, 'VERIFIED_HOSTS lists a version twice.');
for (const host of VERIFIED_HOSTS) assert.ok(satisfiesAdmission(host), `Verified host ${host} is outside the admission range.`);
for (const host of ['0.2.2-rc.5', '0.4.0-alpha.1', '0.4.1-alpha.1', '0.5.0-rc.1']) assert.ok(!satisfiesAdmission(host), `Admission range must refuse ${host}.`);
// The committed dev host is DEFAULT_HOST, but CI legs rewrite devDeps to the
// selected host via select-test-host.js before running this check — so the
// invariant that holds in both states is membership in VERIFIED_HOSTS.
assert.ok(VERIFIED_HOSTS.includes(manifest.devDependencies['@deepseek-ai/dsh-tools']), 'The development host must be a verified host (DEFAULT_HOST as committed).');
assert.ok(VERIFIED_HOSTS.includes(DEFAULT_HOST), 'DEFAULT_HOST must be a verified host.');
for (const [name, range] of Object.entries(manifest.peerDependencies)) {
  if (name.startsWith('@deepseek-ai/dsh-')) assert.equal(range, manifest.engines.dsh, `${name} must expose the same admission range as engines.dsh.`);
}
console.log(`Bundle manifest, runtime files, skill, pinned OCR dependency and ${VERIFIED_HOSTS.length} verified DSH hosts (rolling admission: ${ADMISSION_RANGE}) are valid.`);
