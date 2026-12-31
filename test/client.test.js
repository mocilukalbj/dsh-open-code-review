// Headless tests for the web settings card (client-src/client.js).
// Loads the real __ModuleLoader__ bundle in a vm with a minimal fake
// React (hooks + createElement) and a fake Remote namespace scripted
// to the Stage 2 host signatures in lib/card.js. No browser needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { cardDescriptors } from '../lib/card.js';

const SOURCE = readFileSync(new URL('../client-src/client.js', import.meta.url), 'utf8');
const FOUND_PATH = '/opt/homebrew/lib/node_modules/@alibaba-group/ocr-darwin-arm64/bin/opencodereview';
const SECRET = ['sk', 'test', 'secret', '12345'].join('-');

function loadFactory() {
  let captured;
  const window = { __ModuleLoader__: { load(c) { captured = c; } } };
  const context = vm.createContext({ window, console });
  vm.runInContext(SOURCE, context, { filename: 'client-src/client.js' });
  assert.equal(captured.id, 'dsh-open-code-review');
  return captured.factory;
}

function flatten(list, out = []) {
  for (const item of list) {
    if (Array.isArray(item)) flatten(item, out);
    else out.push(item);
  }
  return out;
}

// Minimal React stand-in: hook slots by index, effects run once after
// the first render, setState re-renders synchronously.
function makeRenderer() {
  const hooks = [];
  let pendingEffects = [];
  let hookIndex = 0;
  let rendering = false;
  let renderFn = null;
  let tree = null;

  function expand(node) {
    if (node === null || node === undefined || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(expand);
    if (typeof node.type === 'function') {
      const props = { ...node.props, children: node.children };
      return expand(node.type(props));
    }
    return { type: node.type, props: node.props || {}, children: (node.children || []).map(expand) };
  }

  function drainEffects() {
    while (pendingEffects.length > 0) {
      const fns = pendingEffects;
      pendingEffects = [];
      for (const fn of fns) fn();
    }
  }

  function rerender() {
    if (!renderFn || rendering) return;
    rendering = true;
    hookIndex = 0;
    try {
      tree = expand(renderFn({}));
    } finally {
      rendering = false;
    }
    drainEffects();
  }

  const api = {
    createElement(type, props, ...children) {
      return { type, props: props || {}, children: flatten(children) };
    },
    useState(initial) {
      const index = hookIndex++;
      if (!(index in hooks)) hooks[index] = { value: typeof initial === 'function' ? initial() : initial };
      const slot = hooks[index];
      return [slot.value, next => {
        slot.value = typeof next === 'function' ? next(slot.value) : next;
        rerender();
      }];
    },
    useRef(initial) {
      const index = hookIndex++;
      if (!(index in hooks)) hooks[index] = { current: initial };
      return hooks[index];
    },
    useEffect(fn) {
      const index = hookIndex++;
      if (!(index in hooks)) {
        hooks[index] = { ran: true };
        pendingEffects.push(fn);
      }
    },
    useCallback(fn) { return fn; },
    useMemo(fn) { return fn(); },
  };

  return {
    api,
    mount(fn) { renderFn = fn; rerender(); },
    tree: () => tree,
  };
}

function textOf(node) {
  if (node === null || node === undefined) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  return (node.children || []).map(textOf).join(' ');
}

function findAll(node, type, out = []) {
  if (node === null || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, type, out);
    return out;
  }
  if (node.type === type) out.push(node);
  for (const child of node.children || []) findAll(child, type, out);
  return out;
}

function buttonByText(tree, text) {
  return findAll(tree, 'button').find(b => textOf(b).includes(text));
}

async function flush() {
  for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0));
}

function normalize(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function trackedNamespace(impl) {
  const calls = [];
  const ns = {};
  for (const method of Object.keys(impl)) {
    ns[method] = async request => {
      calls.push({ method, request: normalize(request) });
      return impl[method](request);
    };
  }
  return { ns, calls };
}

function foundImpl(overrides = {}) {
  return {
    probe: async () => ({
      candidates: [{ path: FOUND_PATH, version: 'v1.15.2', channel: 'npm', realpath: FOUND_PATH }],
      diagnostics: [],
      current: { ocrPath: '', enableManagedReview: false },
    }),
    providerStatus: async () => ({
      configured: true,
      provider: 'deepseek',
      model: 'deepseek-chat',
      configPath: '/home/secretuser/.opencodereview/config.json',
      detail: 'OCR provider deepseek is configured. ' + SECRET + ' should never be rendered',
    }),
    validate: async () => ({ ok: true, version: 'v2.0.0' }),
    llmTest: async () => ({ ok: true, detail: 'connected to provider' }),
    apply: async () => ({ ok: true, revision: 4, reloadRequired: true, restartRequired: true }),
    disable: async () => ({ ok: true, revision: 5, reloadRequired: true, restartRequired: true }),
    ...overrides,
  };
}

async function mountCard({ impl = foundImpl(), lang = 'en', remotePresent = true, revision = 3, mountAlreadyMounted = false, snapshotManaged = true } = {}) {
  const { ns, calls } = trackedNamespace(impl);
  const mounts = [];
  let slotOpts;
  let slotComp;
  let registeredLocale;
  const fakeRemote = {
    async $mount(contribution) {
      mounts.push(normalize(contribution));
      if (mountAlreadyMounted) throw new Error('client api: direct method openCodeReview/probe is already mounted');
      return async () => {};
    },
  };
  const ctx = {
    effect(fn) {
      const dispose = fn();
      return () => { if (typeof dispose === 'function') dispose(); };
    },
    slots: {
      inject(name, fn) {
        assert.equal(name, 'plugins.bundle.config');
        fn();
        return () => {};
      },
      register(opts, comp) {
        slotOpts = opts;
        slotComp = comp;
        return () => {};
      },
    },
    locale: {
      register(nsName, dict) {
        registeredLocale = { ns: nsName, dict };
        return () => {};
      },
      bind() {
        return key => registeredLocale.dict[lang]?.[key] ?? registeredLocale.dict.en[key] ?? key;
      },
    },
    configForms: {
      get(nsName) {
        assert.equal(nsName, 'open-code-review');
        return { snapshot: { status: 'ready', value: { enableManagedReview: snapshotManaged }, revision, writable: true } };
      },
    },
    get(name, fallback) {
      if (name === 'remote') return remotePresent ? fakeRemote : fallback;
      if (name === 'remote:openCodeReview') return ns;
      return fallback;
    },
  };
  const factory = loadFactory();
  const renderer = makeRenderer();
  const plugin = factory(name => {
    assert.equal(name, 'react');
    return renderer.api;
  });
  plugin.apply(ctx);
  renderer.mount(slotComp);
  await flush();
  return { renderer, calls, mounts, slotOpts, getLocale: () => registeredLocale, plugin };
}

test('client registers the bundle slot and mounts descriptors identical to the host contract', async () => {
  const { slotOpts, mounts, plugin } = await mountCard();
  assert.deepEqual(normalize(plugin.inject), ['slots', 'configForms', 'locale']);
  assert.equal(slotOpts.name, 'plugins.bundle.config');
  assert.equal(slotOpts.key, 'dsh-open-code-review');
  // The slot entry inject must NOT be the Cordis service-name array: the
  // renderer calls entry.inject(...) as a props factory when present.
  assert.equal(slotOpts.inject, undefined);
  assert.equal(mounts.length, 1);
  assert.equal(mounts[0].package, 'dsh-open-code-review');
  assert.deepEqual(mounts[0].descriptors, normalize(cardDescriptors()));
});

test('found state shows path, version and provider names only — home path and secrets never render', async () => {
  const { renderer, calls } = await mountCard();
  const text = textOf(renderer.tree());
  assert.ok(text.includes(FOUND_PATH), 'candidate path rendered');
  assert.ok(text.includes('v1.15.2'), 'version rendered');
  assert.ok(text.includes('deepseek'), 'provider name rendered');
  assert.ok(text.includes('deepseek-chat'), 'model name rendered');
  assert.ok(text.includes('.opencodereview/config.json'), 'config file shown redacted to last segments');
  assert.ok(!text.includes('secretuser'), 'home directory must not render');
  assert.ok(!text.includes(SECRET), 'secret-looking detail must not render');
  assert.deepEqual(calls.find(c => c.method === 'probe').request, {});
  assert.deepEqual(calls.find(c => c.method === 'providerStatus').request, {});
  for (const input of findAll(renderer.tree(), 'input')) {
    assert.equal(input.props.type, 'text');
  }
  assert.ok(!SOURCE.includes('api_key'), 'client source must not reference key fields');
  assert.ok(!SOURCE.includes('password'), 'client source must not contain credential inputs');
});

test('enabling requires explicit confirm with endpoint/billing/reload disclosure, then applies with revision', async () => {
  const { renderer, calls } = await mountCard();
  let text = textOf(renderer.tree());
  assert.ok(!text.includes('sent to the configured OCR endpoint'), 'disclosure hidden before confirm');
  const enable = buttonByText(renderer.tree(), 'Enable managed review');
  assert.ok(enable, 'enable button present');
  enable.props.onClick();
  await flush();
  text = textOf(renderer.tree());
  assert.ok(text.includes('sent to the configured OCR endpoint'), 'disclosure: endpoint');
  assert.ok(text.includes('billed separately'), 'disclosure: separate billing');
  assert.ok(text.includes('reload/restart DSH'), 'disclosure: takes effect after reload');
  assert.equal(calls.filter(c => c.method === 'apply').length, 0, 'apply must not run before confirm');
  buttonByText(renderer.tree(), 'Confirm and enable').props.onClick();
  await flush();
  const applyCalls = calls.filter(c => c.method === 'apply');
  assert.equal(applyCalls.length, 1);
  assert.deepEqual(applyCalls[0].request, { ocrPath: FOUND_PATH, revision: 3 });
  text = textOf(renderer.tree());
  assert.ok(text.includes('Reload/restart DSH to expose'), 'applied state shows restart-required notice');
});

test('disable sends only the revision (host preserves ocrPath) and lands in the disabled state', async () => {
  const impl = foundImpl({
    probe: async () => ({
      candidates: [{ path: FOUND_PATH, version: 'v1.15.2', channel: 'npm', realpath: FOUND_PATH }],
      diagnostics: [],
      current: { ocrPath: FOUND_PATH, enableManagedReview: true },
    }),
  });
  const { renderer, calls } = await mountCard({ impl });
  let text = textOf(renderer.tree());
  assert.ok(text.includes('Managed review is enabled'), 'already-enabled notice shown');
  buttonByText(renderer.tree(), 'Disable managed review').props.onClick();
  await flush();
  const disableCalls = calls.filter(c => c.method === 'disable');
  assert.equal(disableCalls.length, 1);
  assert.deepEqual(Object.keys(disableCalls[0].request), ['revision']);
  assert.deepEqual(disableCalls[0].request, { revision: 3 });
  text = textOf(renderer.tree());
  assert.ok(text.includes('Managed review is off'), 'disabled notice shown');
  assert.ok(text.includes(FOUND_PATH), 'kept path still displayed after disable');
});

test('not-found state: relative manual path rejected locally, absolute path validated via Remote', async () => {
  const impl = foundImpl({
    probe: async () => ({ candidates: [], diagnostics: ['nothing probed'], current: { ocrPath: '', enableManagedReview: false } }),
    providerStatus: async () => ({ configured: false, configPath: '/home/secretuser/.opencodereview/config.json', detail: 'none' }),
  });
  const { renderer, calls } = await mountCard({ impl });
  let text = textOf(renderer.tree());
  assert.ok(text.includes('No usable OCR binary found'));
  const input = findAll(renderer.tree(), 'input')[0];
  assert.ok(input, 'manual path input present in not-found state');
  input.props.onChange({ target: { value: 'relative/opencodereview' } });
  buttonByText(renderer.tree(), 'Test this path').props.onClick();
  await flush();
  text = textOf(renderer.tree());
  assert.ok(text.includes('Enter an absolute path'), 'relative path error shown');
  assert.equal(calls.filter(c => c.method === 'validate').length, 0, 'relative path must not reach Remote');
  textOf(renderer.tree()); // re-render after onChange
  findAll(renderer.tree(), 'input')[0].props.onChange({ target: { value: '/somewhere/opencodereview' } });
  buttonByText(renderer.tree(), 'Test this path').props.onClick();
  await flush();
  assert.deepEqual(calls.filter(c => c.method === 'validate').map(c => c.request), [{ path: '/somewhere/opencodereview' }]);
  text = textOf(renderer.tree());
  assert.ok(text.includes('OCR found'), 'validated path moves card to found state');
  assert.ok(text.includes('v2.0.0'), 'validated version shown');
});

test('LLM test button calls llmTest with the selected path and renders the detail', async () => {
  const { renderer, calls } = await mountCard();
  buttonByText(renderer.tree(), 'Test LLM connection').props.onClick();
  await flush();
  assert.deepEqual(calls.filter(c => c.method === 'llmTest').map(c => c.request), [{ path: FOUND_PATH }]);
  assert.ok(textOf(renderer.tree()).includes('connected to provider'));
});

test('missing remote service renders the error state with retry instead of throwing', async () => {
  const { renderer, calls } = await mountCard({ remotePresent: false });
  const text = textOf(renderer.tree());
  assert.ok(text.includes('Settings card unavailable'));
  assert.ok(text.includes('no web gateway'));
  assert.ok(buttonByText(renderer.tree(), 'Retry detection'), 'retry action offered');
  assert.equal(calls.length, 0);
});

test('wrapped RemoteResult probe envelopes are unwrapped', async () => {
  const impl = foundImpl({
    probe: async () => ({
      ok: true,
      value: {
        candidates: [{ path: FOUND_PATH, version: 'v9.9.9', channel: 'npm', realpath: FOUND_PATH }],
        diagnostics: [],
        current: { ocrPath: '', enableManagedReview: false },
      },
    }),
  });
  const { renderer } = await mountCard({ impl });
  const text = textOf(renderer.tree());
  assert.ok(text.includes('v9.9.9'));
});

test('zh locale renders Chinese copy from the registered dictionary', async () => {
  const { renderer, getLocale } = await mountCard({ lang: 'zh' });
  const text = textOf(renderer.tree());
  assert.ok(text.includes('托管模式'), 'Chinese title rendered');
  const registered = getLocale();
  assert.equal(registered.ns, 'dshOpenCodeReview');
  assert.ok(registered.dict.zh.title.includes('托管'));
  assert.ok(registered.dict.en.title.includes('managed mode'));
});

test('already-mounted mount error falls through to namespace lookup', async () => {
  const { calls } = await mountCard({ mountAlreadyMounted: true });
  assert.ok(calls.some(call => call.method === 'probe'), 'probe still runs after already-mounted mount');
});

test('collapsed by default: no probe and no OCR framing until the switch opens', async () => {
  const { renderer, calls } = await mountCard({ snapshotManaged: false });
  assert.equal(calls.filter(call => call.method === 'probe').length, 0, 'probe must not run while collapsed');
  const text = textOf(renderer.tree());
  assert.ok(text.includes('Managed review'), 'switch label shown');
  assert.ok(text.includes('no OCR setup needed'), 'delegate note shown');
  assert.ok(!text.includes(FOUND_PATH), 'candidate path hidden while collapsed');
  assert.ok(!text.includes('globally installed OCR binary'), 'OCR subtitle hidden while collapsed');
});

test('opening the switch runs detection and reveals the OCR section', async () => {
  const { renderer, calls } = await mountCard({ snapshotManaged: false });
  const sw = findAll(renderer.tree(), 'button').find(b => b.props.role === 'switch');
  assert.ok(sw, 'switch rendered');
  assert.equal(sw.props['aria-checked'], false);
  sw.props.onClick();
  await flush();
  assert.ok(calls.some(call => call.method === 'probe'), 'probe runs after opening the switch');
  const text = textOf(renderer.tree());
  assert.ok(text.includes(FOUND_PATH), 'candidate path shown after opening');
  const swAfter = findAll(renderer.tree(), 'button').find(b => b.props.role === 'switch');
  assert.equal(swAfter.props['aria-checked'], true);
});
