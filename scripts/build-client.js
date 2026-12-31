// SPDX-License-Identifier: Apache-2.0
// Build step for the web settings card bundle: syntax-checks the client
// source and copies it verbatim to the shipped bundle at client/client.js.
// The bundle is committed in the repository (consumers install with
// --ignore-scripts, so it must work exactly as shipped). Freshness is
// enforced by scripts/check-package.js (byte equality source <-> bundle).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const source = 'client-src/client.js';
const bundle = 'client/client.js';

execFileSync(process.execPath, ['--check', source], { stdio: 'inherit' });
const body = readFileSync(source);
if (!body.includes('__ModuleLoader__')) {
  throw new Error(`Client source ${source} is not a __ModuleLoader__ bundle; refusing to build.`);
}
mkdirSync('client', { recursive: true });
writeFileSync(bundle, body);
console.log(`Built ${bundle} from ${source} (${body.length} bytes).`);
