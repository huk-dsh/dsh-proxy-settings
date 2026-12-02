/**
 * Network proxy for DeepSeek Harness.
 *
 * The host half owns one process-wide outbound HTTP proxy policy and a small
 * read-only status route the settings page calls. The policy itself comes from
 * the harness's own `@deepseek-ai/dsh-http-proxy` package: installing a policy
 * there replaces undici's global dispatcher (which Node's built-in `fetch`
 * resolves) and publishes the same answer to spawned children, so LLM calls,
 * web search/fetch, HTTP MCP servers and shell subprocesses all share one
 * routing decision.
 *
 * Every config field is `.volatile()`, which is the only field kind the harness
 * settings service can write. A volatile change updates the running plugin's
 * config references in place instead of remounting it, so `apply` installs once
 * and `loader/volatile-update` reinstalls the policy after each save.
 */
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** Loader entry id; the settings namespace the page edits is this same id. */
const ENTRY_ID = 'network-proxy'
/** Exact path serving the page's status and probe reads. */
const STATUS_PATH = '/network-proxy/status'
/** Origin the official DeepSeek provider calls; reported so the page can show the AI route. */
const LLM_URL = 'https://api.deepseek.com'
/** Upper bound for one connection probe. */
const PROBE_TIMEOUT_MS = 8000
/** Accepted routing modes. */
const MODES = new Set(['system', 'custom', 'direct'])

/**
 * Resolve harness packages from the installation, not from the profile: shipped
 * packages live in the Desktop bundle (`resources/app.asar/node_modules`).
 * Resolving the same file the harness itself imports keeps the module state
 * shared, which is what makes this plugin's policy authoritative for
 * `dsh-subprocess`'s child-environment overlay and for `fetch` callers.
 */
const installRequire = (() => {
  const resources = typeof process.resourcesPath === 'string' ? process.resourcesPath : undefined
  if (resources !== undefined) {
    for (const directory of [join(resources, 'app.asar'), join(resources, 'app')]) {
      try {
        const local = createRequire(join(directory, 'package.json'))
        local.resolve('@deepseek-ai/dsh-http-proxy')
        return local
      } catch {
        /* Try the next layout. */
      }
    }
  }
  return createRequire(import.meta.url)
})()

/** Schemastery instance shared with the loader's own config validation. */
const Schema = installRequire('@deepseek-ai/schemastery')

/**
 * Plugin Config. All fields are volatile because the harness settings service
 * only exposes volatile fields to its revisioned writer; ordinary fields would
 * make the page unable to save.
 */
const Config = Schema.object({
  /** `system` leaves the launch environment's policy alone, `custom` installs the values below, `direct` forces a direct dispatcher. */
  mode: Schema.string().default('system').volatile(),
  /** HTTP(S) proxy URL, for example `http://127.0.0.1:7890`. */
  proxyUrl: Schema.string().default('').volatile(),
  /** Optional proxy user name; URL-embedded credentials also work. */
  username: Schema.string().default('').volatile(),
  /** Optional proxy password, stored as a secret and never returned to the page. */
  password: Schema.string().role('secret').default('').volatile(),
  /** Extra bypass entries; loopback hosts are always bypassed by the policy. */
  noProxy: Schema.string().default('').volatile(),
  /** Target of the page's connection test. */
  probeUrl: Schema.string().default(LLM_URL).volatile(),
})

/** What the status route reports about the installed policy. */
const state = {
  mode: 'system',
  managed: false,
  proxy: undefined,
  noProxy: undefined,
  diagnostics: [],
  error: undefined,
  appliedAt: undefined,
}

/** The loaded harness proxy module, memoized across reinstalls. */
let proxyModule

/** One human-readable message from an unknown thrown value. */
function messageOf(error) {
  if (error instanceof Error) return error.message
  return String(error)
}

/** Whether a string names an accepted routing mode. */
function normalizeMode(value) {
  return MODES.has(value) ? value : 'system'
}

/**
 * Read the live config through its volatile references.
 * @param config - the proxy object Cordis passes to `apply`.
 * @returns current settings with plain JSON values.
 */
function readConfig(config) {
  const read = (key, fallback) => {
    const field = config?.[key]
    const value = field !== null && typeof field === 'object' && typeof field.get === 'function'
      ? field.get()
      : config?.[key]
    return typeof value === 'string' ? value : fallback
  }
  return {
    mode: normalizeMode(read('mode', 'system')),
    proxyUrl: read('proxyUrl', '').trim(),
    username: read('username', '').trim(),
    password: read('password', ''),
    noProxy: read('noProxy', '').trim(),
    probeUrl: read('probeUrl', LLM_URL).trim(),
  }
}

/**
 * Load `@deepseek-ai/dsh-http-proxy` from the harness installation.
 * @returns the package's exports.
 */
async function loadProxyModule() {
  if (proxyModule !== undefined) return proxyModule
  let resolved
  try {
    resolved = installRequire.resolve('@deepseek-ai/dsh-http-proxy')
  } catch {
    resolved = undefined
  }
  proxyModule = resolved === undefined
    ? await import('@deepseek-ai/dsh-http-proxy')
    : await import(pathToFileURL(resolved).href)
  return proxyModule
}

/**
 * Build the proxy URL a custom policy targets.
 * @param config - current settings.
 * @returns a normalized `http://`/`https://` URL string.
 * @throws when the value is missing, unparseable, or not an HTTP(S) URL.
 */
function proxyTarget(config) {
  if (config.proxyUrl === '') throw new Error('代理地址为空')
  const text = config.proxyUrl.includes('://') ? config.proxyUrl : `http://${config.proxyUrl}`
  let url
  try {
    url = new URL(text)
  } catch {
    throw new Error('代理地址不是有效的 URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('代理地址只支持 http:// 或 https://')
  if (url.hostname === '') throw new Error('代理地址缺少主机名')
  if (config.username !== '') url.username = config.username
  if (config.password !== '') url.password = config.password
  const href = url.href
  return url.pathname === '/' && url.search === '' && url.hash === '' ? href.slice(0, -1) : href
}

/**
 * Build the launch-environment shape the policy resolver reads.
 * @param target - proxy URL for both schemes, or `undefined` to proxy nothing.
 * @param noProxy - extra bypass entries.
 * @returns a read-only environment snapshot.
 */
function policyEnvironment(target, noProxy) {
  const values = new Map()
  if (target !== undefined) {
    values.set('http_proxy', target)
    values.set('https_proxy', target)
  }
  if (noProxy !== undefined && noProxy !== '') values.set('no_proxy', noProxy)
  return {
    get(name) {
      const value = values.get(String(name).toLowerCase())
      return value === undefined ? undefined : { value, source: 'network-proxy-settings' }
    },
  }
}

/** Remove credentials before exposing a URL to the page or a log. */
function redactUrl(value) {
  if (typeof value !== 'string' || value === '') return value
  try {
    const url = new URL(value.includes('://') ? value : `http://${value}`)
    if (url.username !== '') url.username = '***'
    if (url.password !== '') url.password = '***'
    return url.pathname === '/' && url.search === '' && url.hash === '' ? url.href.slice(0, -1) : url.href
  } catch {
    return '***'
  }
}

/** Read one live environment variable in undici's precedence order. */
function readEnvironment(name) {
  const value = process.env[name] ?? process.env[name.toUpperCase()]
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/**
 * Describe where one URL currently goes.
 * @param url - absolute URL string.
 * @returns proxied route with a redacted proxy, or a direct marker.
 */
function describeRoute(url) {
  try {
    const route = proxyModule?.proxyRouteFor(new URL(url))
    return route !== undefined && route.proxied ? { proxied: true, proxy: redactUrl(route.proxy) } : { proxied: false }
  } catch {
    return { proxied: false }
  }
}

/** Validate a probe target, falling back to the DeepSeek origin. */
function probeTarget(config) {
  const text = config.probeUrl === '' ? LLM_URL : config.probeUrl
  try {
    const url = new URL(text)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return LLM_URL
    return url.href
  } catch {
    return LLM_URL
  }
}

/**
 * Probe one URL through the installed dispatcher.
 * @param config - current settings, whose `probeUrl` picks the target.
 * @returns the probe outcome, including whether the request was routed.
 */
async function runProbe(config) {
  const target = probeTarget(config)
  const done = describeRoute(target)
  const started = Date.now()
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
  try {
    const response = await fetch(target, {
      method: 'HEAD',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'user-agent': 'deepseek-harness/network-proxy' },
    })
    const status = response.status
    try {
      await response.body?.cancel()
    } catch {
      /* The probe only needs the status line. */
    }
    return { ...done, ok: status < 500, status, ms: Date.now() - started, url: target }
  } catch (error) {
    return { ...done, ok: false, error: messageOf(error), ms: Date.now() - started, url: target }
  } finally {
    clearTimeout(timer)
  }
}

/** JSON response helper for the status route. */
function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

/**
 * Answer one status read for the settings page.
 * @param config - live plugin config.
 * @param request - the page's request; `?probe=1` also tests the connection.
 * @returns a no-store JSON response with redacted values.
 */
async function statusResponse(config, request) {
  const current = readConfig(config)
  let wantProbe = false
  try {
    wantProbe = new URL(request.url, 'http://127.0.0.1').searchParams.get('probe') === '1'
  } catch {
    wantProbe = false
  }
  const payload = {
    mode: state.mode,
    managed: state.managed,
    proxy: redactUrl(state.proxy),
    noProxy: state.noProxy,
    appliedAt: state.appliedAt,
    error: state.error,
    diagnostics: state.diagnostics.slice(0, 8),
    configured: {
      mode: current.mode,
      proxyUrl: redactUrl(current.proxyUrl),
      username: current.username,
      hasPassword: current.password !== '',
      noProxy: current.noProxy,
      probeUrl: current.probeUrl,
    },
    routes: {
      llm: describeRoute(LLM_URL),
      probe: describeRoute(probeTarget(current)),
    },
    system: {
      httpProxy: redactUrl(readEnvironment('http_proxy')),
      httpsProxy: redactUrl(readEnvironment('https_proxy')),
    },
  }
  if (wantProbe) payload.probe = await runProbe(current)
  return jsonResponse(payload)
}

/**
 * Install the proxy policy, expose the status route, and follow config saves.
 * @param ctx - the plugin's Cordis context.
 * @param config - parsed plugin config with volatile references.
 */
export async function apply(ctx, config) {
  /** Disposer of the policy this activation owns, when it owns one. */
  let disposePolicy
  /** Serializes reinstalls requested by volatile config updates. */
  let queue = Promise.resolve()
  /** True once this activation was disposed. */
  let disposed = false

  /**
   * Reinstall the policy for the current config. Volatile updates call this
   * through the queue, so a rapid sequence of saves settles on the last values.
   * @param current - live plugin config.
   */
  function refresh(current) {
    queue = queue.then(async () => {
      if (disposed) return
      if (disposePolicy !== undefined) {
        const dispose = disposePolicy
        disposePolicy = undefined
        state.managed = false
        try {
          await dispose()
        } catch (error) {
          state.error = messageOf(error)
        }
      }
      const settings = readConfig(current)
      state.mode = settings.mode
      state.proxy = undefined
      state.noProxy = settings.noProxy === '' ? undefined : settings.noProxy
      state.diagnostics = []
      state.appliedAt = undefined
      state.error = undefined
      if (settings.mode === 'system') return

      try {
        const api = await loadProxyModule()
        let environment
        if (settings.mode === 'custom') {
          const target = proxyTarget(settings)
          environment = policyEnvironment(target, settings.noProxy)
          state.proxy = target
        } else {
          environment = policyEnvironment(undefined, undefined)
        }
        const dispose = await api.installProxyFromEnvironment(environment, (message) => {
          state.diagnostics.push(String(message))
        })
        if (disposed) {
          await dispose()
          return
        }
        disposePolicy = dispose
        state.managed = true
        state.appliedAt = Date.now()
        const published = process.env.no_proxy ?? process.env.NO_PROXY
        if (typeof published === 'string' && published !== '') state.noProxy = published
        if (settings.mode === 'custom' && !describeRoute(LLM_URL).proxied) {
          state.error = '策略已安装，但 AI 请求目标未被代理（请检查代理地址与绕过列表）'
        }
      } catch (error) {
        state.proxy = undefined
        state.error = messageOf(error)
      }
    })
    return queue
  }

  ctx.effect(() => () => {
    disposed = true
    const dispose = disposePolicy
    disposePolicy = undefined
    state.managed = false
    return dispose
  }, 'network-proxy: installed policy')

  ctx.on('loader/volatile-update', () => {
    void refresh(config)
  })

  ctx.inject(['settings'], (child) => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber), 'network-proxy: dedicated settings page')
  })

  ctx.inject(['webServer'], (webCtx) => {
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: STATUS_PATH,
      resource: (request) => statusResponse(config, request),
    }), 'network-proxy: status route')
  })

  await refresh(config)
}

export { Config }