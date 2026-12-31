/**
 * dsh-open-code-review — browser half (web settings card).
 *
 * Hand-written client bundle in the runtime's lazy-CJS format: executing
 * the script only REGISTERS the factory; the factory body runs when the
 * module system materializes it. `require` resolves platform seed words
 * (react) only. The build step copies this source verbatim to
 * `client/client.js` (the shipped bundle).
 *
 * The card registers into the `plugins.bundle.config` slot (key = package
 * name) and talks to the host Remote service `openCodeReview`
 * (probe/validate/providerStatus/llmTest/apply/disable) fetched per read
 * via `ctx.get('remote', false)` + `$mount` — never by injecting `remote`
 * statically. All persistence happens host-side (settings service);
 * this UI has no credential inputs and never edits OCR config files.
 * Copy is bilingual (en/zh) through the host locale service, English by
 * default when locale is unavailable — mirroring lib/card.js, whose
 * host-side strings are English.
 */
window.__ModuleLoader__.load({
  id: 'dsh-open-code-review',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports

    var React = require('react')
    var h = React.createElement
    var useState = React.useState
    var useEffect = React.useEffect
    var useRef = React.useRef

    var NAME = 'dsh-open-code-review'
    var LOCALE_NS = 'dshOpenCodeReview'
    var SETTINGS_NS = 'open-code-review'
    var REMOTE_NS = 'openCodeReview'
    var REMOTE_SERVICE_KEY = 'remote:' + REMOTE_NS
    var REMOTE_METHODS = ['probe', 'validate', 'providerStatus', 'llmTest', 'apply', 'disable']

    /* ---------------------------------------------------------------- *
     * copy (en/zh; host locale picks, en is the fallback)
     * ---------------------------------------------------------------- */

    var en = {
      title: 'Open Code Review — managed mode',
      subtitle: 'Use your globally installed OCR binary with a separately configured OCR provider. Detection and provider status are read-only; this card never asks for API keys and never edits OCR config files.',
      manageSwitchLabel: 'Managed review',
      manageSwitchHint: 'Optional, off by default: delegate mode uses the host model — no OCR setup needed.',
      manageSwitchOn: 'On: select a globally installed OCR binary below, test it, then confirm to enable.',
      detect: 'Detect OCR',
      redetect: 'Detect again',
      detecting: 'Detecting OCR…',
      foundTitle: 'OCR found',
      pathLabel: 'Executable',
      versionLabel: 'Version',
      channelLabel: 'Install channel',
      realpathLabel: 'Resolved path',
      providerLabel: 'OCR provider',
      modelLabel: 'Model',
      configFileLabel: 'OCR config file',
      notConfigured: 'Not configured',
      keysNeverShown: 'API keys are never shown or edited here.',
      diagnosticsTitle: 'Detection notes',
      noCandidateTitle: 'No usable OCR binary found',
      noCandidateBody: 'Install OCR globally (for example: npm install -g @alibaba-group/open-code-review), make sure your OCR provider is configured, then detect again — or enter the absolute path of the native opencodereview executable below.',
      manualTitle: 'Enter the executable path manually',
      manualHint: 'Absolute path to the native opencodereview binary only (not the ocr .cmd/.ps1 shim or a JS launcher).',
      manualPlaceholder: '/usr/local/bin/opencodereview',
      testPath: 'Test this path',
      validating: 'Testing path…',
      pathEmpty: 'Enter a path first.',
      pathRelative: 'Enter an absolute path (starting with / or a drive letter like C:\\).',
      pathInvalidChar: 'The path contains an invalid character.',
      validateFailed: 'This path did not pass validation.',
      manualNotFound: 'No usable OCR binary at this path.',
      testLlm: 'Test LLM connection',
      testingLlm: 'Testing the OCR LLM connection…',
      testLlmNote: 'Makes a real model request to your configured OCR endpoint (separate billing).',
      llmOkPrefix: 'LLM test succeeded: ',
      llmFailedPrefix: 'LLM test failed: ',
      enable: 'Enable managed review',
      confirmEnable: 'Confirm and enable',
      cancel: 'Cancel',
      disclosureTitle: 'Before you enable managed review',
      disclosureBody: 'Enabling saves the OCR path above and turns on the managed review tools. When they run, your code will be sent to the configured OCR endpoint of your provider, billed separately by that provider (OCR model calls do not use your DSH credentials). This takes effect after you reload/restart DSH; delegate mode stays the default until then. You can disable managed review here at any time (the saved path is kept).',
      applying: 'Saving settings…',
      appliedRestart: 'Saved. Reload/restart DSH to expose the managed review tools and commands.',
      alreadyEnabled: 'Managed review is enabled in the plugin settings. If this was just changed, reload/restart DSH to expose the managed tools.',
      disable: 'Disable managed review',
      disabledNotice: 'Managed review is off. Delegate tools (ocr_health, ocr_preview, ocr_rules) remain available; the saved OCR path is kept for later.',
      keptPathLabel: 'Saved OCR path',
      errorTitle: 'Settings card unavailable',
      retry: 'Retry detection',
      remoteUnavailable: 'The host remote service is unavailable in this profile (no web gateway). Delegate mode is unaffected.',
      applyFailed: 'Could not save settings.',
      delegateNote: 'Default delegate mode uses the host model and needs no OCR API key. This card only detects a binary and saves plugin settings (ocrPath + enableManagedReview); it never writes API keys or ~/.opencodereview/config.json.',
      useCandidate: 'Use this',
      selected: 'Selected',
    }

    var zh = {
      title: 'Open Code Review — 托管模式',
      subtitle: '使用已全局安装的 OCR 二进制与单独配置的 OCR 提供商。检测与提供商状态只读；此卡片不要求填写 API 密钥，也不编辑 OCR 配置文件。',
      manageSwitchLabel: '托管审查',
      manageSwitchHint: '可选，默认关闭：委派模式使用宿主模型，无需配置 OCR。',
      manageSwitchOn: '已打开：在下方选择全局安装的 OCR 二进制，测试通过后确认启用。',
      detect: '检测 OCR',
      redetect: '重新检测',
      detecting: '正在检测 OCR…',
      foundTitle: '已找到 OCR',
      pathLabel: '可执行文件',
      versionLabel: '版本',
      channelLabel: '安装渠道',
      realpathLabel: '解析后路径',
      providerLabel: 'OCR 提供商',
      modelLabel: '模型',
      configFileLabel: 'OCR 配置文件',
      notConfigured: '未配置',
      keysNeverShown: '此处不显示、不编辑 API 密钥。',
      diagnosticsTitle: '检测说明',
      noCandidateTitle: '未找到可用的 OCR 二进制',
      noCandidateBody: '请全局安装 OCR（例如：npm install -g @alibaba-group/open-code-review），确认 OCR 提供商已配置后重新检测——或在下方手动填写原生 opencodereview 可执行文件的绝对路径。',
      manualTitle: '手动填写可执行文件路径',
      manualHint: '只能填写原生 opencodereview 二进制的绝对路径（不要填 ocr .cmd/.ps1 垫片或 JS 启动器）。',
      manualPlaceholder: '/usr/local/bin/opencodereview',
      testPath: '测试此路径',
      validating: '正在测试路径…',
      pathEmpty: '请先填写路径。',
      pathRelative: '请填写绝对路径（以 / 开头或带盘符，如 C:\\）。',
      pathInvalidChar: '路径包含非法字符。',
      validateFailed: '此路径未通过校验。',
      manualNotFound: '此路径上没有可用的 OCR 二进制。',
      testLlm: '测试 LLM 连接',
      testingLlm: '正在测试 OCR LLM 连接…',
      testLlmNote: '将向所配置的 OCR 端点发出真实模型请求（单独计费）。',
      llmOkPrefix: 'LLM 测试成功：',
      llmFailedPrefix: 'LLM 测试失败：',
      enable: '启用托管评审',
      confirmEnable: '确认并启用',
      cancel: '取消',
      disclosureTitle: '启用托管评审前请确认',
      disclosureBody: '启用后将保存上述 OCR 路径并打开托管评审工具。工具运行时，你的代码将被发送到所配置提供商的 OCR 端点，并由该提供商单独计费（OCR 模型调用不使用你的 DSH 凭据）。此设置在重新加载/重启 DSH 后生效；在此之前默认仍为委派模式。随时可在此禁用托管评审（已保存的路径会被保留）。',
      applying: '正在保存设置…',
      appliedRestart: '已保存。重新加载/重启 DSH 后将显示托管评审工具与命令。',
      alreadyEnabled: '插件设置中已启用托管评审。如果是刚刚更改的，请重新加载/重启 DSH 以显示托管工具。',
      disable: '禁用托管评审',
      disabledNotice: '托管评审已关闭。委派工具（ocr_health、ocr_preview、ocr_rules）仍可用；已保存的 OCR 路径会保留。',
      keptPathLabel: '已保存的 OCR 路径',
      errorTitle: '设置卡不可用',
      retry: '重试检测',
      remoteUnavailable: '当前配置文件中没有可用的主机远程服务（无 Web 网关）。委派模式不受影响。',
      applyFailed: '无法保存设置。',
      delegateNote: '默认委派模式使用宿主模型，不需要 OCR API 密钥。本卡片仅检测二进制并保存插件设置（ocrPath + enableManagedReview）；不写入 API 密钥，也不写入 ~/.opencodereview/config.json。',
      useCandidate: '使用此项',
      selected: '已选中',
    }

    function fallbackT(key) {
      return en[key] || key
    }

    /* ---------------------------------------------------------------- *
     * Remote client (host service `openCodeReview`, Stage 2 signatures)
     * probe({manualPath?})      -> {candidates, diagnostics, current}
     * validate({path})          -> {ok, version?, reason?}
     * providerStatus({})       -> {configured, provider?, model?, configPath, detail}
     * llmTest({path?})          -> {ok, detail}
     * apply({ocrPath, revision?}) -> {ok, revision?, reloadRequired, restartRequired, error?}
     * disable({revision?})      -> same shape, preserves ocrPath host-side
     * Descriptors mirror lib/card.js cardDescriptors() exactly.
     * ---------------------------------------------------------------- */

    var REQUEST_FIELDS = {
      probe: ['manualPath'],
      validate: ['path'],
      providerStatus: [],
      llmTest: ['path'],
      apply: ['ocrPath', 'revision'],
      disable: ['revision'],
    }

    // $mount contribution validation requires a strict codec per parameter
    // (it reads codec.mode); mirror of lib/card.js strictRequestCodec.
    function strictRequestCodec(typeSymbol, fields) {
      return {
        mode: 'strict',
        typeSymbol: typeSymbol,
        create: function () {
          return {
            parse: function (value) {
              if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('request must be an object')
              var keys = Object.keys(value)
              for (var i = 0; i < keys.length; i++) {
                if (fields.indexOf(keys[i]) < 0) throw new Error('unknown request field: ' + keys[i])
              }
              return value
            },
          }
        },
      }
    }

    function descriptor(method) {
      return {
        id: NAME + '#' + REMOTE_NS + '/' + method,
        service: REMOTE_NS,
        namespace: REMOTE_NS,
        method: method,
        invocation: { kind: 'direct' },
        parameters: [{
          name: 'request',
          wire: 'request',
          source: 'json',
          codec: strictRequestCodec(NAME + '#' + REMOTE_NS + '/' + method + '-request', REQUEST_FIELDS[method] || []),
        }],
        result: { mode: 'src-json' },
      }
    }

    var DESCRIPTORS = REMOTE_METHODS.map(descriptor)

    var mountPromise = null
    var cachedNs = null
    var mountCtx = null

    function clearMountCache() {
      mountPromise = null
      cachedNs = null
      mountCtx = null
    }

    function lookupNamespace(ctx) {
      // $mount registers the namespace under `remote:<namespace>`, not the
      // bare namespace name.
      try {
        var ns = ctx.get(REMOTE_SERVICE_KEY, false)
        if (ns) return ns
      } catch (e) { /* fall through to direct read */ }
      try {
        var direct = ctx[REMOTE_SERVICE_KEY]
        if (direct) return direct
      } catch (e) { /* uninjected property reads throw in cordis */ }
      return undefined
    }

    async function ensureMounted(ctx, t) {
      if (cachedNs && mountCtx === ctx) return cachedNs
      if (mountPromise && mountCtx === ctx) return mountPromise
      mountCtx = ctx
      mountPromise = (async function () {
        var remote
        try {
          remote = ctx.get('remote', false)
        } catch (e) {
          remote = undefined
        }
        if (!remote || typeof remote.$mount !== 'function') {
          throw new Error(t('remoteUnavailable'))
        }
        try {
          await remote.$mount({ package: NAME, descriptors: DESCRIPTORS })
        } catch (e) {
          // A previous mount in this fiber already registered the methods
          // (e.g. an earlier lookup failed after mounting): fall through to
          // the namespace lookup instead of failing every retry.
          if (!/already mounted/.test(String(e && e.message || e))) throw e
        }
        var ns = lookupNamespace(ctx)
        if (!ns) throw new Error(t('remoteUnavailable'))
        cachedNs = ns
        return ns
      })()
      try {
        return await mountPromise
      } catch (e) {
        clearMountCache()
        throw e
      }
    }

    // Unwrap the gateway RemoteResult envelope ({ok:true,value} /
    // {ok:false,error:{code,message}}) while passing business results
    // through untouched (apply/validate/llmTest carry their own `ok`).
    function unwrap(result) {
      if (result && typeof result === 'object') {
        if (result.ok === true && 'value' in result) return result.value
        if (result.ok === false && result.error && typeof result.error === 'object') {
          throw new Error(result.error.message || String(result.error.code || 'remote call failed'))
        }
      }
      return result
    }

    async function callRemote(ctx, t, method, request) {
      var ns = await ensureMounted(ctx, t)
      var fn = ns[method]
      if (typeof fn !== 'function') {
        clearMountCache()
        throw new Error(t('remoteUnavailable'))
      }
      var result
      try {
        result = await fn(request)
      } catch (e) {
        clearMountCache()
        throw e
      }
      return unwrap(result)
    }

    /* ---------------------------------------------------------------- *
     * pure helpers (also exercised headlessly by test/client.test.js)
     * ---------------------------------------------------------------- */

    // Show only the last two path segments of the OCR config file, so
    // the user's home directory is never rendered in the card.
    function redactConfigPath(configPath) {
      if (!configPath || typeof configPath !== 'string') return ''
      var parts = configPath.split(/[\\/]+/).filter(Boolean)
      if (parts.length <= 2) return parts.join('/')
      return parts.slice(-2).join('/')
    }

    // Immediate UX check only; the host `validate`/`apply` re-validates
    // strictly (absolute, native basename, regular executable file).
    // Returns a copy key or null.
    function basicPathErrorKey(path) {
      if (!path) return 'pathEmpty'
      if (path.indexOf('\u0000') >= 0) return 'pathInvalidChar'
      if (!/^(?:[a-zA-Z]:[\\/]|\\\\|\/)/.test(path)) return 'pathRelative'
      return null
    }

    // Settings revision for optimistic-concurrency writes, read from
    // the config form snapshot when the host provides one.
    function readRevision(ctx) {
      try {
        if (!ctx || !ctx.configForms || typeof ctx.configForms.get !== 'function') return undefined
        var form = ctx.configForms.get(SETTINGS_NS)
        if (!form) return undefined
        var snap = form.snapshot
        if (!snap && typeof form.getSnapshot === 'function') snap = form.getSnapshot()
        if (!snap && form && typeof form === 'object') snap = form
        var revision = snap && snap.revision
        if (typeof revision === 'number' && revision >= 0 && Math.floor(revision) === revision) return revision
        if (typeof revision === 'string' && revision.length > 0) return revision
        return undefined
      } catch (e) {
        return undefined
      }
    }

    // Whether the saved config already enables managed review, read from
    // the config-form snapshot without a remote call. Drives whether the
    // OCR section starts expanded.
    function readSnapshotManaged(ctx) {
      try {
        if (!ctx || !ctx.configForms || typeof ctx.configForms.get !== 'function') return false
        var form = ctx.configForms.get(SETTINGS_NS)
        if (!form) return false
        var snap = form.snapshot
        if (!snap && typeof form.getSnapshot === 'function') snap = form.getSnapshot()
        if (!snap && form && typeof form === 'object') snap = form
        var value = snap && snap.value
        return !!(value && value.enableManagedReview === true)
      } catch (e) {
        return false
      }
    }

    var S = {
      card: { display: 'flex', flexDirection: 'column', gap: '12px', maxWidth: '640px' },
      title: { fontSize: '15px', fontWeight: 600 },
      muted: { opacity: 0.75, fontSize: '12px' },
      box: { border: '1px solid', borderRadius: '6px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '6px' },
      row: { display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' },
      label: { fontWeight: 600, marginRight: '6px' },
      code: { fontFamily: 'monospace', wordBreak: 'break-all' },
      input: { flex: '1 1 280px', padding: '6px 8px' },
      alert: { border: '1px solid', borderRadius: '6px', padding: '10px 12px' },
      small: { fontSize: '12px' },
      switchRow: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
      switchOff: { width: '38px', height: '22px', borderRadius: '999px', border: '1px solid', padding: '2px', display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-start', cursor: 'pointer', flex: 'none' },
      switchOn: { width: '38px', height: '22px', borderRadius: '999px', border: '1px solid', padding: '2px', display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', cursor: 'pointer', flex: 'none' },
      knob: { width: '14px', height: '14px', borderRadius: '50%', background: 'currentColor', display: 'inline-block', flex: 'none' },
    }

    /* ---------------------------------------------------------------- *
     * card component
     * phases: idle | detecting | found | not-found | testing |
     *         applying | applied | disabled | error
     * ---------------------------------------------------------------- */

    function Card(props) {
      var t = (props && typeof props.t === 'function') ? props.t : fallbackT
      var ctx = props && props.ctx

      var phaseState = useState('idle')
      var phase = phaseState[0]
      var setPhase = phaseState[1]
      var candidatesState = useState([])
      var candidates = candidatesState[0]
      var setCandidates = candidatesState[1]
      var candidateState = useState(null)
      var candidate = candidateState[0]
      var setCandidate = candidateState[1]
      var providerState = useState(null)
      var provider = providerState[0]
      var setProvider = providerState[1]
      var diagnosticsState = useState([])
      var diagnostics = diagnosticsState[0]
      var setDiagnostics = diagnosticsState[1]
      var currentState = useState(null)
      var current = currentState[0]
      var setCurrent = currentState[1]
      var manualPathState = useState('')
      var manualPath = manualPathState[0]
      var setManualPath = manualPathState[1]
      var manualErrorState = useState(null)
      var manualError = manualErrorState[0]
      var setManualError = manualErrorState[1]
      var validatingState = useState(false)
      var validating = validatingState[0]
      var setValidating = validatingState[1]
      var confirmState = useState(false)
      var confirmOpen = confirmState[0]
      var setConfirmOpen = confirmState[1]
      var showManualState = useState(false)
      var showManual = showManualState[0]
      var setShowManual = showManualState[1]
      var llmState = useState(null)
      var llmText = llmState[0]
      var setLlmText = llmState[1]
      var llmOkState = useState(true)
      var llmOk = llmOkState[0]
      var setLlmOk = llmOkState[1]
      var applyErrorState = useState(null)
      var applyError = applyErrorState[0]
      var setApplyError = applyErrorState[1]
      var errorState = useState('')
      var errorMessage = errorState[0]
      var setErrorMessage = errorState[1]
      var expandedInitRef = useRef(null)
      if (expandedInitRef.current === null) expandedInitRef.current = readSnapshotManaged(ctx)
      var expandedState = useState(expandedInitRef.current)
      var expanded = expandedState[0]
      var setExpanded = expandedState[1]

      var revisionRef = useRef(undefined)
      var startedRef = useRef(false)
      if (revisionRef.current === undefined) {
        var initialRevision = readRevision(ctx)
        if (initialRevision !== undefined) revisionRef.current = initialRevision
      }

      function adoptRevision(revision) {
        if (revision === undefined) return
        var current = revisionRef.current
        if (typeof current === 'number' && typeof revision === 'number') {
          // A stale config-form snapshot must not rewind a newer revision
          // returned by a successful write.
          if (revision >= current) revisionRef.current = revision
          return
        }
        revisionRef.current = revision
      }

      function refreshRevision() {
        adoptRevision(readRevision(ctx))
      }

      function revisionRequest(extra) {
        var request = extra || {}
        if (revisionRef.current !== undefined) request.revision = revisionRef.current
        return request
      }

      function showError(error) {
        setErrorMessage(error && error.message ? error.message : String(error))
        setPhase('error')
      }

      async function runDetect(manual) {
        setPhase('detecting')
        setConfirmOpen(false)
        setApplyError(null)
        setLlmText(null)
        if (!manual) setManualError(null)
        try {
          var probed = await callRemote(ctx, t, 'probe', manual ? { manualPath: manual } : {})
          setCurrent(probed && probed.current ? probed.current : null)
          if (probed && probed.current && probed.current.enableManagedReview) setExpanded(true)
          var notes = (probed && Array.isArray(probed.diagnostics)) ? probed.diagnostics : []
          setDiagnostics(notes)
          var found = (probed && Array.isArray(probed.candidates)) ? probed.candidates : []
          if (probed && probed.revision !== undefined) adoptRevision(probed.revision)
          else refreshRevision()
          var status = null
          try {
            status = await callRemote(ctx, t, 'providerStatus', {})
          } catch (e) {
            status = { configured: false, configPath: '', detail: '' }
          }
          setProvider(status)
          if (found.length > 0) {
            setCandidates(found)
            setCandidate(found[0])
            setShowManual(false)
            setPhase('found')
          } else {
            setCandidates([])
            setCandidate(null)
            setPhase('not-found')
            if (manual) setManualError(notes[0] || t('manualNotFound'))
          }
        } catch (e) {
          showError(e)
        }
      }

      async function runValidate() {
        var value = (manualPath || '').trim()
        var key = basicPathErrorKey(value)
        if (key) {
          setManualError(t(key))
          return
        }
        setManualError(null)
        setValidating(true)
        try {
          var res = await callRemote(ctx, t, 'validate', { path: value })
          if (res && res.ok) {
            var made = { path: value, version: res.version || '', channel: '', realpath: value }
            setCandidates([made])
            setCandidate(made)
            setConfirmOpen(false)
            setShowManual(false)
            setPhase('found')
          } else {
            setManualError((res && res.reason) || t('validateFailed'))
          }
        } catch (e) {
          setManualError(e && e.message ? e.message : String(e))
        } finally {
          setValidating(false)
        }
      }

      async function runLlmTest() {
        if (!candidate) return
        setPhase('testing')
        setLlmText(null)
        try {
          var res = await callRemote(ctx, t, 'llmTest', { path: candidate.path })
          setLlmOk(!!(res && res.ok))
          setLlmText((res && res.detail) || (res && res.ok ? t('llmOkPrefix').trim() : t('llmFailedPrefix').trim()))
        } catch (e) {
          setLlmOk(false)
          setLlmText(e && e.message ? e.message : String(e))
        }
        setPhase('found')
      }

      async function runApply() {
        if (!candidate) return
        setPhase('applying')
        setApplyError(null)
        try {
          var res = await callRemote(ctx, t, 'apply', revisionRequest({ ocrPath: candidate.path }))
          if (res && res.ok) {
            adoptRevision(res.revision)
            setCurrent({ ocrPath: candidate.path, enableManagedReview: true })
            setConfirmOpen(false)
            setPhase('applied')
          } else {
            setApplyError((res && res.error) || t('applyFailed'))
            refreshRevision()
            setPhase('found')
          }
        } catch (e) {
          showError(e)
        }
      }

      async function runDisable() {
        setPhase('applying')
        setApplyError(null)
        try {
          var res = await callRemote(ctx, t, 'disable', revisionRequest({}))
          if (res && res.ok) {
            adoptRevision(res.revision)
            setCurrent(function (prev) {
              return { ocrPath: (prev && prev.ocrPath) || '', enableManagedReview: false }
            })
            setConfirmOpen(false)
            setPhase('disabled')
          } else {
            setApplyError((res && res.error) || t('applyFailed'))
            refreshRevision()
            setPhase(candidate ? 'found' : (phase === 'not-found' ? 'not-found' : 'idle'))
          }
        } catch (e) {
          showError(e)
        }
      }

      useEffect(function () {
        if (startedRef.current) return
        startedRef.current = true
        // Collapsed by default: detection (and its OCR-first framing) only
        // runs after the user opens the managed-review switch, or when
        // managed review is already enabled in the saved config.
        if (expanded) runDetect(undefined)
      }, [])

      var busy = phase === 'detecting' || phase === 'applying' || phase === 'testing' || validating
      var managedOn = !!(current && current.enableManagedReview)
      var showCandidateBox = !!candidate && (phase === 'found' || phase === 'testing' || phase === 'applying' || phase === 'applied')

      function button(text, onClick, disabled) {
        return h('button', { type: 'button', onClick: onClick, disabled: !!disabled }, text)
      }

      function toggleManaged() {
        if (busy) return
        if (managedOn) {
          runDisable()
          return
        }
        if (expanded) {
          setExpanded(false)
          return
        }
        setExpanded(true)
        runDetect(undefined)
      }

      function renderManagedSwitch() {
        var on = !!(managedOn || expanded)
        return h(
          'div',
          { key: 'managed-switch', style: S.switchRow },
          h('button', {
            type: 'button',
            role: 'switch',
            'aria-checked': on,
            'aria-label': t('manageSwitchLabel'),
            disabled: !!busy,
            style: on ? S.switchOn : S.switchOff,
            onClick: toggleManaged,
          }, h('span', { style: S.knob })),
          h('strong', null, t('manageSwitchLabel')),
          h('span', { style: S.muted }, on ? t('manageSwitchOn') : t('manageSwitchHint')),
        )
      }

      function renderDiagnostics() {
        if (!diagnostics || diagnostics.length === 0) return null
        return h(
          'div',
          { style: S.box },
          h('strong', null, t('diagnosticsTitle')),
          h('ul', null, diagnostics.map(function (note, index) {
            return h('li', { key: index }, String(note))
          })),
        )
      }

      function renderManualForm() {
        var children = [
          h('strong', { key: 'm-title' }, t('manualTitle')),
          h('div', { key: 'm-hint', style: S.muted }, t('manualHint')),
          h(
            'div',
            { key: 'm-row', style: S.row },
            h('input', {
              key: 'm-input',
              type: 'text',
              value: manualPath,
              placeholder: t('manualPlaceholder'),
              'aria-label': t('manualTitle'),
              style: S.input,
              onChange: function (event) {
                setManualPath(event && event.target ? event.target.value : '')
              },
            }),
            button(validating ? t('validating') : t('testPath'), runValidate, busy),
          ),
        ]
        if (manualError) {
          children.push(h('div', { key: 'm-error', role: 'alert' }, manualError))
        }
        return h('div', { style: S.box }, children)
      }

      function renderProviderBox() {
        if (!provider) return null
        var rows = []
        if (provider.configured) {
          rows.push(h('div', { key: 'p-provider' }, h('span', { style: S.label }, t('providerLabel') + ':'), provider.provider || ''))
          if (provider.model) {
            rows.push(h('div', { key: 'p-model' }, h('span', { style: S.label }, t('modelLabel') + ':'), provider.model))
          }
        } else {
          rows.push(h('div', { key: 'p-none' }, h('span', { style: S.label }, t('providerLabel') + ':'), t('notConfigured')))
        }
        var shownConfig = redactConfigPath(provider.configPath)
        if (shownConfig) {
          rows.push(h('div', { key: 'p-config' }, h('span', { style: S.label }, t('configFileLabel') + ':'), shownConfig))
        }
        rows.push(h('div', { key: 'p-keys', style: S.muted }, t('keysNeverShown')))
        return h('div', { style: S.box }, rows)
      }

      function renderCandidateBox() {
        if (!candidate) return null
        var rows = [
          h('strong', { key: 'c-title' }, t('foundTitle')),
          h('div', { key: 'c-path' }, h('span', { style: S.label }, t('pathLabel') + ':'), h('code', { style: S.code }, candidate.path)),
        ]
        if (candidate.version) {
          rows.push(h('div', { key: 'c-version' }, h('span', { style: S.label }, t('versionLabel') + ':'), candidate.version))
        }
        if (candidate.channel) {
          rows.push(h('div', { key: 'c-channel' }, h('span', { style: S.label }, t('channelLabel') + ':'), candidate.channel))
        }
        if (candidate.realpath && candidate.realpath !== candidate.path) {
          rows.push(h('div', { key: 'c-real' }, h('span', { style: S.label }, t('realpathLabel') + ':'), h('code', { style: S.code }, candidate.realpath)))
        }
        if (candidates && candidates.length > 1) {
          rows.push(h(
            'div',
            { key: 'c-list', style: S.row },
            candidates.map(function (item, index) {
              var selected = candidate && item.path === candidate.path
              return button(
                (selected ? t('selected') + ': ' : t('useCandidate') + ': ') + item.path,
                (function (picked) {
                  return function () {
                    setCandidate(picked)
                    setConfirmOpen(false)
                  }
                })(item),
                busy,
              )
            }),
          ))
        }
        return h('div', { style: S.box }, rows)
      }

      function renderConfirm() {
        if (!confirmOpen || phase !== 'found' || !candidate) return null
        return h(
          'div',
          { style: S.alert, role: 'alert' },
          h('strong', null, t('disclosureTitle')),
          h('p', null, t('disclosureBody')),
          h(
            'div',
            { style: S.row },
            button(t('confirmEnable'), runApply, busy),
            button(t('cancel'), function () { setConfirmOpen(false) }, busy),
          ),
        )
      }

      function renderActions() {
        var actions = []
        actions.push(button(phase === 'not-found' ? t('detect') : t('redetect'), function () { runDetect(undefined) }, busy))
        if (showCandidateBox && phase !== 'applied') {
          actions.push(button(t('testLlm'), runLlmTest, busy))
        }
        if (phase === 'found' && candidate && !managedOn && !confirmOpen) {
          actions.push(button(t('enable'), function () { setConfirmOpen(true); setApplyError(null) }, busy))
        }
        if (managedOn) {
          actions.push(button(t('disable'), runDisable, busy))
        }
        if (phase === 'found' && !showManual) {
          actions.push(button(t('manualTitle'), function () { setShowManual(true) }, busy))
        }
        return h('div', { style: S.row }, actions)
      }

      var showOcrSection = !!(expanded || managedOn)
      var sections = [
        h('div', { key: 'head' },
          h('div', { style: S.title }, t('title')),
          showOcrSection ? h('div', { style: S.muted }, t('subtitle')) : null,
        ),
      ]
      sections.push(renderManagedSwitch())
      if (!showOcrSection) {
        sections.push(h('div', { key: 'collapsed-note', style: S.muted }, t('delegateNote')))
        return h('div', { style: S.card }, sections)
      }

      if (phase === 'applied') {
        sections.push(h('div', { key: 'applied', style: S.alert, role: 'status' }, t('appliedRestart')))
      } else if (phase === 'disabled') {
        var disabledRows = [h('div', { key: 'd-notice' }, t('disabledNotice'))]
        if (current && current.ocrPath) {
          disabledRows.push(h('div', { key: 'd-path' }, h('span', { style: S.label }, t('keptPathLabel') + ':'), h('code', { style: S.code }, current.ocrPath)))
        }
        sections.push(h('div', { key: 'disabled', style: S.box }, disabledRows))
      } else if (phase === 'found' && managedOn) {
        sections.push(h('div', { key: 'enabled', style: S.alert, role: 'status' }, t('alreadyEnabled')))
      }

      if (phase === 'error') {
        sections.push(h(
          'div',
          { key: 'error', style: S.alert, role: 'alert' },
          h('strong', null, t('errorTitle')),
          h('div', null, errorMessage),
          h('div', { style: S.row }, button(t('retry'), function () { runDetect(undefined) }, busy)),
        ))
      } else if (phase === 'detecting') {
        sections.push(h('div', { key: 'detecting', role: 'status' }, t('detecting')))
      } else if (phase === 'testing') {
        sections.push(h('div', { key: 'testing', role: 'status' }, t('testingLlm')))
      } else if (phase === 'applying') {
        sections.push(h('div', { key: 'applying', role: 'status' }, t('applying')))
      }

      if (showCandidateBox) {
        sections.push(h('div', { key: 'candidate' }, renderCandidateBox()))
        sections.push(h('div', { key: 'provider' }, renderProviderBox()))
        if (phase === 'found' || phase === 'applied') {
          sections.push(h('div', { key: 'llm-note', style: S.muted }, t('testLlmNote')))
        }
        if (llmText) {
          sections.push(h(
            'div',
            { key: 'llm', style: S.box, role: 'status' },
            (llmOk ? t('llmOkPrefix') : t('llmFailedPrefix')) + llmText,
          ))
        }
      }

      if (phase === 'not-found') {
        sections.push(h(
          'div',
          { key: 'notfound', style: S.box },
          h('strong', null, t('noCandidateTitle')),
          h('div', null, t('noCandidateBody')),
        ))
        if (provider) sections.push(h('div', { key: 'provider-nf' }, renderProviderBox()))
        sections.push(renderDiagnostics())
        sections.push(renderManualForm())
      } else {
        sections.push(renderDiagnostics())
      }

      if (phase === 'found' && showManual) {
        sections.push(renderManualForm())
      }

      if (applyError) {
        sections.push(h('div', { key: 'apply-error', style: S.alert, role: 'alert' }, applyError))
      }

      sections.push(renderConfirm())

      if (phase !== 'error') {
        sections.push(renderActions())
      }

      sections.push(h('div', { key: 'delegate-note', style: S.muted }, t('delegateNote')))

      return h('div', { style: S.card }, sections)
    }

    /* ---------------------------------------------------------------- *
     * plugin body
     * ---------------------------------------------------------------- */

    var inject = ['slots', 'configForms', 'locale']

    function apply(ctx) {
      ctx.effect(function () {
        var offLocale
        var t = fallbackT
        try {
          if (ctx.locale && typeof ctx.locale.register === 'function' && typeof ctx.locale.bind === 'function') {
            offLocale = ctx.locale.register(LOCALE_NS, { zh: zh, en: en })
            var bound = ctx.locale.bind(LOCALE_NS)
            if (typeof bound === 'function') t = bound
          }
        } catch (e) {
          t = fallbackT
        }
        var offSlot = ctx.slots.inject('plugins.bundle.config', function () {
          return ctx.slots.register(
            {
              name: 'plugins.bundle.config',
              key: NAME,
              // No `inject` field here: the renderer's entry inject must be a
              // props factory function when present. Our props (t, ctx) are
              // supplied by the component closure below instead.
            },
            function (props) {
              return h(Card, Object.assign({}, props, { t: t, ctx: ctx }))
            },
          )
        })
        return function () {
          if (offSlot) offSlot()
          if (offLocale) offLocale()
        }
      }, 'dsh-open-code-review: settings card')
    }

    exports.name = SETTINGS_NS
    exports.inject = inject
    exports.apply = apply

    return module.exports
  },
})
