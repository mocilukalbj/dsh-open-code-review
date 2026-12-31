# Validation — 0.2.3

Release on 2026-12-31. Changes since 0.2.2: rolling `engines.dsh` admission
window (`>=0.3.0-rc.1 <0.3.1-0 || >=0.4.0-rc.1 <0.4.1-0`; verified hosts
unchanged), environment OCR detection with an `ocr_health` hint, and an
optional web settings card collapsed behind a Managed review switch. The
card detects a globally installed OCR binary (or a manually entered path),
shows read-only provider status, and persists only `ocrPath` +
`enableManagedReview` through the host settings service — never API keys,
never the OCR config file. Delegate mode remains the default. OCR stays
pinned at **1.15.2**.

## Results (this release)

- Local Linux (Node v24.21.0): `npm run check` pass, 73/73 unit tests,
  3/3 integration tests on the default `0.4.0-rc.2` host.
  `npm pack --ignore-scripts` produced `dsh-open-code-review@0.2.3`
  (17 production files, 59.9 kB packed / 195.5 kB unpacked).
- GitHub Actions `Test plugin` on the pre-release commits: **18/18** matrix
  legs pass (6 verified hosts × 3 OS), run 52912750655.
- The rolling range was cross-checked against npm semver (16 boundary
  cases; default and `includePrerelease` modes agree), and the real
  `0.4.0-rc.2` host admitted the test tarball during daily-profile
  installation with no incompatibility warning for this plugin.
- Live daily-profile smoke on `0.4.0-rc.2` web (2026-12-31): the card
  renders collapsed behind the switch, opening it runs detection; slot,
  codec and service-key integration defects found during bring-up were
  fixed and re-verified in the browser.

## Limits

- The full apply/disable round-trip against a configured real provider
  (LLM connection test and a managed review run) has not been exercised
  yet; detection is covered by fixtures and live not-found states.
- macOS/Windows live-host behaviour beyond the CI matrix was not run; CI
  covers check, unit, integration and pack on every leg.
- This release is tagged and published through a GitHub Release right
  after this commit; npm publication completes through the Publish
  workflow (verify → 18-leg test → publish exact archive).

---

# Validation — 0.2.2

Compatibility update on 2026-12-29 for DeepSeek Harness **0.4.0-rc.2**
(npm `@deepseek-ai/dsh` `next` and `latest`), while keeping **0.3.0-rc.1**,
**0.3.0-rc.2**, **0.3.0-rc.4**, **0.3.0-rc.5**, and **0.4.0-rc.1** as
explicitly admitted hosts. OCR stays pinned at **1.15.2**. The plugin
version is **0.2.2**.
`0.4.0-alpha.*` and `0.4.1-alpha.1` are not claimed. `lib/`, `skills/` and
`cordis.patch.yml` are unchanged. The changes are the admitted-host list,
development host line, lockfile, CI matrix and documentation.

## Compatibility findings

- npm metadata: `@deepseek-ai/dsh@0.4.0-rc.2` depends on Cordis `~4.3.0`,
  Schemastery `~3.21.0`, and `@deepseek-ai/cordis-plugin-loader` `~1.3.0`.
  The published plugin 0.2.1 exact `engines.dsh` list does not include
  `0.4.0-rc.2`.
- Both `0.4.0-rc.1` and `0.4.0-rc.2` declare DSH `engines.node` as
  `^24.22.3 || >=26.13.1`. This plugin continues to declare Node `>=22` and
  CI continues to run on Node 22.
- The seven `@deepseek-ai/dsh-*` peer packages, plus the integration-suite
  mounts `dsh-tool-registry-native`, `dsh-session-data-persisted`,
  `dsh-system-prompt`, `dsh-subprocess-local` and `dsh-sandbox-local`, are
  byte-identical between rc.1 and rc.2 except `package.json` version and
  dependency pins. `dsh-base@0.4.0-rc.2` still mounts
  `@deepseek-ai/dsh-tool-registry-native` and
  `@deepseek-ai/dsh-session-data-persisted`.
- Upstream rc.2 changes POSIX default mode for new text files created by
  `write` / `apply_patch` / `ctx.fs.writeText` from `0600` to `0644`
  (`writeBytes` stays `0600`). This plugin does not call those write APIs,
  and the integration suite writes fixtures with Node `fs`, so the mode
  change does not affect plugin runtime or tests. rc.1 → rc.2 does not
  trigger storage v3 migration.

## Verification

- Local Linux x86-64. Default host `0.4.0-rc.2` via regenerated
  `package-lock.json` and a fresh `npm ci --ignore-scripts`.
- Node v22.24.0 and Node v24.24.0 both passed the default-host suite:
  - `npm run check`: passed (manifest, 6 `lib/*.js` modules, skill, pinned OCR
    `1.15.2`, 6 verified DSH hosts).
  - `npm test`: **29/29** unit tests passed.
  - `npm run test:integration`: **3/3** real Cordis Loader + DSH sandbox
    integration tests passed under `DSH_TEST_VERSION=0.4.0-rc.2`.
- A scratch checkout selected via `scripts/select-test-host.js` for
  `0.4.0-rc.1` passed `npm run check`, 29/29 unit tests, and 3/3
  integration tests on Node v22.24.0.
- `npm pack --dry-run --ignore-scripts`: **13** production files, **33.6 kB**
  packaged (**105.8 kB** unpacked).
- Calling `evaluatePluginCompatibility()` from both the `0.4.0-rc.1` and
  `0.4.0-rc.2` `dsh-app-boot` packages admits the updated 0.2.2 manifest on
  all six declared runtimes and rejects `0.3.0-rc.3`, `0.4.0-alpha.1`,
  `0.4.0-alpha.3`, `0.4.1-alpha.1`, and `0.2.2-rc.5` with unmet
  `engines.dsh`. The published 0.2.1 manifest is rejected on `0.4.0-rc.2`.
- Real `0.4.0-rc.2` CLI on Node v24.24.0 in an isolated `DSH_HOME`:
  - `dsh plugin --profile ocr-smoke add dsh-open-code-review@0.2.1` was
    rejected (`incompatible with dsh 0.4.0-rc.2`, nothing installed).
  - `dsh plugin --profile ocr-smoke add <updated 0.2.2 tarball> --save-exact --ignore-scripts`
    installed the plugin; `--dump-config` composed the `open-code-review`
    bundle row; `dsh plugin --profile ocr-smoke remove dsh-open-code-review`
    removed it. The rc.2 admission smoke test originally ran against the
    then-current 0.2.1 mainline tarball; this release only bumps the
    package version.

## Limits

- Local verification is Linux only. macOS/Windows confinement stays on the CI
  matrix.
- The four retained 0.3.0 hosts were not re-run locally in this update; they
  stay on the CI matrix.
- Managed-mode live LLM review was not exercised.
- After the 0.2.2 version bump, Node v22.24.0 on Linux re-ran `npm run check`,
  29/29 unit tests, and 3/3 integration tests on the default `0.4.0-rc.2`
  host. `npm pack --ignore-scripts` produced `dsh-open-code-review@0.2.2`
  (13 production files, 33.6 kB packed / 105.8 kB unpacked).
- This 0.2.2 release has not been tagged or published to npm yet.

---

# Validation — 0.2.1

Compatibility update on 2026-12-27 for DeepSeek Harness **0.4.0-rc.1**
(npm `@deepseek-ai/dsh` `next`; `latest` is still **0.3.0-rc.5**), while
keeping **0.3.0-rc.1**, **0.3.0-rc.2**, **0.3.0-rc.4**, and **0.3.0-rc.5** as
explicitly admitted hosts. OCR stays pinned at **1.15.2**. `0.4.0-alpha.*` is
not claimed. Dual compatibility is kept because every DSH surface this plugin
uses retained its shape between 0.3.0-rc.5 and 0.4.0-rc.1, and npm `latest`
is still the 0.3.0 line. `lib/`, `skills/` and `cordis.patch.yml` are
unchanged. The changes are the admitted-host list, Cordis/Schemastery peer
ranges, development host line, lockfile, CI matrix and documentation.

## Compatibility findings

- npm metadata: `@deepseek-ai/dsh@0.4.0-rc.1` depends on Cordis `~4.3.0`,
  Schemastery `~3.21.0`, and `@deepseek-ai/cordis-plugin-loader` `~1.3.0`.
  Plugin 0.2.0 peers reject those versions, and its exact `engines.dsh` list
  does not include `0.4.0-rc.1`.
- Both `0.3.0-rc.5` and `0.4.0-rc.1` declare DSH `engines.node` as
  `^24.22.3 || >=26.13.1`. This plugin continues to declare Node `>=22` and
  CI continues to run on Node 22; the DSH CLI Node floor is unchanged from
  the already-admitted 0.3.0 hosts.
- `dsh-base@0.4.0-rc.1` still mounts `@deepseek-ai/dsh-tool-registry-native`
  and `@deepseek-ai/dsh-session-data-persisted`. Tool dispatch remains the
  0.3.0 native-root batch contract used by the integration suite.
- Additive 0.4.0 changes that this plugin does not consume include nested
  sandbox escalation via `sandboxPolicy.registerExecutionMode()`,
  `ctx.tools.getRegistration()`, skill lookup `hostIsOnlyMachine`, and Cordis
  4.3 restricting `ctx.on()` / `ctx.once()` to an `EventOptions` object.

## Verification

- Local Linux x86-64. Default host `0.4.0-rc.1` via regenerated
  `package-lock.json` and a fresh `npm ci --ignore-scripts`.
- Node v22.24.0 and Node v24.24.0 both passed the default-host suite:
  - `npm run check`: passed (manifest, 6 `lib/*.js` modules, skill, pinned OCR
    `1.15.2`, 5 verified DSH hosts).
  - `npm test`: **29/29** unit tests passed.
  - `npm run test:integration`: **3/3** real Cordis Loader + DSH sandbox
    integration tests passed under `DSH_TEST_VERSION=0.4.0-rc.1`.
- Scratch checkouts selected via `scripts/select-test-host.js` for
  `0.3.0-rc.1`, `0.3.0-rc.2`, `0.3.0-rc.4`, and `0.3.0-rc.5` each passed
  `npm run check`, 29/29 unit tests, and 3/3 integration tests on Node
  v22.24.0.
- `npm pack --dry-run --ignore-scripts`: **13** production files, **33.5 kB**
  packaged (**105.1 kB** unpacked).
- Calling `evaluatePluginCompatibility()` from both the `0.3.0-rc.5` and
  `0.4.0-rc.1` `dsh-app-boot` packages admits the 0.2.1 manifest on all five
  declared runtimes and rejects `0.3.0-rc.3`, `0.4.0-alpha.1`,
  `0.4.0-alpha.3`, and `0.2.2-rc.5` with unmet `engines.dsh`. The published
  0.2.0 manifest is rejected on `0.4.0-rc.1`.
- Real `0.4.0-rc.1` CLI in an isolated `DSH_HOME`:
  - `dsh plugin --profile ocr-smoke add dsh-open-code-review@0.2.0` was
    rejected (`incompatible with dsh 0.4.0-rc.1`, nothing installed).
  - `dsh plugin --profile ocr-smoke add <0.2.1 tarball> --save-exact --ignore-scripts`
    installed the plugin; `--dump-config` composed the `open-code-review`
    bundle row; `dsh plugin --profile ocr-smoke remove dsh-open-code-review`
    removed it.

## Limits

- Local verification is Linux only. macOS/Windows confinement stays on the CI
  matrix.
- Managed-mode live LLM review was not exercised.
- Nothing has been tagged or published to npm yet.

---

# Validation — 0.2.0

Feature and upstream OCR upgrade on 2026-12-25: upgrades the pinned
`@alibaba-group/open-code-review` dependency from **1.12.10** to **1.15.2**
(all six cross-platform native optional packages locked), adds `ocr_health`,
`ocr_scan`, `background_file`, `ocrHome`, `OTEL_METRICS_EXPORTER=none`,
expanded `ocr_review` flags (`analysis`, `effort`, `plan`, `preview`, `resume`,
token budgets, `provider`/`model`), partial-failure JSON report preservation
on non-zero exit, optional `workingDirectory` session resolution, optional
`@deepseek-ai/dsh-commands` slash commands (`/ocr-health`, `/ocr-preview`,
and opt-in `/ocr-review`, `/ocr-scan`), and syncs the delegation skill with
upstream `v1.15.2`. Admitted DSH hosts stay **0.3.0-rc.1**, **0.3.0-rc.2**,
**0.3.0-rc.4**, and **0.3.0-rc.5**.

## Compatibility findings

- Upstream OCR `1.15.2` keeps delegation protocol `schema_version: "1"`,
  existing `delegate preview` / `delegate rule` JSON fields, and the
  `@alibaba-group/ocr-{darwin,linux,win32}-{arm64,x64}` native package layout.
- Real sandboxed integration testing against OCR `1.15.2` confirmed that
  workspace-mode `ocr review` (including `--preview`, introduced by upstream
  workspace snapshots in `v1.14.13`) creates a temporary snapshot directory
  under `/tmp/ocr-workspace-*`, which fails closed under DSH's `read-only`
  sandbox policy (`[sandbox: file access denied under read-only mode]`).
  `ocr_preview` / `/ocr-preview` (delegation mode), commit/range-scoped
  `ocr_review --preview`, `ocr_scan --preview`, and `ocr_health` all execute
  cleanly inside the `read-only` sandbox without escalation.
- `@deepseek-ai/dsh-commands` and `@deepseek-ai/dsh-working-directory` are
  published for all four admitted `0.3.0` host versions and declared as
  optional peers. Slash commands register via `ctx.inject(['commands'], ...)`,
  so profiles without `commands` continue to load cleanly.

## Verification

- Local Linux x86-64, Node v24.21.0, bundled `open-code-review v1.15.2 (e5fa828b)`.
- Default host `0.3.0-rc.5` (`DSH_TEST_VERSION=0.3.0-rc.5`):
  - `npm run check`: passed (manifest, 6 `lib/*.js` modules, skill, pinned OCR `1.15.2`, 4 verified DSH hosts).
  - `npm test`: **29/29** unit tests passed (arguments/scope/scan/review flags, `workingDirectory` resolution + fallback, `OTEL_METRICS_EXPORTER=none`, `ocrHome`, `forwardEnv` denylist, redaction, `ocr_health`, partial-failure JSON preservation, slash command tokenization/parsers/handlers).
  - `npm run test:integration`: **3/3** real Cordis Loader + DSH sandbox integration tests passed — covering minimal profiles without `commands`, profiles with real `@deepseek-ai/dsh-commands`, real `ocr_health` / `/ocr-health` (`v1.15.2`), `ocr_preview` with `background_file`, `/ocr-preview`, read-only sandbox denial of workspace `ocr_review --preview`, commit-scoped `ocr_review --preview` & `/ocr-review`, `ocr_scan --preview` & `/ocr-scan`, command/tool/skill disposal on plugin unload, and subprocess teardown quiescence.
- `npm pack --dry-run --ignore-scripts`: **13** production files, **33.4 kB** packaged (**104.3 kB** unpacked).
- Real end-to-end `dsh-tui` (`@deepseek-harness-tui/dsh-tui@0.21.4` on `dsh 0.3.0-rc.4`) verification in an isolated temporary profile (`dsh-tui-ocr-e2e`) installed from `dsh-open-code-review-0.2.0.tgz` with `--ignore-scripts`:
  - `dsh --profile dsh-tui-ocr-e2e --dump-config` composed the `open-code-review` bundle cleanly; pnpm resolved `@alibaba-group/ocr-linux-x64@1.15.2` inside the profile.
  - `/ocr-health` returned `Open Code Review v1.15.2 (bundled) is runnable` pointing to the profile's bundled binary.
  - `/ocr-preview --commit HEAD` returned the deterministic commit preview (`1 reviewable / 1 total`, `src/auth.js (+4/-11)`).
  - `/open-code-review` drove the live DSH model (`deepseek-v4.1-flash-1214`) to call `ocr_preview`, `ocr_rules` (applying `.opencodereview/rule.json`), read the commit diff and file context, report all seeded defects with line numbers, report material Behavior & Impact changes separately, output `coverage_rate: 100%`, and leave the repository unmodified.

## Limits

- Only `0.3.0-rc.5` (unit/integration suite) and `0.3.0-rc.4` (live `dsh-tui` end-to-end session) were exercised locally on Linux Node 24; the remaining admitted `0.3.0` hosts (`rc.1`, `rc.2`), macOS/Windows confinement, and Node 22 are left to the CI matrix.
- Managed-mode live LLM review (`ocr_review` / `ocr_scan` against OCR's independent endpoint) was not exercised; the live model run verified default host-model delegation.
- Nothing has been tagged or published to npm yet.

---

# Validation — 0.1.9

Compatibility update on 2026-12-23 for DeepSeek Harness **0.3.0-rc.5**
(npm `next`; `@deepseek-ai/dsh` `latest` is still **0.3.0-rc.4**), while
dropping admission for pre-0.3.0 hosts (**0.1.7-rc.2** through **0.2.2-rc.5**;
those hosts stay on plugin 0.1.8) and keeping **0.3.0-rc.1**, **0.3.0-rc.2**
and **0.3.0-rc.4** as explicitly admitted hosts. OCR stays
pinned at **1.12.10**; `0.3.0-rc.3`, `0.3.0-alpha.1`, `0.2.3-alpha.2` and the
GitHub prerelease `0.4.0-alpha.1` (not published to npm) are not claimed.
`lib/`, `skills/` and `cordis.patch.yml` are unchanged: every DSH surface
this plugin uses kept its shape between 0.3.0-rc.4 and 0.3.0-rc.5. The
changes are the admitted-host list, development host line, lockfile, CI
matrix and documentation.

## Compatibility findings

- The real `0.3.0-rc.5` CLI rejects `dsh-open-code-review@0.1.8`
  (`dsh plugin --profile ocr-smoke add dsh-open-code-review@0.1.8`: "installation rejected …
  incompatible with dsh 0.3.0-rc.5 … nothing was installed").
- Calling `evaluatePluginCompatibility()` from the `0.3.0-rc.5`
  `dsh-app-boot` admits the 0.1.9 manifest on all four declared 0.3.0
  runtimes (returns `undefined` for each) and rejects `0.3.0-rc.3`,
  `0.3.0-alpha.1`, `0.2.3-alpha.2`, `0.4.0-alpha.1` and the dropped
  pre-0.3.0 hosts (e.g. `0.2.2-rc.5`) with unmet `engines.dsh`. The 0.1.8
  manifest is rejected on `0.3.0-rc.5` because the exact `engines.dsh` list
  does not include it.
- The published `0.3.0-rc.4` and `0.3.0-rc.5` npm packages `dsh-tools`,
  `dsh-skill`, `dsh-subprocess`, `dsh-sandbox` and `dsh-sandbox-policy` differ
  only in `package.json`; in the upstream repository `dsh-subprocess-local`,
  `dsh-sandbox-local`, `dsh-tool-registry-native`, `dsh-session-data-persisted`,
  `dsh-system-prompt` and `dsh-session-projection` also changed only
  `package.json` between the two tags. Base libraries stay Cordis `4.2.1`,
  Schemastery `3.20.1`, Loader `1.2.1`, so no `lib/` change was needed.

## Verification

- Local Linux x86-64, Node v24.24.0.
- Default host `0.3.0-rc.5` via regenerated `package-lock.json` and a fresh
  `npm ci --ignore-scripts`: `npm run check` passed (four admitted 0.3.0
  hosts); all 20 unit tests passed; all 3 integration tests passed under
  `DSH_TEST_VERSION=0.3.0-rc.5`.
- Scratch checkout selected via `scripts/select-test-host.js` for
  **0.3.0-rc.4** passed `npm run check`, 20/20 unit tests and 3/3
  integration tests (integration asserted `DSH_TEST_VERSION`).
- `npm pack --ignore-scripts`: 10 production files, 23.6 kB packaged size.
- Isolated `DSH_HOME` smoke test with the real `0.3.0-rc.5` CLI
  (`dsh plugin --profile ocr-smoke add <tarball> --save-exact --ignore-scripts`):
  installed `dsh-open-code-review@0.1.9`, added the bundle row, resolved
  `@alibaba-group/ocr-linux-x64/bin/opencodereview` inside the profile, and
  `--dump-config` included the `open-code-review` bundle.
  `dsh plugin --profile ocr-smoke remove dsh-open-code-review` removed it, and
  `--dump-config` then contained no `open-code-review` reference.
- Environment note: the sandbox sets `GIT_CONFIG_COUNT=1` with
  `GIT_CONFIG_KEY_0=core.quotePath`, and DSH's subprocess environment scrub
  drops `GIT_CONFIG_KEY_0` (its name matches the `KEY` secret pattern) while
  keeping the count and value, so git inside the sandbox fails with
  "missing config key GIT_CONFIG_KEY_0" and OCR reports "not a git repository".
  This affects 0.3.0-rc.4 equally and is unrelated to the harness update; the
  runs above unset those three variables.

## Limits

- The other two admitted 0.3.0 hosts (**0.3.0-rc.1**, **0.3.0-rc.2**) were
  not re-run locally in this cycle; the four-kernel × Linux/macOS/Windows
  CI matrix covers them.
- Local integration runs used Node 24 on Linux; macOS and Windows
  confinement and the Node 22 CI environment were not exercised locally.
- No live LLM request or OCR-managed model endpoint was exercised.
- `0.4.0-alpha.1` changes sources of `dsh-tools`, `dsh-skill`,
  `dsh-sandbox`, `dsh-sandbox-local` and `dsh-sandbox-policy`; it was not
  tested because no `0.4.0` packages are published to npm.
- Nothing was published to npm; `0.1.9` is unpublished at the time of writing.

---

# Validation — 0.1.8

Compatibility update on 2026-12-18 for DeepSeek Harness **0.3.0-rc.4**
(npm `next`; `@deepseek-ai/dsh` `latest` is also **0.3.0-rc.4**), while
keeping **0.1.7-rc.2**, **0.2.0-rc.2**, **0.2.1-rc.1**, **0.2.1-rc.2**,
**0.2.1-rc.5**, **0.2.2-rc.1**, **0.2.2-rc.3**, **0.2.2-rc.5**,
**0.3.0-rc.1** and **0.3.0-rc.2** as explicitly admitted hosts. OCR stays
pinned at **1.12.10**; `0.3.0-alpha.1` and `0.2.3-alpha.2` are not claimed.
`lib/`, `skills/` and `cordis.patch.yml` are unchanged: every DSH surface
this plugin uses kept its shape between 0.3.0-rc.2 and 0.3.0-rc.4. The
changes are the admitted-host list, development host line, lockfile, CI
matrix and documentation.

## Compatibility findings

- Calling `evaluatePluginCompatibility()` from the local `0.3.0-rc.4`
  `dsh-app-boot` admits the 0.1.8 manifest on all eleven declared runtimes
  (returns `undefined` for each) and rejects `0.3.0-alpha.1` and
  `0.2.3-alpha.2` with unmet `engines.dsh`. The 0.1.7 manifest would be
  skipped by a 0.3.0-rc.4 kernel because the exact `engines.dsh` list does
  not include `0.3.0-rc.4`; same-line rc bumps still need a declaration bump.
- Type declarations and implementations compared between the published
  `0.3.0-rc.2` and `0.3.0-rc.4` packages for every API this plugin touches:
  `defineTool` options (per-property `required: true`, output
  `schema`/`render`, `isConcurrencySafe`), `execute(args, exec)` with
  `exec.agent` (including `session.header.cwd`), `callId`, `name`,
  `signal`; sandbox escalation (`approveEscalation`,
  `validateEscalationArgs`, `classifyRunnerFailure`, `matchesSignature`),
  `confine(argv, policy, signal?)` and its result fields,
  `sandboxPolicy.resolve({ session })`; subprocess `spawn` spec and
  handle (`done`, `collected.*.readFrom` lossy flag, `terminate()`,
  `waitForExit()`); `ctx.skills.register()` registration shape (including
  `source: 'bundled'`); Schemastery `Schema` builders. The five DSH
  packages are identical between rc.2 and rc.4 except for `package.json`
  version and dependency ranges, so no `lib/` change was needed.
- 0.3.0-rc.4 bumps the base libraries by patch level from 0.3.0-rc.2:
  Schemastery `~3.20.1`, Cordis `~4.2.1`, Cordis Loader `1.2.1`. The
  `select-test-host.js` profile for 0.3.0-rc.4 therefore differs from the
  0.3.0-rc.2 profile in the base-library trio and DSH package versions
  (root registry and session-data-persisted mounts carry over unchanged).
  The Cordis / Schemastery peer ranges (`~4.2.0`, `~3.20.0`) already admit
  these patch bumps and are unchanged.

## Verification

- Local Linux x86-64, Node v24.24.0; running kernel/CLI updated to
  `0.3.0-rc.4` for the smoke test below.
- Default host `0.3.0-rc.4` via regenerated `package-lock.json` and a fresh
  `npm install --ignore-scripts`: `npm run check` passed (11 verified DSH
  hosts); all 20 unit tests passed; all 3 integration tests passed under
  `DSH_TEST_VERSION=0.3.0-rc.4`.
- Scratch checkout selected via `scripts/select-test-host.js` for
  **0.3.0-rc.2**: passed `npm run check`, 20/20 unit tests and 3/3
  integration tests while asserting `DSH_TEST_VERSION=0.3.0-rc.2`.
- `npm pack --ignore-scripts`: 10 production files, 23.6 kB packaged size,
  no build step.
- Isolated `DSH_HOME` smoke test with the real `0.3.0-rc.4` CLI
  (`dsh plugin --profile ocr-smoke add <tarball> --save-exact --ignore-scripts`):
  installed `dsh-open-code-review@0.1.8`, added the bundle row, resolved
  `@alibaba-group/ocr-linux-x64/bin/opencodereview` inside the profile, and
  `--dump-config` included the `open-code-review` bundle.
  `dsh plugin --profile ocr-smoke remove dsh-open-code-review` removed the
  dependency and bundle row, and `--dump-config` then contained no
  `open-code-review` reference.

## Limits

- The other nine admitted hosts (**0.1.7-rc.2**, **0.2.0-rc.2**,
  **0.2.1-rc.1**, **0.2.1-rc.2**, **0.2.1-rc.5**, **0.2.2-rc.1**,
  **0.2.2-rc.3**, **0.2.2-rc.5**, **0.3.0-rc.1**) were not re-run locally in
  this cycle; the eleven-kernel × Linux/macOS/Windows CI matrix covers
  them and has not yet run on GitHub at the time of writing.
- Local integration runs used Node 24 on Linux; macOS Seatbelt and Windows
  ACL confinement and the Node 22 CI environment are CI-only in this cycle.
  Unit tests also passed under a local Node 22.
- Tools were exercised through the native root registry only; PTC
  (`run_code`) tool presentation was not exercised.
- No live LLM request or OCR-managed model endpoint was exercised, and
  `0.3.0-alpha.*` / `0.2.3-alpha.*` are outside the supported range.
- The local user's real DSH profile (`web`) was not mutated, and nothing
  was published to npm at the time of writing; `0.1.8` is unpublished at
  the time of writing.

---

# Validation — 0.1.7

Compatibility update on 2026-12-14 for DeepSeek Harness **0.3.0-rc.2**
(npm `next`; `latest` is now **0.3.0-rc.1**), while keeping **0.1.7-rc.2**,
**0.2.0-rc.2**, **0.2.1-rc.1**, **0.2.1-rc.2**, **0.2.1-rc.5**, **0.2.2-rc.1**,
**0.2.2-rc.3**, **0.2.2-rc.5** and **0.3.0-rc.1** as explicitly admitted
hosts. OCR stays pinned at **1.12.10**; `0.3.0-alpha.1` and `0.2.3-alpha.2`
are not claimed. `lib/`, `skills/` and `cordis.patch.yml` are unchanged:
every DSH surface this plugin uses kept its shape between 0.3.0-rc.1 and
0.3.0-rc.2. The changes are the admitted-host list, development host line,
lockfile, CI matrix and documentation.

## Compatibility findings

- Calling `evaluatePluginCompatibility()` from the local `0.3.0-rc.2`
  `dsh-app-boot` admits the 0.1.7 manifest on all ten declared runtimes
  (returns `undefined` for each) and rejects `0.3.0-alpha.1` and
  `0.2.3-alpha.2` with unmet `engines.dsh`. The 0.1.6 manifest would be
  skipped by a 0.3.0-rc.2 kernel because the exact `engines.dsh` list does
  not include `0.3.0-rc.2`; same-line rc bumps still need a declaration bump.
- Type declarations compared between the published `0.3.0-rc.1` and
  `0.3.0-rc.2` packages for every API this plugin touches: `defineTool`
  options (per-property `required: true`, output `schema`/`render`,
  `isConcurrencySafe`), `execute(args, exec)` with `exec.agent` (including
  `session.header.cwd`), `callId`, `name`, `signal`; sandbox escalation
  (`approveEscalation`, `validateEscalationArgs`, `classifyRunnerFailure`,
  `matchesSignature`), `confine(argv, policy, signal?)` and its result
  fields, `sandboxPolicy.resolve({ session })`; subprocess `spawn` spec and
  handle (`done`, `collected.*.readFrom` lossy flag, `terminate()`,
  `waitForExit()`); `ctx.skills.register()` registration shape (including
  `source: 'bundled'`); Schemastery `Schema` builders. All identical, so no
  `lib/` change was needed.
- 0.3.0-rc.2 keeps the same base libraries as 0.3.0-rc.1: Schemastery
  `~3.20.0`, Cordis `~4.2.0`, Cordis Loader `1.2.0`. The
  `select-test-host.js` profile for 0.3.0-rc.2 therefore differs from the
  0.3.0-rc.1 profile only in the DSH package versions (root registry and
  session-data-persisted mounts carry over unchanged).

## Verification

- Local Linux x86-64, Node v24.24.0; running kernel/CLI updated to
  `0.3.0-rc.2` for the smoke test below.
- Default host `0.3.0-rc.2` via regenerated `package-lock.json` and a fresh
  `npm install --ignore-scripts`: `npm run check` passed (10 verified DSH
  hosts); all 20 unit tests passed; all 3 integration tests passed under
  `DSH_TEST_VERSION=0.3.0-rc.2`.
- Scratch checkout selected via `scripts/select-test-host.js` for
  **0.3.0-rc.1**: passed `npm run check`, 20/20 unit tests and 3/3
  integration tests while asserting `DSH_TEST_VERSION=0.3.0-rc.1`.
- `npm pack --ignore-scripts`: 10 production files, 23.1 kB packaged size,
  no build step.
- Isolated `DSH_HOME` smoke test with the real `0.3.0-rc.2` CLI
  (`dsh plugin --profile ocr-smoke add <tarball> --save-exact --ignore-scripts`):
  installed `dsh-open-code-review@0.1.7`, added the bundle row, resolved
  `@alibaba-group/ocr-linux-x64/bin/opencodereview` inside the profile, and
  `--dump-config` included the `open-code-review` bundle.
  `dsh plugin --profile ocr-smoke remove dsh-open-code-review` removed the
  dependency and bundle row, and `--dump-config` then contained no
  `open-code-review` reference.

## Limits

- The other eight admitted hosts (**0.1.7-rc.2**, **0.2.0-rc.2**,
  **0.2.1-rc.1**, **0.2.1-rc.2**, **0.2.1-rc.5**, **0.2.2-rc.1**,
  **0.2.2-rc.3**, **0.2.2-rc.5**) were not re-run locally in this cycle; the
  ten-kernel × Linux/macOS/Windows CI matrix covers them and has not yet run
  on GitHub at the time of writing.
- Local integration runs used Node 24 on Linux; macOS Seatbelt and Windows
  ACL confinement and the Node 22 CI environment are CI-only in this cycle.
  Unit tests also passed under a local Node 22.
- Tools were exercised through the native root registry only; PTC
  (`run_code`) tool presentation was not exercised.
- No live LLM request or OCR-managed model endpoint was exercised, and
  `0.3.0-alpha.*` / `0.2.3-alpha.*` are outside the supported range.
- The local user's real DSH profile (`web`) was not mutated, and nothing
  was pushed to GitHub or published to npm at the time of writing;
  `0.1.7` is unpublished at the time of writing.

---

# Validation — 0.1.6

Compatibility update on 2026-12-12 for DeepSeek Harness **0.3.0-rc.1**
(npm `next`; `latest` remains **0.2.2-rc.5**), while keeping **0.1.7-rc.2**,
**0.2.0-rc.2**, **0.2.1-rc.1**, **0.2.1-rc.2**, **0.2.1-rc.5**, **0.2.2-rc.1**,
**0.2.2-rc.3** and **0.2.2-rc.5** as explicitly admitted hosts. OCR stays
pinned at **1.12.10**; `0.3.0-alpha.1` and `0.2.3-alpha.2` are not claimed.
`lib/`, `skills/` and `cordis.patch.yml` are unchanged: every DSH surface
this plugin uses kept its shape between 0.2.2-rc.5 and 0.3.0-rc.1. The
changes are the admitted-host list, development host line, lockfile,
integration harness (dispatch mount, tool listing, session-data provider),
CI matrix and documentation.

## Compatibility findings

- The running 0.3.0-rc.1 kernel rejected 0.1.5 at service start: the journal
  shows the bundle skipped because `engines.dsh` stopped at `0.2.2-rc.5`.
- Calling `evaluatePluginCompatibility()` from the local `0.3.0-rc.1`
  `dsh-app-boot` admits the 0.1.6 manifest on all nine declared runtimes
  (returns `undefined` for each) and rejects `0.3.0-alpha.1` and
  `0.2.3-alpha.2` with unmet `engines.dsh`.
- Type and runtime surfaces compared between the installed 0.2.2-rc.5 and
  0.3.0-rc.1 kernel trees for every API this plugin touches: `defineTool`
  options (per-property `required: true`, output `schema`/`render`,
  `isConcurrencySafe`), `execute(args, exec)` with `exec.agent` (including
  `session.header.cwd`), `callId`, `name`, `signal`; sandbox escalation
  (`approveEscalation`, `validateEscalationArgs`, `classifyRunnerFailure`,
  `matchesSignature`), `confine(argv, policy, signal?)` and its result
  fields, `sandboxPolicy.resolve({ session })`; subprocess `spawn` spec and
  handle (`done`, `collected.*.readFrom` lossy flag, `terminate()`,
  `waitForExit()`); `ctx.skills.register()` registration shape (including
  `source: 'bundled'`); Schemastery `Schema` builders. All compatible, so
  no `lib/` change was needed.
- Dispatch-side restructuring in 0.3.0: `dsh-tool-executor-native` is no
  longer published for 0.3.0-rc.1 (npm stops at 0.2.3-alpha.2); `dsh-base`
  mounts `@deepseek-ai/dsh-tool-registry-native` as the root registry
  instead. `ctx.tools.schemas()` was removed in favour of `get()`/`getAll()`.
  `dsh-session-projection` now injects `sessionData`, provided in `dsh-base`
  by `@deepseek-ai/dsh-session-data-persisted` (the plain
  `@deepseek-ai/dsh-session-data` package exports no loader-mountable
  default), and `dsh-system-prompt` / `dsh-tools` / `dsh-sandbox-policy`
  gained `sessionProjections` / `systemPrompt` injects. The plugin itself
  only registers tools, so user-visible behaviour is unchanged; the
  independent integration composition branches on the `dsh-tools` version
  for the mount and the tool listing, and `select-test-host.js` makes the
  three mount devDependencies (executor-native, registry-native,
  session-data-persisted) mutually exclusive per generation.
- 0.3.0-rc.1 ships Cordis `4.2.0`, Schemastery `3.20.0` and Cordis Loader
  `1.2.0`; peers widen to `~4.0.4 || ~4.1.0 || ~4.2.0` and
  `~3.18.4 || ~3.19.0 || ~3.20.0`.

## Verification

- Local Linux x86-64, Node v24.24.0; running kernel/CLI `0.3.0-rc.1` for the
  smoke test below.
- Default host `0.3.0-rc.1` via regenerated `package-lock.json` and a fresh
  `npm install --ignore-scripts` (Cordis `4.2.0`, Schemastery `3.20.0`,
  Loader `1.2.0`): `npm run check` passed (9 verified DSH hosts); all 20
  unit tests passed; all 3 integration tests passed under
  `DSH_TEST_VERSION=0.3.0-rc.1`.
- Scratch checkout selected via `scripts/select-test-host.js` for
  **0.2.2-rc.5**: passed `npm run check`, 20/20 unit tests and 3/3
  integration tests while asserting `DSH_TEST_VERSION=0.2.2-rc.5`.
- `npm pack --ignore-scripts`: 10 production files, 22.9 kB packaged size,
  no build step.
- Isolated `DSH_HOME` smoke test with the real `0.3.0-rc.1` CLI
  (`dsh plugin --profile ocr-smoke add <tarball> --save-exact --ignore-scripts`):
  installed `dsh-open-code-review@0.1.6`, added the bundle row, resolved
  `@alibaba-group/ocr-linux-x64/bin/opencodereview` inside the profile, and
  `--dump-config` included the `open-code-review` bundle.
  `dsh plugin --profile ocr-smoke remove dsh-open-code-review` removed the
  dependency and bundle row, and `--dump-config` then contained no
  `open-code-review` reference.

## Limits

- The other seven admitted hosts (**0.1.7-rc.2**, **0.2.0-rc.2**,
  **0.2.1-rc.1**, **0.2.1-rc.2**, **0.2.1-rc.5**, **0.2.2-rc.1**,
  **0.2.2-rc.3**) were not re-run locally in this cycle; the nine-kernel ×
  Linux/macOS/Windows CI matrix covers them and has not yet run on GitHub
  at the time of writing.
- Local integration runs used Node 24 on Linux; macOS Seatbelt and Windows
  ACL confinement and the Node 22 CI environment are CI-only in this cycle.
  Unit tests also passed under a local Node 22.
- Tools were exercised through the native root registry only; PTC
  (`run_code`) tool presentation was not exercised.
- No live LLM request or OCR-managed model endpoint was exercised, and
  `0.3.0-alpha.*` / `0.2.3-alpha.*` are outside the supported range.
- The local user's real DSH profile (`web`) was not mutated, and nothing
  was pushed to GitHub or published to npm; `0.1.6` is unpublished at the
  time of writing.

---

# Validation — 0.1.5

Compatibility update on 2026-11-23 for DeepSeek Harness **0.2.2-rc.3**
(running local kernel/CLI) and **0.2.2-rc.5** (npm `latest`/`next`), while
keeping **0.1.7-rc.2**, **0.2.0-rc.2**, **0.2.1-rc.1**, **0.2.1-rc.2**,
**0.2.1-rc.5** and **0.2.2-rc.1** as explicitly admitted hosts. OCR stays
pinned at **1.12.10**; `0.2.3-alpha.2` (`alpha` line on Cordis `4.2.0-alpha.1`
/ Schemastery `3.20.0-alpha.1`) is not claimed. Nothing changed under `lib/`,
`skills/`, `cordis.patch.yml` or `test/`: the update extends the admitted host
list, development dependencies, lockfile, CI matrix and documentation.

## Compatibility findings

- Calling `evaluatePluginCompatibility()` from the local `0.2.2-rc.3`
  `dsh-app-boot` rejects the previous `0.1.4` manifest on both `0.2.2-rc.3` and
  `0.2.2-rc.5` because `engines.dsh` stopped at `0.2.2-rc.1`.
- Comparing the published npm tarballs across `0.2.2-rc.2`, `0.2.2-rc.3`,
  `0.2.2-rc.4` and `0.2.2-rc.5`: non-map `lib/` files are byte-identical across
  all four releases for `@deepseek-ai/dsh-tools`,
  `@deepseek-ai/dsh-tool-executor-native`, `@deepseek-ai/dsh-skill`,
  `@deepseek-ai/dsh-subprocess`, `@deepseek-ai/dsh-subprocess-local`,
  `@deepseek-ai/dsh-sandbox`, `@deepseek-ai/dsh-sandbox-local` and
  `@deepseek-ai/dsh-sandbox-policy`. `dsh-app-boot`'s `plugin-compatibility.d.ts`
  is also unchanged from `0.2.2-rc.1` to `0.2.2-rc.5`.
- Comparing `0.2.2-rc.1` to `0.2.2-rc.5`: `dsh-skill` and
  `dsh-tool-executor-native` are byte-identical; `dsh-tools`, `dsh-subprocess`
  and `dsh-sandbox` add structured `HarnessError` subclasses from
  `@deepseek-ai/dsh-error` (`ToolContextUnavailableError`, `SubprocessError`,
  `SandboxEscalationError`, `SandboxPreparationError`); `dsh-sandbox-policy`
  adds session-scoped `registerWritableRoot()`; `dsh-subprocess-local` replaces
  the internal `linuxProcessGroupHasLiveMembers` probe option with
  `linuxProcessGroupLiveMember`; `dsh-base@0.2.2-rc.5` `cordis.patch.yml` still
  mounts `tools`, `tool-executor-native`, `skill`, `subprocess`, `sandbox`,
  `sandbox-policy` and `approval`. Cordis stays on `4.1.0`, Schemastery on
  `3.19.0`, and Cordis Loader on `1.1.0`.
- `0.1.5` is admitted on all eight declared runtimes (`evaluatePluginCompatibility()`
  returns `undefined` for `0.1.7-rc.2`, `0.2.0-rc.2`, `0.2.1-rc.1`,
  `0.2.1-rc.2`, `0.2.1-rc.5`, `0.2.2-rc.1`, `0.2.2-rc.3` and `0.2.2-rc.5`) and
  rejects `0.2.3-alpha.2` with unmet `engines.dsh`.

## Verification

- Local Linux x86-64, Node v24.21.0, npm 11.19.0, pnpm 12.10.1, Git 2.43.0,
  local CLI `0.2.2-rc.3`; `LocalSandboxProvider` selected `landlock` with
  `enforcement: 'full'` inside the test environment.
- Default host `0.2.2-rc.5` via regenerated `package-lock.json` and
  `npm ci --ignore-scripts` (all 25 `@deepseek-ai/dsh-*` lockfile/installed
  packages at `0.2.2-rc.5`, Cordis `4.1.0`, Schemastery `3.19.0`, Loader `1.1.0`,
  and all 6 cross-platform `@alibaba-group/ocr-*` optional packages preserved):
  `npm run check` passed (8 verified DSH hosts); all 20 unit tests passed; all 3
  integration tests passed under `DSH_TEST_VERSION=0.2.2-rc.5`.
- Scratch checkouts selected via `scripts/select-test-host.js` for
  **0.2.2-rc.3**, **0.2.2-rc.1** and **0.2.1-rc.5**: each passed
  `npm run check`, 20/20 unit tests and 3/3 integration tests while asserting
  their respective `DSH_TEST_VERSION` packages.
- `npm pack --ignore-scripts`: 10 production files, 23,347 bytes, no build step;
  two independent packs produced byte-identical archives with SHA-256
  `218d7b6587f61b71d1367cf8f3c519ae185c81a0087b9d54af6a3489d6c77e78`.
  `scripts/verify-release.js` reported `ready-to-publish` against `--tag v0.1.5`.
- Isolated `DSH_HOME` smoke test with the real `0.2.2-rc.3` CLI
  (`dsh plugin --profile ocr-smoke add <tarball> --save-exact --ignore-scripts`):
  installed `dsh-open-code-review@0.1.5`, resolved
  `@alibaba-group/ocr-linux-x64/bin/opencodereview` inside the profile, duplicated
  no `@deepseek-ai/*` host service into the profile, and `--dump-config` composed
  the `open-code-review` bundle row. `dsh plugin --profile ocr-smoke remove dsh-open-code-review`
  removed both the dependency and bundle row, and `--dump-config` then contained
  no `open-code-review` reference.

## Limits

- **0.1.7-rc.2**, **0.2.0-rc.2**, **0.2.1-rc.1** and **0.2.1-rc.2** were not
  re-run locally in this cycle; the eight-kernel × Linux/macOS/Windows CI matrix
  covers them and has not yet run on GitHub at the time of writing.
- Local integration runs used Node 24 and Landlock full enforcement; `bwrap`,
  macOS Seatbelt and Windows ACL confinement are CI-only in this cycle (CI runs
  on Node 22).
- Tools were exercised through the native executor only; PTC (`run_code`) tool
  presentation was not exercised.
- No live LLM request or OCR-managed model endpoint was exercised, and
  `0.2.3-alpha.*` is outside the supported range.
- The local user's real DSH profile (`web`) was not mutated, and nothing was
  pushed to GitHub or published to npm.

---

# Validation — 0.1.4

Compatibility update on 2026-11-11 for DeepSeek Harness **0.2.2-rc.1** — npm
`latest`/`next` and the kernel running on the validation machine — while keeping
**0.1.7-rc.2**, **0.2.0-rc.2**, **0.2.1-rc.1**, **0.2.1-rc.2** and
**0.2.1-rc.5** as explicitly admitted hosts. OCR stays pinned at **1.12.10**.
Nothing changed under `lib/`, `skills/` or `cordis.patch.yml`: the release moves
the version ranges, the development host line, the integration harness and CI.

## Compatibility findings

- The running 0.2.2-rc.1 host rejected both earlier manifests. Calling the
  target kernel's `evaluatePluginCompatibility()` reproduces the admission
  failure: 0.1.2 reports the unmet `engines.dsh`
  `0.1.7-rc.2 || 0.2.0-rc.2 || 0.2.1-rc.1 || 0.2.1-rc.2`, and 0.1.3 reports the
  same requirement extended only to `0.2.1-rc.5`. Deleting `engines.dsh` does
  not help — the five `@deepseek-ai/dsh-*` peers are then each reported unmet,
  which is why `engines.dsh` and every DSH peer must move together
  (`scripts/check-package.js` enforces the equality).
- 0.2.2-rc.1 ships Cordis `4.1.0`, Schemastery `3.19.0` and Cordis Loader
  `1.1.0`, so the old `~4.0.4` / `~3.18.4` peer ranges no longer describe the
  host line. They widen to `~4.0.4 || ~4.1.0` and `~3.18.4 || ~3.19.0`;
  admission itself remains decided by `engines.dsh` alone.
- The service surface this plugin uses is unchanged between 0.2.1-rc.2 and
  0.2.2-rc.1. Comparing the two installed kernel trees: the `lib` of `dsh-skill`,
  `dsh-subprocess`, `dsh-subprocess-local` and `schemastery` is byte-identical;
  `dsh-sandbox`'s `escalation` and `diagnostics` declarations are byte-identical
  with `confine(argv, policy, signal?)` unchanged and only additive members
  (`additionalWritableRoots`, `SandboxUnsupportedPolicyError`);
  `dsh-sandbox-policy.resolve()` is unchanged; `defineTool` and
  `DefineToolOptions` are unchanged, `register(definition, options?)` stays
  compatible, and the tool body is still invoked as `tool.execute(exec.arguments,
  exec)` with `callId`, `name`, `agent?` and `signal`.
- The one real restructuring is in `dsh-tools`: dispatch moved to an executor
  mounted by the composition, and `ctx.tools.execute()` now takes a raw batch
  (`{ calls: [{ type: 'tool-call', id, name, arguments }], signal, agent?,
  toolSet?, maxParallelToolCalls? }`) and returns `{ results: [{ callId, result
  }], additionalContexts, concluded }`. `dsh-base` mounts
  `@deepseek-ai/dsh-tool-executor-native` by default (the PTC executor ships
  disabled), so users see no behavioural change; the executor package only
  exists from 0.2.2-alpha.2, so test hosts below 0.2.2 must not depend on it.
- 0.1.4 is admitted on all six declared runtimes: `evaluatePluginCompatibility()`
  returns no unmet requirement for 0.2.2-rc.1, 0.2.1-rc.5, 0.2.1-rc.2,
  0.2.0-rc.2 and 0.1.7-rc.2.

## Verification

- Local Linux x86-64, Node 22.23.1, npm 10.9.8, Git 2.55.0, bubblewrap 0.12.0,
  running kernel `0.2.2-rc.1`.
- Default host 0.2.2-rc.1 from the committed lockfile (the `npm ci` path):
  `npm run check` passed, including the six exact-host and peer-consistency
  assertions; all 20 unit tests passed; all 3 integration tests passed with real
  Loader + services — native OCR workspace/range/commit/rules calls under a
  read-only sandbox, opt-in OCR-managed registration, an invalid scope returned
  as a normal tool error, and unload terminating and joining the live subprocess.
- The same suite ran in scratch checkouts selected per kernel, each asserting the
  actually installed service versions through `DSH_TEST_VERSION`:
  **0.2.1-rc.5**, **0.2.1-rc.2** and **0.1.7-rc.2** — legacy single-call dispatch,
  no executor dependency, Cordis 4.0.5 / Schemastery 3.18.5 / Loader 1.0.6 — each
  passed `npm run check`, 20/20 unit and 3/3 integration.
- `npm pack --ignore-scripts`: 10 production files, no build step. The exact
  archive was installed with the real 0.2.2-rc.1 CLI into an isolated `DSH_HOME`
  (`dsh plugin --profile ocr-smoke add <tarball> --save-exact --ignore-scripts`):
  the profile reported 0.1.4, `--dump-config` composed the `open-code-review`
  bundle row, `@alibaba-group/ocr-linux-x64/bin/opencodereview` resolved from the
  profile's own optional dependency, and no `@deepseek-ai/*` host service was
  duplicated into the profile. CLI removal dropped both the dependency and the
  bundle row, and `--dump-config` then contained no `open-code-review` reference.
- Production archive SHA-256: `9a754c8fc7d6cec09c5eeb5d6d4a2fccf0cdcd8c7a3ba9088fc5a2f5bb1f9f22`
  (`SHA256SUMS` ships beside `dsh-open-code-review.tgz` in the GitHub Release; two
  independent `npm pack --ignore-scripts` runs produce byte-identical archives.)

## Limits

- **0.2.0-rc.2** and **0.2.1-rc.1** were not re-run locally in this cycle; the
  six-kernel × Linux/macOS/Windows CI matrix covers them and had not yet run for
  this commit at the time of writing.
- macOS and Windows containment internals (`dsh-sandbox-local` profiles,
  `dsh-sandbox-windows-acl`) did change in 0.2.2 even though the `confine()`
  contract did not; real denial behaviour on those platforms is CI-only here.
- Tools were exercised through the native executor only. Presentation of these
  tools under the PTC executor (`run_code`), which `dsh-base` ships disabled, was
  not exercised.
- No live LLM request and no OCR-managed model endpoint was used. Review quality,
  remote execution and DSH versions outside the six listed hosts remain
  unverified.
- npm Trusted Publishing over OIDC is still blocked by
  [npm/cli#9969](https://github.com/npm/cli/issues/9969) for repositories created
  after 2026-07-15, so the publish job cannot complete the token exchange; this
  release publishes the same verified archive manually and re-checks
  `dist.integrity`. The workflow `publish` job now authenticates with the
  repository secret `NPM_TOKEN` (a granular access token that enables
  *Bypass 2FA*) instead of OIDC; npm removes bypass-2FA publication in early
  2027, so the credential path must be revisited before then.

---

# Validation — 0.1.2

Compatibility update on 2026-10-20 for DeepSeek Harness **0.2.1-rc.1** (running
local kernel/CLI) and **0.2.1-rc.2** (npm `latest`), with **0.1.7-rc.2** and
**0.2.0-rc.2** retained as explicitly supported hosts. OCR stays pinned at
**1.12.10**; the execution implementation and skill are unchanged.

## Compatibility findings

- The installed web profile and CLI both run 0.2.1-rc.1; the npm registry's
  `latest` is 0.2.1-rc.2. The previously published 0.1.1 bundle is rejected on
  both kernels: its `engines.dsh` allowed only `0.1.7-rc.2 || 0.2.0-rc.2`.
  Running the target app-boot's `evaluatePluginCompatibility` reports the unmet
  `engines.dsh` requirement for 0.2.1-rc.1 and 0.2.1-rc.2.
- The shipped `lib` trees of `dsh-skill`, `dsh-subprocess`, `dsh-sandbox` and
  `dsh-sandbox-policy` are unchanged between 0.2.0-rc.2 and 0.2.1-rc.2.
  `dsh-tools` differs only in its PTC `run_code` internals; `defineTool` and the
  `execute(args, exec)` context are unchanged. `dsh-subprocess-local` adds Linux
  containment probes but keeps the `spawn()`/handle contract. Cordis
  `4.0.4 → 4.0.5` and Schemastery `3.18.4 → 3.18.5` change only the version
  field, so the existing `~4.0.4` / `~3.18.4` peer ranges cover both generations.
- `0.1.2` extends `engines.dsh` and every DSH service peer to
  `0.1.7-rc.2 || 0.2.0-rc.2 || 0.2.1-rc.1 || 0.2.1-rc.2`, updates development
  dependencies and the lockfile to 0.2.1-rc.2, and keeps OCR at 1.12.10.
  No version exemption, forced install or sandbox bypass is used.

## Verification

- Local Linux x64, Node 24.21.0, npm 11.19.0, pnpm 12.10.1, Git 2.43.0:
  `npm run check` passed, including the new exact-host and peer-consistency
  assertions; all 20 unit tests passed.
- Real Loader + sandbox/subprocess integration tests ran against each declared
  host separately (0.1.7-rc.2, 0.2.0-rc.2, 0.2.1-rc.1, 0.2.1-rc.2). All 3 tests
  passed on every host: native OCR workspace/range/commit/rules calls,
  read-only sandboxing, opt-in OCR-managed registration, and cancellation/join
  on unload. Each run asserted the actually installed host-service versions.
- `evaluatePluginCompatibility` from app-boot 0.2.1-rc.2 accepted the 0.1.2
  manifest for all four declared runtimes; the 0.1.1 manifest was rejected for
  both 0.2.1 kernels, reproducing the reported failure.
- `npm pack --ignore-scripts`: 10 production files, no build step. The exact
  archive was installed with the real 0.2.1-rc.1 CLI into an isolated
  `DSH_HOME` (`dsh plugin --profile ocr-smoke add <tarball> --ignore-scripts`).
  `--dump-config` composed the `open-code-review` bundle row, the installed
  package reported 0.1.2, and the optional `ocr-linux-x64` native binary was
  present. CLI removal removed the dependency and bundle row.
- Production archive SHA-256:
  `a620ad6ff1c3ff4fc5d6286a2f0a9fed826fefc8e5e7259d1b9f5c3b4ec4f756`
  (rebuilt after the README refresh; the release gate reports
  `ready-to-publish` against this archive).

## Limits

- The updated CI matrix (four DSH kernels × Linux/macOS/Windows) has not run
  yet; it runs on the next push or Release verification. Local checks used
  Node 24; CI uses Node 22.
- No live LLM request or OCR-managed model endpoint was exercised. Review
  quality, remote execution and other DSH versions remain unverified.
- The actual web profile was not mutated by this validation; it still has
  0.1.1 installed. Install 0.1.2 with the documented command and reload to
  switch it over.

---

# Historical validation — 0.1.1


Compatibility update on 2026-09-30 for DeepSeek Harness **0.2.0-rc.2**,
with **0.1.7-rc.2** retained as an explicitly supported host. OCR stays pinned
at **1.12.10**; the execution implementation and skill are unchanged.

## Compatibility findings

- The running local web profile and CLI both use 0.2.0-rc.2. The original
  0.1.0 bundle was installed but disabled with `incompatible-version` because
  five DSH service peers accepted only 0.1.7-rc.2.
- The shipped `lib` trees of tools, skill, subprocess, sandbox and sandbox-policy
  are byte-for-byte identical between these two kernels. Cordis 4.0.4 and
  Schemastery 3.18.4 are also unchanged. Native bundle + tools + skill remains
  the supported integration; no version exemption or sandbox bypass is needed.
- Calling the new host's `evaluatePluginCompatibility` rejects the old peers
  and accepts `0.1.7-rc.2 || 0.2.0-rc.2`. The manifest now uses that explicit
  range for DSH peers and engines. Development dependencies and the lockfile
  use 0.2.0-rc.2.

## Verification

- Local Linux x64, Node 22.23.1: syntax/package checks, all 14 unit tests and
  all 3 real-service integration tests passed using 0.2.0-rc.2 services.
  These include real native OCR workspace/range/commit/rules calls, read-only
  sandboxing, optional tool registration, and cancellation/join on unload.
- All six GitHub Actions jobs passed: both declared DSH versions on Linux,
  macOS and Windows, including checks, all 17 tests and packing:
  https://github.com/mocilukalbj/dsh-open-code-review/actions/runs/36688037567
  (revision `7cde8ec3bb9d3fb6dd2e7bf1eff368d7d9df8b6a`).
  Integration tests assert the actual installed host-service versions.
- The production tarball installed through the real 0.2.0-rc.2 CLI in an
  isolated `DSH_HOME`. A full base-profile startup registered both tools and
  the callable skill. Actual native OCR preview/rules calls passed under the
  read-only sandbox; unloading removed both tools and the skill.
- An independent local 0.1.7-rc.2 test checkout also passed checks and all
  17 tests, including the actual read-only sandbox and active-process unload.
- After publication, the versioned GitHub asset was downloaded and its hash
  matched. The actual local web profile was upgraded to 0.1.1 and enabled via
  DSH's plugin manager. The running 0.2.0-rc.2 host reported installed/enabled,
  no error, and an active plugin fiber. Other plugin specs and bundle selections
  were preserved; the service applied the change live without restart.
- CLI removal from the isolated profile succeeded and removed the dependency,
  package entry and composed bundle rows.
- Production archive SHA-256:
  `7a1d1b152421e46c41de1fbc08801336e99e785814c7b96a8259f4e269f793d3`.
  This is the exact archive used in the full CLI smoke test.

## npm distribution and update source — 2026-09-30

- `dsh-open-code-review@0.1.1` is published to the public npm registry; `latest`
  points to 0.1.1. The npm archive matches the tested GitHub Release archive
  byte-for-byte, including its SHA-512 integrity and SHA-256 recorded above.
- The original failing `npm view dsh-open-code-review versions dist-tags`
  query now succeeds and returns version/latest 0.1.1.
- The actual web profile was migrated from the pinned Release URL to npm
  spec `0.1.1` using the DSH CLI with `--save-exact --ignore-scripts`.
  Other plugin specs and bundle selections were preserved. The running host
  reports installed/enabled, no error, and an active plugin fiber.
- dsh-market's read-only update API reports source `npm`, installed/latest
  version 0.1.1 and `updateAvailable: false`, correctly indicating that the
  installed version is current.
- A clean isolated 0.2.0-rc.2 profile installed from the npm package name with
  `--ignore-scripts`. Full Host startup, actual OCR preview/rules calls, skill
  registration, runtime unloading and CLI removal passed.
- Without `--ignore-scripts`, pnpm 11 rejects the upstream OCR wrapper's
  unapproved postinstall script in a clean profile. The plugin invokes the
  native binary supplied by optional dependencies directly, so these checks
  skip install scripts and keep optional dependencies enabled. No global
  build approval or release-age policy was disabled.

## GitHub Release to npm automation — 2026-09-30

- Workflow and release verifier revision:
  `c5ff8e9c40988be64a26b65793299d5682ead65e`. `actionlint` 1.7.12 passed.
- Local package checks, 20 unit assertions/tests (including the 6 new release
  gate tests) and 3 real-service integration tests passed. The gate checks
  tag/manifest/lock versions, SHA-256, complete production file contents,
  unsafe archive entries, and npm identity conflicts.
- All six main-branch CI jobs passed on both declared DSH versions and all
  three platforms:
  https://github.com/mocilukalbj/dsh-open-code-review/actions/runs/36695941280.
- A real `workflow_dispatch` for the existing `v0.1.1` Release with
  `publish: false` passed asset/source/registry verification and all six host
  test jobs:
  https://github.com/mocilukalbj/dsh-open-code-review/actions/runs/36695968737.
  The verification artifact reports `existing-identical`, with the production
  SHA-256 recorded above. Publishing was correctly skipped.
- The workflow publishes the original verified GitHub archive using OIDC,
  with stable versions on `latest` and prereleases on `next`. npm Trusted
  Publisher authorization was created after the package owner's interactive
  2FA. npm confirmed repository `mocilukalbj/dsh-open-code-review`, workflow
  file `publish-npm.yml`, no Environment restriction, and direct publishing
  permission. No long-lived npm token was added to GitHub.
  This verification-only run did not exercise a new-version OIDC publication;
  that check will occur with the next new Release after authorization.
- No runtime/dependency version changed; the existing npm and GitHub 0.1.1
  archives were preserved.

The prior 0.1.0 evidence below remains a historical baseline. Live LLM requests,
model review quality, other DSH versions and remote execution are outside this
compatibility check.

---

## Historical validation — 0.1.0

Validated locally on 2026-09-28, Linux x64, Node.js 22.23.1, npm 10.9.8,
pnpm 11.7.0, Git 2.55.0, DeepSeek Harness 0.1.7-rc.2, OCR 1.12.10.

## Passed

- GitHub Actions passed all check, unit, integration and packing steps on
  `ubuntu-latest`, `macos-latest`, and `windows-latest`:
  https://github.com/mocilukalbj/dsh-open-code-review/actions/runs/36435343884
  (runtime/test revision `24bd96213ca9dbc7f50748a88354a5466b96754e`).
- `npm run check`: syntax, bundle manifest, shipped files, pinned OCR dependency.
- `npm test`: 14 tests covering literal argv, scope validation, session workspace,
  JSON validation, sandbox/approval failures, truncated output, nonzero exit,
  cancellation, timeout and credential-shaped diagnostic redaction.
- `npm run test:integration`: 3 tests using real Cordis Loader and DSH sandbox /
  subprocess services. Real OCR exercised workspace/range/commit selection and
  custom rules. Tool/skill unloading and termination of an active sandboxed
  subprocess passed. Optional full-review tool registration was checked.
- `npm pack --ignore-scripts`: 10 production files; no source build needed.
- Real `dsh plugin --profile ocr-smoke add <tarball> --ignore-scripts` installed
  the production archive into an isolated `DSH_HOME`. The profile activated the
  bundle, started successfully, advertised the skill, and executed both tools
  under a read-only sandbox against a Git fixture, including an unborn branch.
  Result: `ocr_preview`, `ocr_rules`, skill `open-code-review`, workspace file
  `src/new.js`, one rule group.
- Real `dsh plugin --profile ocr-smoke remove dsh-open-code-review` completed.
  The existing user profile was not used for these checks.
- Market entry template passed the upstream catalog's `validateEntries`
  structural validator after substituting a proposed owner and filename.
  Validator source: awesome-dsh-plugin commit
  `4fee2fcc011f8e2d68e35695d6b411c82c7c9a12`.

Production archive: `dsh-open-code-review-0.1.0.tgz` (also released as
`dsh-open-code-review.tgz`). Publication metadata and README install URLs were
updated after the runtime tests; the runtime code and dependency versions are unchanged.

SHA-256: `a2650419ac5951943caa4756a080ca0ff087e0516c4f20c0ee463a2e9185ce37`

## Limits

- Cross-platform results are from hosted CI; the full DSH CLI installation and
  removal smoke test was run locally on Linux.
- No live LLM request was made. Optional OCR-managed API connectivity, review
  quality and model-specific behavior have not been validated.
- Rule configuration comes from the current checkout, even when reviewing a
  historical commit; this is verified upstream behavior, documented in the skill.
- GitHub Release publication and market acceptance are separate from local
  validation. The concrete market entry targets this project; catalog acceptance
  remains a maintainer decision. No npm publication is required for Release installs.
- Current catalog rules require a public repository at least one day old and a
  maintainer's review; structural validation alone does not establish eligibility.

References: [catalog requirements](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md),
[DSH publishing](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md).
