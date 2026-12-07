window.__ModuleLoader__.load({
  id: 'dsh-proxy-settings',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Host loader entry id; also the settings namespace this page edits. */
    const ENTRY_ID = 'network-proxy'
    /** Dictionary namespace owned by this plugin. */
    const NS = 'network-proxy'
    /** Host route the page reads status and probe results from. */
    const STATUS_URL = '/network-proxy/status'
    /** Routing modes in display order. */
    const MODES = ['system', 'custom', 'direct']
    /** Plain string fields the page writes. */
    const TEXT_FIELDS = ['mode', 'proxyUrl', 'username', 'noProxy', 'probeUrl']
    /** Mode-specific dictionary keys. */
    const MODE_COPY = {
      system: { name: 'modeSystem', hint: 'modeSystemHint' },
      custom: { name: 'modeCustom', hint: 'modeCustomHint' },
      direct: { name: 'modeDirect', hint: 'modeDirectHint' },
    }

    const zh = {
      title: '网络代理',
      nav: '网络代理',
      desc: '为 Harness 的全部出站请求指定 HTTP 代理。保存后，AI 模型调用、网页搜索与抓取、MCP 连接以及新建的子进程都会使用这里配置的代理。',
      statusTitle: '运行状态',
      statusLoading: '读取中…',
      statusUnavailable: '无法读取 Host 状态：代理插件未运行，或页面与 Host 尚未连接。',
      badgeManaged: '已接管',
      badgeSystem: '跟随启动环境',
      badgeDirect: '强制直连',
      badgeError: '未生效',
      kvMode: '当前模式',
      kvEgress: '本进程出口',
      kvLlm: 'AI 请求',
      kvProbe: '测试目标',
      kvEnvFile: '启动配置文件',
      direct: '直连',
      viaProxy: '经代理',
      envFileAbsent: '未找到 .env',
      envFileUntouched: '未由本页管理',
      envFileManaged: '已由本页写入',
      test: '测试连接',
      testing: '测试中…',
      refresh: '刷新',
      testOk: '成功',
      testFailed: '失败',
      modeTitle: '代理模式',
      modeHint: '代理策略对整个 Harness 进程生效，并会传递给之后启动的子进程。',
      modeSystem: '跟随启动环境',
      modeSystemHint: '不修改 Harness 已有的代理设置',
      modeCustom: '自定义代理',
      modeCustomHint: '所有请求走下面填写的代理',
      modeDirect: '强制直连',
      modeDirectHint: '忽略启动环境里的代理变量',
      proxyTitle: '代理服务器',
      proxyUrl: '代理地址',
      proxyUrlHint: '支持 http:// 与 https://，也可以写成 user:pass@host:port。',
      proxyUrlPlaceholder: 'http://127.0.0.1:7890',
      proxyUrlInvalid: '请填写有效的 HTTP/S 代理地址',
      proxyUrlRequired: '自定义代理模式需要填写代理地址',
      username: '用户名（可选）',
      usernameHint: '仅当代理需要认证时填写；也可以直接写在代理地址里。',
      password: '密码（可选）',
      passwordPlaceholder: '未保存密码',
      passwordKeep: '已保存，留空保持不变',
      passwordClear: '清除已保存的密码',
      passwordWillClear: '保存后将删除密码。',
      noProxy: '不走代理的地址（可选）',
      noProxyHint: '用逗号或空格分隔，例如 example.com、*.internal:8080。本机地址始终直连。',
      persistTitle: '写入启动配置',
      persistEnv: '同时写入 .env',
      persistEnvHint: 'DSH NEXT 在启动时（插件加载之前）就读取 .env，因此勾选后下次启动无需等待插件接管即可生效。',
      persistEnvUnavailable: '当前运行时没有可写的 .env（DSH NEXT 才有）。',
      probeTitle: '连接测试',
      probeUrl: '测试地址',
      probeUrlHint: '保存后点击“测试连接”，Harness 会经当前代理向该地址发起一次请求。',
      probeUrlInvalid: '请填写有效的 HTTP/S 地址',
      save: '保存',
      saving: '保存中…',
      discard: '放弃更改',
      saved: '已保存',
      saveFailed: '部署没有接受这些值，请检查后重试。',
      readOnly: '当前部署的设置为只读。',
      formUnavailable: '代理插件当前未加载，暂时无法读取或保存配置。',
      formLoading: '正在读取配置…',
      admissionUnsupported: '当前 DSH 宿主不满足插件要求，代理策略未安装。',
      diagnostics: '诊断',
      runtimeNext: 'DSH NEXT',
      runtimeDesktop: 'DSH Desktop',
    }

    const en = {
      title: 'Network proxy',
      nav: 'Network proxy',
      desc: 'Route every outbound Harness request through an HTTP proxy. Once saved, AI model calls, web search and fetch, MCP connections and newly spawned subprocesses all use it.',
      statusTitle: 'Status',
      statusLoading: 'Reading…',
      statusUnavailable: 'Cannot read the host status: the proxy plugin is not running, or the page is not connected to the host.',
      badgeManaged: 'Active',
      badgeSystem: 'Launch environment',
      badgeDirect: 'Forced direct',
      badgeError: 'Not active',
      kvMode: 'Mode',
      kvEgress: 'Process egress',
      kvLlm: 'AI requests',
      kvProbe: 'Test target',
      kvEnvFile: 'Launch config file',
      direct: 'Direct',
      viaProxy: 'Via proxy',
      envFileAbsent: 'No .env found',
      envFileUntouched: 'Not managed here',
      envFileManaged: 'Written by this page',
      test: 'Test connection',
      testing: 'Testing…',
      refresh: 'Refresh',
      testOk: 'Succeeded',
      testFailed: 'Failed',
      modeTitle: 'Proxy mode',
      modeHint: 'The policy applies to the whole Harness process and is handed to subprocesses started afterwards.',
      modeSystem: 'Follow launch environment',
      modeSystemHint: 'Leave the existing Harness proxy settings untouched',
      modeCustom: 'Custom proxy',
      modeCustomHint: 'Send every request through the proxy below',
      modeDirect: 'Force direct',
      modeDirectHint: 'Ignore proxy variables from the launch environment',
      proxyTitle: 'Proxy server',
      proxyUrl: 'Proxy address',
      proxyUrlHint: 'Accepts http:// and https://, including user:pass@host:port.',
      proxyUrlPlaceholder: 'http://127.0.0.1:7890',
      proxyUrlInvalid: 'Enter a valid HTTP(S) proxy address',
      proxyUrlRequired: 'A custom proxy needs an address',
      username: 'User name (optional)',
      usernameHint: 'Only when the proxy requires authentication; credentials in the address also work.',
      password: 'Password (optional)',
      passwordPlaceholder: 'No saved password',
      passwordKeep: 'Saved — leave blank to keep it',
      passwordClear: 'Remove the saved password',
      passwordWillClear: 'The password is deleted when you save.',
      noProxy: 'Bypass list (optional)',
      noProxyHint: 'Comma- or space-separated, for example example.com or *.internal:8080. Loopback hosts always stay direct.',
      persistTitle: 'Launch configuration',
      persistEnv: 'Also write .env',
      persistEnvHint: 'DSH NEXT reads .env before any plugin loads, so with this on the next launch already routes through the proxy before this page takes over.',
      persistEnvUnavailable: 'This runtime has no writable .env; only DSH NEXT provides one.',
      probeTitle: 'Connection test',
      probeUrl: 'Test address',
      probeUrlHint: 'After saving, “Test connection” sends one request to this address through the active proxy.',
      probeUrlInvalid: 'Enter a valid HTTP(S) address',
      save: 'Save',
      saving: 'Saving…',
      discard: 'Discard changes',
      saved: 'Saved',
      saveFailed: 'The deployment did not accept these values; check them and try again.',
      readOnly: 'This deployment stores settings read-only.',
      formUnavailable: 'The proxy plugin is not loaded right now, so its configuration cannot be read or saved.',
      formLoading: 'Reading configuration…',
      admissionUnsupported: 'This DSH host does not meet the plugin requirements, so no proxy policy was installed.',
      diagnostics: 'Diagnostics',
      runtimeNext: 'DSH NEXT',
      runtimeDesktop: 'DSH Desktop',
    }

    const CSS = `
.npRoot { display: flex; flex-direction: column; padding: 8px 0 8px; }
.npHeader { padding: 8px 0 14px; }
.npTitle { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.npDesc { margin: 6px 0 0; max-width: 680px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.npNotice { margin: 0 0 14px; padding: 10px 12px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); }
.npNoticeBad { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.npCard { border: 0.5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); padding: 14px 16px; }
.npCardHead { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.npCardTitle { margin: 0; font-size: 13px; line-height: 20px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.npBadges { display: inline-flex; align-items: center; gap: 6px; flex: none; }
.npBadge { flex: none; display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 999px; font-size: 11px; font-weight: 500; line-height: 20px; }
.npBadgeOk { color: var(--dsw-alias-state-success-primary); background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent); }
.npBadgeIdle { color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); }
.npBadgeWarn { color: var(--dsw-alias-state-warn-primary); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent); }
.npBadgeBad { color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent); }
.npKv { display: grid; grid-template-columns: 116px minmax(0, 1fr); gap: 8px 12px; margin-top: 12px; font-size: 12px; line-height: 18px; }
.npKey { color: var(--dsw-alias-label-tertiary); }
.npVal { color: var(--dsw-alias-label-primary); overflow-wrap: anywhere; }
.npDim { color: var(--dsw-alias-label-tertiary); }
.npCardFoot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; }
.npProbe { margin-top: 10px; padding: 8px 10px; border-radius: var(--dsw-radius-sm); font-size: 12px; line-height: 18px; }
.npProbeOk { background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent); color: var(--dsw-alias-state-success-primary); }
.npProbeBad { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, transparent); color: var(--dsw-alias-state-error-primary); }
.npProbeRoute { display: block; margin-top: 2px; color: var(--dsw-alias-label-secondary); }
.npBlock { padding: 18px 0; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.npBlockTitle { margin: 0; font-size: 13px; line-height: 20px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.npBlockHint { margin: 4px 0 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.npModes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin-top: 12px; }
@media (max-width: 620px) { .npModes { grid-template-columns: 1fr; } }
.npMode { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 10px 12px; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-md); background: transparent; color: var(--dsw-alias-label-primary); font: inherit; text-align: left; cursor: pointer; }
.npModeOn { border-color: var(--dsw-alias-brand-primary); box-shadow: inset 0 0 0 1px var(--dsw-alias-brand-primary); }
.npMode:disabled { cursor: default; opacity: 0.5; }
.npMode:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 1px; }
.npModeName { font-size: 13px; line-height: 18px; font-weight: 500; }
.npModeDesc { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.npField { display: flex; flex-direction: column; gap: 6px; padding: 12px 0; }
.npField + .npField { border-top: 0.5px solid var(--dsw-alias-border-l1); }
.npRow { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0 16px; }
@media (max-width: 620px) { .npRow { grid-template-columns: 1fr; } }
.npLabel { font-size: 13px; line-height: 20px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.npToggleRow { display: flex; align-items: flex-start; gap: 10px; padding: 12px 0; }
.npToggleText { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.npInput { box-sizing: border-box; height: 34px; padding: 0 12px; border: 0.5px solid var(--dsw-alias-border-l4); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-3); font: inherit; font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-primary); }
.npInput::placeholder { color: var(--dsw-alias-label-dimmed); }
.npInput:focus-visible { outline: none; border-color: var(--dsw-alias-state-business-primary); }
.npInput:disabled { color: var(--dsw-alias-label-tertiary); }
.npInputBad { border-color: var(--dsw-alias-state-error-primary); }
.npSwitch { box-sizing: border-box; position: relative; flex: 0 0 auto; width: 36px; height: 20px; padding: 2px; border: 0; border-radius: 999px; background: var(--dsw-alias-border-l3); cursor: pointer; }
.npSwitch[aria-checked='true'] { background: var(--dsw-alias-brand-primary); }
.npSwitch:disabled { cursor: default; opacity: 0.5; }
.npSwitch:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
.npThumb { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-label-primary-foreground); transition: transform 120ms ease; }
.npSwitch[aria-checked='false'] .npThumb { background: var(--dsw-alias-switch-thumb); }
.npSwitch[aria-checked='true'] .npThumb { transform: translateX(16px); }
.npHint { margin: 0; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.npInline { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.npLink { border: none; background: none; padding: 0; font: inherit; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); text-decoration: underline; text-underline-offset: 2px; cursor: pointer; }
.npLink:hover { color: var(--dsw-alias-label-primary); }
.npFooter { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 18px 0 8px; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.npSave { appearance: none; border: 1px solid transparent; border-radius: var(--dsw-radius-md); padding: 5px 14px; font: inherit; font-size: 13px; line-height: 1.5; cursor: pointer; background: var(--dsw-alias-label-primary); color: var(--dsw-alias-bg-layer-3); }
.npSave:disabled { opacity: 0.4; cursor: default; }
.npSave:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 1px; }
.npGhost { border: none; background: transparent; border-radius: var(--dsw-radius-md); padding: 5px 10px; font: inherit; font-size: 13px; line-height: 1.5; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.npGhost:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.npGhost:disabled { opacity: 0.4; cursor: default; }
.npGhost:focus-visible { outline: var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 1px; }
.npSaved { font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-success-primary); }
.npError { font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-error-primary); overflow-wrap: anywhere; }
.npErrors { margin: 10px 0 0; padding: 0 0 0 16px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-state-warn-primary); }
`

    /** Minimal external store; slot components read it with useSyncExternalStore. */
    function createStore(initial) {
      let value = initial
      const listeners = new Set()
      return {
        getSnapshot() {
          return value
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
        set(next) {
          value = next
          for (const listener of [...listeners]) listener()
        },
      }
    }

    function messageOf(error) {
      if (error instanceof Error) return error.message
      return String(error)
    }

    function textOf(value, fallback) {
      return typeof value === 'string' ? value : fallback === undefined ? '' : fallback
    }

    /** Whether a value can be used as an HTTP(S) URL (bare host:port is accepted). */
    function looksLikeHttpUrl(value) {
      const text = value.trim()
      if (text === '') return false
      try {
        const url = new URL(text.includes('://') ? text : `http://${text}`)
        return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== ''
      } catch {
        return false
      }
    }

    /** Mode label for a mode id, tolerating unknown stored values. */
    function modeLabel(t, mode) {
      return MODE_COPY[mode] === undefined ? t('modeSystem') : t(MODE_COPY[mode].name)
    }

    function Field(props) {
      return h('div', { className: 'npField' },
        h('label', { className: 'npLabel', htmlFor: props.id }, props.label),
        props.children,
        props.hint !== undefined ? h('p', { className: 'npHint' }, props.hint) : null,
      )
    }

    function TextInput(props) {
      return h('input', {
        id: props.id,
        className: `npInput${props.invalid === true ? ' npInputBad' : ''}`,
        type: props.type === undefined ? 'text' : props.type,
        value: props.value,
        placeholder: props.placeholder,
        disabled: props.disabled === true,
        spellCheck: false,
        autoComplete: props.autoComplete === undefined ? 'off' : props.autoComplete,
        'aria-invalid': props.invalid === true ? 'true' : undefined,
        onChange: (event) => {
          props.onChange(event.target.value)
        },
      })
    }

    function Toggle(props) {
      return h('button', {
        type: 'button',
        role: 'switch',
        className: 'npSwitch',
        'aria-checked': props.checked === true ? 'true' : 'false',
        'aria-label': props.label,
        disabled: props.disabled === true,
        onClick: () => {
          props.onChange(props.checked !== true)
        },
      }, h('span', { className: 'npThumb' }))
    }

    function SectionIcon(props) {
      const size = typeof props.size === 'number' ? props.size : 16
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        'aria-hidden': true,
        focusable: false,
      },
      h('circle', { cx: 12, cy: 12, r: 8.5, stroke: 'currentColor', strokeWidth: 1.5 }),
      h('path', { d: 'M3.8 12h16.4M12 3.6c2.3 2.3 3.5 5.2 3.5 8.4s-1.2 6.1-3.5 8.4c-2.3-2.3-3.5-5.2-3.5-8.4S9.7 5.9 12 3.6Z', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }))
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'network-proxy: dictionaries')
      const t = ctx.locale.bind(NS)
      const form = ctx.configForms.get(ENTRY_ID)
      const status = createStore({ loading: true, data: null, error: null })
      let generation = 0

      const subscribeForm = (listener) => form.subscribe(listener)
      const getForm = () => form.getSnapshot()

      /** Read the host status route; `probe` also runs one request through the active policy. */
      async function loadStatus(probe) {
        const current = ++generation
        status.set({ ...status.getSnapshot(), loading: true, error: null })
        try {
          const response = await fetch(`${STATUS_URL}?probe=${probe ? '1' : '0'}`, {
            headers: { accept: 'application/json' },
            cache: 'no-store',
          })
          const type = response.headers.get('content-type') ?? ''
          if (!response.ok || !type.includes('application/json')) throw new Error(t('statusUnavailable'))
          const data = await response.json()
          if (current !== generation) return
          status.set({ loading: false, data, error: null })
        } catch (error) {
          if (current !== generation) return
          status.set({ loading: false, data: null, error: messageOf(error) })
        }
      }

      function NetworkProxyPage() {
        const formState = React.useSyncExternalStore(subscribeForm, getForm)
        const statusState = React.useSyncExternalStore(status.subscribe, status.getSnapshot)
        const host = formState.status === 'ready' && formState.value !== null && typeof formState.value === 'object' ? formState.value : {}
        const [draft, setDraft] = React.useState(null)
        const [password, setPassword] = React.useState('')
        const [clearPassword, setClearPassword] = React.useState(false)
        const [saving, setSaving] = React.useState(false)
        const [saveError, setSaveError] = React.useState(null)
        const [saved, setSaved] = React.useState(false)

        React.useEffect(() => {
          void loadStatus(false)
        }, [])

        React.useEffect(() => {
          if (!saved) return undefined
          const timer = setTimeout(() => setSaved(false), 2600)
          return () => clearTimeout(timer)
        }, [saved])

        const current = draft ?? host
        const mode = MODES.includes(textOf(current.mode)) ? textOf(current.mode) : 'system'
        const proxyUrl = textOf(current.proxyUrl)
        const username = textOf(current.username)
        const noProxy = textOf(current.noProxy)
        const probeUrl = textOf(current.probeUrl, 'https://api.deepseek.com')
        const persistEnv = current.persistEnv === true
        const data = statusState.data
        // A host that failed admission reports a reduced payload: no policy is
        // installed, so the page explains that instead of offering a save that
        // could never take effect.
        const admissionUnsupported = data !== null && data.admission === 'unsupported'
        const writable = formState.writable !== false && !admissionUnsupported
        const formLoading = formState.status === 'loading'
        const formUnavailable = formState.status === 'unavailable'
        const dirty = draft !== null || password !== '' || clearPassword
        const invalidProxyUrl = mode === 'custom' && proxyUrl.trim() !== '' && !looksLikeHttpUrl(proxyUrl)
        const invalidProbeUrl = probeUrl.trim() !== '' && !looksLikeHttpUrl(probeUrl)
        const hasSavedPassword = data !== null && data.configured !== undefined && data.configured.hasPassword === true
        const runtimeFlavor = data !== null && data.runtime !== undefined && data.runtime.flavor === 'next' ? 'next' : 'desktop'
        const envFilePath = data !== null && data.envFile !== undefined ? textOf(data.envFile.path) : ''

        function edit(field, value) {
          setDraft({ ...(draft ?? host), [field]: value })
          setSaveError(null)
        }

        function discard() {
          setDraft(null)
          setPassword('')
          setClearPassword(false)
          setSaveError(null)
        }

        /** Field edits worth persisting: set changed values, unset cleared optional ones. */
        function buildOps() {
          const base = host
          const next = draft ?? host
          const ops = []
          for (const field of TEXT_FIELDS) {
            const value = textOf(next[field])
            const stored = textOf(base[field])
            if (value === stored) continue
            if (value === '' && field !== 'mode' && field !== 'probeUrl' && stored !== '') {
              ops.push({ op: 'unset', path: [field] })
              continue
            }
            ops.push({ op: 'set', path: [field], value })
          }
          if ((next.persistEnv === true) !== (base.persistEnv === true)) {
            ops.push({ op: 'set', path: ['persistEnv'], value: next.persistEnv === true })
          }
          if (password !== '') ops.push({ op: 'set', path: ['password'], value: password })
          else if (clearPassword) ops.push({ op: 'unset', path: ['password'] })
          return ops
        }

        function validate(next) {
          if (next.mode === 'custom') {
            if (textOf(next.proxyUrl).trim() === '') return t('proxyUrlRequired')
            if (!looksLikeHttpUrl(textOf(next.proxyUrl))) return t('proxyUrlInvalid')
          }
          const target = textOf(next.probeUrl).trim()
          if (target !== '' && !looksLikeHttpUrl(target)) return t('probeUrlInvalid')
          return null
        }

        async function save() {
          const next = draft ?? host
          const failure = validate(next)
          if (failure !== null) {
            setSaveError(failure)
            return
          }
          const ops = buildOps()
          if (ops.length === 0) {
            discard()
            return
          }
          setSaving(true)
          setSaveError(null)
          try {
            const accepted = await form.mutate(ops)
            if (!accepted) {
              setSaveError(t('saveFailed'))
              return
            }
            setDraft(null)
            setPassword('')
            setClearPassword(false)
            setSaved(true)
            setTimeout(() => {
              void loadStatus(false)
            }, 400)
            setTimeout(() => {
              void loadStatus(false)
            }, 1400)
          } catch (error) {
            setSaveError(messageOf(error))
          } finally {
            setSaving(false)
          }
        }

        const probe = data !== null && data.probe !== undefined ? data.probe : null
        const managed = data !== null && data.managed === true
        const appliedMode = data !== null && typeof data.mode === 'string' ? data.mode : mode

        let badgeText = t('badgeSystem')
        let badgeClass = 'npBadge npBadgeIdle'
        if (statusState.loading) {
          badgeText = t('statusLoading')
        } else if (statusState.error !== null) {
          badgeText = t('badgeError')
          badgeClass = 'npBadge npBadgeBad'
        } else if (managed) {
          badgeText = t('badgeManaged')
          badgeClass = 'npBadge npBadgeOk'
        } else if (appliedMode === 'direct') {
          badgeText = t('badgeDirect')
          badgeClass = 'npBadge npBadgeWarn'
        } else if (appliedMode === 'custom') {
          badgeText = t('badgeError')
          badgeClass = 'npBadge npBadgeBad'
        }

        function kv(label, value, dim) {
          return [
            h('span', { className: 'npKey', key: `k-${label}` }, label),
            h('span', { className: `npVal${dim === true ? ' npDim' : ''}`, key: `v-${label}` }, value),
          ]
        }

        // `?? null`, not `?: null`: an unsupported host serves a reduced payload
        // with no `routes` at all, and `undefined` must fall into the same
        // placeholder branch as `null` instead of being dereferenced.
        const routeLlm = data?.routes?.llm ?? null
        const routeProbe = data?.routes?.probe ?? null

        const rows = []
        rows.push(...kv(t('kvMode'), modeLabel(t, appliedMode)))
        if (statusState.error !== null) {
          rows.push(...kv(t('kvEgress'), t('statusUnavailable'), true))
        } else {
          rows.push(...kv(t('kvEgress'),
            data !== null && typeof data.proxy === 'string' && data.proxy !== ''
              ? `${t('viaProxy')} ${data.proxy}`
              : t('direct'),
            !(data !== null && data.managed === true)))
        }
        rows.push(...kv(t('kvLlm'), routeLlm === null ? '—' : routeLlm.proxied ? `${t('viaProxy')} ${routeLlm.proxy}` : t('direct')))
        rows.push(...kv(t('kvProbe'), routeProbe === null ? '—' : routeProbe.proxied ? `${t('viaProxy')} ${routeProbe.proxy}` : t('direct')))
        // The launch snapshot is deliberately not shown: it is a historical
        // value that stays put whatever the mode is, so displaying it reads as
        // the live route. The Host still keeps it for restoring `system` mode.
        if (runtimeFlavor === 'next') {
          const envState = data === null || data.envFile === undefined ? null : data.envFile
          const label = envState === null || envState.exists !== true
            ? t('envFileAbsent')
            : envState.managed === true
              ? t('envFileManaged')
              : t('envFileUntouched')
          rows.push(...kv(t('kvEnvFile'), envFilePath === '' ? label : `${label} · ${envFilePath}`, envState === null || envState.exists !== true))
        }

        const modeButtons = MODES.map((value) => h('button', {
          key: value,
          type: 'button',
          role: 'radio',
          'aria-checked': mode === value ? 'true' : 'false',
          className: `npMode${mode === value ? ' npModeOn' : ''}`,
          disabled: !writable,
          onClick: () => edit('mode', value),
        },
        h('span', { className: 'npModeName' }, t(MODE_COPY[value].name)),
        h('span', { className: 'npModeDesc' }, t(MODE_COPY[value].hint))))

        return h('div', { className: 'npRoot' },
          h('style', null, CSS),
          h('header', { className: 'npHeader' },
            h('h2', { className: 'npTitle' }, t('title')),
            h('p', { className: 'npDesc' }, t('desc')),
          ),

          formUnavailable ? h('p', { className: 'npNotice' }, t('formUnavailable')) : null,
          formLoading ? h('p', { className: 'npNotice' }, t('formLoading')) : null,
          admissionUnsupported
            ? h('p', { className: 'npNotice npNoticeBad' }, data.error ?? t('admissionUnsupported'))
            : writable ? null : h('p', { className: 'npNotice' }, t('readOnly')),

          h('section', { className: 'npCard', 'aria-label': t('statusTitle') },
            h('div', { className: 'npCardHead' },
              h('h3', { className: 'npCardTitle' }, t('statusTitle')),
              h('span', { className: 'npBadges' },
                h('span', { className: 'npBadge npBadgeIdle' }, runtimeFlavor === 'next' ? t('runtimeNext') : t('runtimeDesktop')),
                h('span', { className: badgeClass }, badgeText),
              ),
            ),
            h('div', { className: 'npKv' }, rows),
            data !== null && Array.isArray(data.diagnostics) && data.diagnostics.length > 0
              ? h('ul', { className: 'npErrors' }, data.diagnostics.map((message, index) => h('li', { key: index }, message)))
              : null,
            data !== null && typeof data.error === 'string' && data.error !== ''
              ? h('p', { className: 'npError', style: { marginTop: '10px' } }, data.error)
              : null,
            probe !== null
              ? h('div', { className: `npProbe ${probe.ok === true ? 'npProbeOk' : 'npProbeBad'}` },
                h('span', null, probe.ok === true
                  ? `${t('testOk')} · HTTP ${probe.status} · ${probe.ms} ms`
                  : `${t('testFailed')}${probe.error ? ` · ${probe.error}` : ''}`),
                h('span', { className: 'npProbeRoute' },
                  probe.proxied === true ? `${t('viaProxy')} ${probe.proxy}` : t('direct')),
              )
              : null,
            h('div', { className: 'npCardFoot' },
              h('button', {
                type: 'button',
                className: 'npGhost',
                disabled: statusState.loading,
                onClick: () => {
                  void loadStatus(true)
                },
              }, statusState.loading ? t('testing') : t('test')),
              h('button', {
                type: 'button',
                className: 'npGhost',
                disabled: statusState.loading,
                onClick: () => {
                  void loadStatus(false)
                },
              }, t('refresh')),
              statusState.error !== null ? h('span', { className: 'npError' }, statusState.error) : null,
            ),
          ),

          h('section', { className: 'npBlock' },
            h('h3', { className: 'npBlockTitle' }, t('modeTitle')),
            h('p', { className: 'npBlockHint' }, t('modeHint')),
            h('div', { className: 'npModes', role: 'radiogroup', 'aria-label': t('modeTitle') }, modeButtons),
          ),

          mode === 'custom'
            ? h('section', { className: 'npBlock' },
              h('h3', { className: 'npBlockTitle' }, t('proxyTitle')),
              h(Field, { id: 'np-proxy-url', label: t('proxyUrl'), hint: t('proxyUrlHint') },
                h(TextInput, {
                  id: 'np-proxy-url',
                  value: proxyUrl,
                  placeholder: t('proxyUrlPlaceholder'),
                  invalid: invalidProxyUrl,
                  disabled: !writable,
                  onChange: (value) => edit('proxyUrl', value),
                }),
                invalidProxyUrl ? h('p', { className: 'npError' }, t('proxyUrlInvalid')) : null,
              ),
              h('div', { className: 'npRow' },
                h(Field, { id: 'np-proxy-user', label: t('username'), hint: t('usernameHint') },
                  h(TextInput, {
                    id: 'np-proxy-user',
                    value: username,
                    disabled: !writable,
                    autoComplete: 'username',
                    onChange: (value) => edit('username', value),
                  }),
                ),
                h(Field, { id: 'np-proxy-password', label: t('password'), hint: clearPassword ? t('passwordWillClear') : undefined },
                  h(TextInput, {
                    id: 'np-proxy-password',
                    type: 'password',
                    value: password,
                    placeholder: hasSavedPassword ? t('passwordKeep') : t('passwordPlaceholder'),
                    disabled: !writable,
                    autoComplete: 'new-password',
                    onChange: (value) => {
                      setPassword(value)
                      setClearPassword(false)
                      setSaveError(null)
                    },
                  }),
                  hasSavedPassword && !clearPassword
                    ? h('div', { className: 'npInline' },
                      h('button', {
                        type: 'button',
                        className: 'npLink',
                        disabled: !writable,
                        onClick: () => {
                          setClearPassword(true)
                          setPassword('')
                          setSaveError(null)
                        },
                      }, t('passwordClear')),
                    )
                    : null,
                ),
              ),
              h(Field, { id: 'np-no-proxy', label: t('noProxy'), hint: t('noProxyHint') },
                h(TextInput, {
                  id: 'np-no-proxy',
                  value: noProxy,
                  disabled: !writable,
                  onChange: (value) => edit('noProxy', value),
                }),
              ),
              runtimeFlavor === 'next'
                ? h('div', { className: 'npToggleRow' },
                  h(Toggle, {
                    checked: persistEnv,
                    disabled: !writable,
                    label: t('persistEnv'),
                    onChange: (value) => edit('persistEnv', value),
                  }),
                  h('div', { className: 'npToggleText' },
                    h('span', { className: 'npLabel' }, t('persistEnv')),
                    h('p', { className: 'npHint' }, t('persistEnvHint')),
                  ),
                )
                : h('p', { className: 'npHint', style: { paddingTop: '10px' } }, t('persistEnvUnavailable')),
            )
            : null,

          h('section', { className: 'npBlock' },
            h('h3', { className: 'npBlockTitle' }, t('probeTitle')),
            h('p', { className: 'npBlockHint' }, t('probeUrlHint')),
            h(Field, { id: 'np-probe-url', label: t('probeUrl') },
              h(TextInput, {
                id: 'np-probe-url',
                value: probeUrl,
                placeholder: 'https://api.deepseek.com',
                invalid: invalidProbeUrl,
                disabled: !writable,
                onChange: (value) => edit('probeUrl', value),
              }),
              invalidProbeUrl ? h('p', { className: 'npError' }, t('probeUrlInvalid')) : null,
            ),
          ),

          h('footer', { className: 'npFooter' },
            h('button', {
              type: 'button',
              className: 'npSave',
              disabled: !writable || saving || !dirty,
              onClick: () => {
                void save()
              },
            }, saving ? t('saving') : t('save')),
            dirty
              ? h('button', {
                type: 'button',
                className: 'npGhost',
                disabled: saving,
                onClick: discard,
              }, t('discard'))
              : null,
            saved && !dirty ? h('span', { className: 'npSaved' }, t('saved')) : null,
            saveError !== null ? h('span', { className: 'npError' }, saveError) : null,
          ),
        )
      }

      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: ENTRY_ID,
        order: 35,
        label: () => t('nav'),
      }, NetworkProxyPage))

      ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon',
        id: ENTRY_ID,
      }, SectionIcon))
    }

    return { inject: ['slots', 'locale', 'configForms'], apply }
  },
})