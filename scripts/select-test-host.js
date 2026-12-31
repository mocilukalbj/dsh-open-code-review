// Select a host in a clean test checkout; never mix two generations of DSH peers.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { DEFAULT_HOST, VERIFIED_HOSTS, satisfiesAdmission } from './hosts.js';

const version = process.argv[2];

// Each selected host pins its own Cordis / Schemastery / Loader line. Installing a
// different Cordis than the selected `dsh-*` peers require would give the test two Context
// instances. DSH 0.3.0 and 0.4.0 mount tools through `dsh-tool-registry-native`.
const profiles = {
  '0.3.0-rc.1': { cordis: '4.2.0', schemastery: '3.20.0', loader: '1.2.0', executor: null, registryNative: '0.3.0-rc.1', sessionDataPersisted: '0.3.0-rc.1' },
  '0.3.0-rc.2': { cordis: '4.2.0', schemastery: '3.20.0', loader: '1.2.0', executor: null, registryNative: '0.3.0-rc.2', sessionDataPersisted: '0.3.0-rc.2' },
  '0.3.0-rc.5': { cordis: '4.2.1', schemastery: '3.20.1', loader: '1.2.1', executor: null, registryNative: '0.3.0-rc.5', sessionDataPersisted: '0.3.0-rc.5' },
  '0.3.0-rc.4': { cordis: '4.2.1', schemastery: '3.20.1', loader: '1.2.1', executor: null, registryNative: '0.3.0-rc.4', sessionDataPersisted: '0.3.0-rc.4' },
  '0.4.0-rc.1': { cordis: '4.3.0', schemastery: '3.21.0', loader: '1.3.0', executor: null, registryNative: '0.4.0-rc.1', sessionDataPersisted: '0.4.0-rc.1' },
  '0.4.0-rc.2': { cordis: '4.3.0', schemastery: '3.21.0', loader: '1.3.0', executor: null, registryNative: '0.4.0-rc.2', sessionDataPersisted: '0.4.0-rc.2' },
};

assert.deepEqual(Object.keys(profiles).sort(), [...VERIFIED_HOSTS].sort(), 'Test profiles must cover exactly the verified hosts in scripts/hosts.js.');
assert.ok(Object.hasOwn(profiles, version), 'Select a supported test host.');
assert.ok(!existsSync('node_modules'), 'Select the host before installing test dependencies.');
const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
assert.ok(satisfiesAdmission(version), `Rolling admission does not admit the selected host ${version}.`);
const profile = profiles[version];
// The checked-in manifest is the default host; its mount devDependency is what the suite mounts.
const defaultProfile = profiles[DEFAULT_HOST];
const mountName = defaultProfile.registryNative ? '@deepseek-ai/dsh-tool-registry-native' : '@deepseek-ai/dsh-tool-executor-native';
const mountVersion = defaultProfile.registryNative ?? defaultProfile.executor;
if (mountVersion) assert.equal(manifest.devDependencies[mountName], mountVersion,
  'The default development host must depend on the native tool mount the integration suite uses.');
for (const name of Object.keys(manifest.devDependencies)) {
  if (name.startsWith('@deepseek-ai/dsh-')) manifest.devDependencies[name] = version;
}
if (!profile.executor) delete manifest.devDependencies['@deepseek-ai/dsh-tool-executor-native'];
else manifest.devDependencies['@deepseek-ai/dsh-tool-executor-native'] = profile.executor;
if (!profile.registryNative) delete manifest.devDependencies['@deepseek-ai/dsh-tool-registry-native'];
else manifest.devDependencies['@deepseek-ai/dsh-tool-registry-native'] = profile.registryNative;
if (!profile.sessionDataPersisted) delete manifest.devDependencies['@deepseek-ai/dsh-session-data-persisted'];
else manifest.devDependencies['@deepseek-ai/dsh-session-data-persisted'] = profile.sessionDataPersisted;
manifest.devDependencies['@deepseek-ai/cordis'] = profile.cordis;
manifest.devDependencies['@deepseek-ai/schemastery'] = profile.schemastery;
manifest.devDependencies['@deepseek-ai/cordis-plugin-loader'] = profile.loader;
writeFileSync('package.json', JSON.stringify(manifest, null, 2) + '\n');
if (existsSync('package-lock.json')) unlinkSync('package-lock.json');
console.log(`Selected DSH ${version} (Cordis ${profile.cordis}, Schemastery ${profile.schemastery}, Loader ${profile.loader}, executor ${profile.executor ?? 'none'}, registry-native ${profile.registryNative ?? 'none'}); run npm install --ignore-scripts in this test checkout.`);
