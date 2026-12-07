/**
 * Network proxy for DeepSeek Harness — Desktop and DSH NEXT.
 *
 * The host half owns one process-wide outbound HTTP proxy policy and a small
 * read-only status route the settings page calls. The policy itself comes from
 * the harness's own `@deepseek-ai/dsh-http-proxy` package: installing a policy
 * there replaces undici's global dispatcher (which Node's built-in `fetch`
 * resolves) and publishes the same answer to spawned children, so LLM calls,
 * web search/fetch, HTTP MCP servers and shell subprocesses all share one
 * routing decision.
 *
 * Runtime difference this plugin bridges:
 *
 * - Desktop applies a proxy only from the process environment at launch.
 * - DSH NEXT resolves one earlier, in the Electron shell (`system proxy` plus
 *   `$DSH_HOME/.env`) and hands the resulting environment to the Host before
 *   the first plugin mounts. A policy installed here therefore has to layer on
 *   top of that one and restore it when this plugin unloads or returns to
 *   "follow the launch environment". `installProxyFromEnvironment` keeps that
 *   stack, so `refresh` disposes before it installs.
 *
 * Because NEXT only reads `.env` at boot, the page can also persist the chosen
 * proxy into `$DSH_HOME/.env` (opt-in) so the next launch — and anything that
 * starts before plugins — already uses it.
 *
 * Every config field is `.volatile()`, which is the only field kind the harness
 * settings service can write. A volatile change updates the running plugin's
 * config references in place instead of remounting it, so `apply` installs once
 * and `loader/volatile-update` reinstalls the policy after each save.
 */
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'

/** Loader entry id; the settings namespace the page edits is this same id. */
const ENTRY_ID = 'network-proxy'
/** Exact path serving the page's status and probe reads. */
const STATUS_PATH = '/network-proxy/status'
/** Origin the official DeepSeek provider calls; reported so the page can show the AI route. */
const LLM_URL = 'https://api.deepseek.com'
/** Upper bound for one connection probe. */
const PROBE_TIMEOUT_MS = 8000
/** Markers delimiting the block this plugin owns inside `$DSH_HOME/.env`. */
const ENV_BLOCK_START = '# >>> network-proxy (managed by dsh-proxy-settings) >>>'
const ENV_BLOCK_END = '# <<< network-proxy <<<'
/** Accepted routing modes. */
const MODES = new Set(['system', 'custom', 'direct'])

/**
 * Every environment name a proxy consumer in this process may read.
 *
 * `dsh-http-proxy` steers the global dispatcher and the children it spawns, but
 * some packages bypass that dispatcher. `dshmarket` in particular calls
 * undici's own `fetch` with a dispatcher it creates from these variables on
 * every request; swapping the global dispatcher alone leaves it pointing at the
 * launcher's proxy. Direct mode therefore has to clear this whole set, and
 * system mode has to restore it byte-for-byte.
 */
const PROXY_ENV_NAMES = [
  'http_proxy', 'HTTP_PROXY',
  'https_proxy', 'HTTPS_PROXY',
  'all_proxy', 'ALL_PROXY',
  'no_proxy', 'NO_PROXY',
  'npm_config_proxy', 'npm_config_https_proxy',
]

/**
 * Resolve harness packages from the installation, not from the profile: shipped
 * packages live in the Desktop/NEXT bundle (`resources/app.asar/node_modules`).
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
  /** `system` layers nothing and keeps the launch environment's policy, `custom` installs the values below, `direct` forces a direct dispatcher. */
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
  /** On DSH NEXT, also write the choice into `$DSH_HOME/.env` so the next launch applies it before plugins mount. */
  persistEnv: Schema.boolean().default(false).volatile(),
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
  /** Result of the capability-based host admission check. */
  admission: 'pending',
  /** Proxy environment the host received before this plugin touched anything. */
  launch: { httpProxy: undefined, httpsProxy: undefined, noProxy: undefined, source: 'none' },
  /** Where this plugin's ENV block lives, and whether it is currently present. */
  envFile: { path: undefined, exists: false, managed: false, httpProxy: undefined, httpsProxy: undefined },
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

/** Harness home; NEXT sets DSH_HOME, Desktop derives it from the profile. */
function harnessHome() {
  const home = process.env.DSH_HOME
  if (typeof home === 'string' && home !== '') return home
  const profileDir = process.env.DSH_PROFILE_DIR
  if (typeof profileDir === 'string' && profileDir !== '') return join(profileDir, '..', '..')
  return undefined
}

/** Which desktop runtime is hosting this plugin. */
function runtimeFlavor() {
  const resources = typeof process.resourcesPath === 'string' ? process.resourcesPath : ''
  const home = harnessHome() ?? ''
  if (/DSH NEXT/i.test(resources) || /\.dsh-next$/i.test(home)) return 'next'
  return 'desktop'
}

/** Installed DSH runtime version, read from the harness's own package. */
function dshVersion() {
  try {
    const manifestPath = installRequire.resolve('@deepseek-ai/dsh/package.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    return typeof manifest.version === 'string' ? manifest.version : undefined
  } catch {
    return undefined
  }
}

/**
 * Host admission check.
 *
 * Capability-based, not version-based: a published manifest that declares
 * `engines.dsh >=0.2.3` would reject a 0.2.2-rc.5 host before any of this code
 * runs, even though the plugin only needs the surfaces checked here. Resolving a
 * package name is not enough — it proves the package is present, not that it
 * exports the functions the policy is built on — so the check imports the module
 * and verifies the two entry points it calls. A host that provides them is
 * admissible whatever its version; one that does not gets a readable diagnostic
 * instead of a crash mid-install.
 *
 * `webServer` is deliberately a warning: without it the policy still installs and
 * child processes still inherit it, only the status page goes dark.
 *
 * @param hostCtx - the plugin's Cordis context.
 * @returns the reasons this host cannot run the plugin, empty when admissible.
 */
async function hostAdmissionFailures(hostCtx) {
  const failures = []
  try {
    const api = await loadProxyModule()
    if (typeof api.installProxyFromEnvironment !== 'function') {
      failures.push('宿主的 @deepseek-ai/dsh-http-proxy 未导出 installProxyFromEnvironment，无法安装代理策略')
    }
    if (typeof api.proxyRouteFor !== 'function') {
      failures.push('宿主的 @deepseek-ai/dsh-http-proxy 未导出 proxyRouteFor，无法报告真实路由')
    }
  } catch (error) {
    failures.push(`宿主无法加载 @deepseek-ai/dsh-http-proxy：${messageOf(error)}`)
  }
  if (typeof Schema?.object !== 'function') {
    failures.push('宿主 schemastery 不可用，无法解析插件配置')
  }
  const webServer = hostCtx?.get?.('webServer')
  if (webServer === undefined || typeof webServer.register !== 'function') {
    state.diagnostics.push('宿主未提供 webServer.register，状态页不可用（代理策略仍生效）')
  }
  return failures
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
      : field
    return typeof value === 'string' ? value : fallback
  }
  const flag = config?.persistEnv
  const persistEnv = flag !== null && typeof flag === 'object' && typeof flag.get === 'function'
    ? flag.get() === true
    : flag === true
  return {
    mode: normalizeMode(read('mode', 'system')),
    proxyUrl: read('proxyUrl', '').trim(),
    username: read('username', '').trim(),
    password: read('password', ''),
    noProxy: read('noProxy', '').trim(),
    probeUrl: read('probeUrl', LLM_URL).trim(),
    persistEnv,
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
 * Resolve the proxy a consumer that reads only the environment would use.
 *
 * The order mirrors `dshmarket`'s own resolution, which is the strictest such
 * consumer in the harness: standard variables first (lowercase wins), then
 * npm's config namespace. A consumer that bypasses the global dispatcher picks
 * its route from exactly this list.
 *
 * @returns the proxy URL it would use, or a direct marker with the variables it read.
 */
function environmentOnlyRoute() {
  const pick = (value) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined)
  const https = pick(readEnvironment('https_proxy')) ?? pick(readEnvironment('npm_config_https_proxy'))
  const http = pick(readEnvironment('http_proxy')) ?? pick(readEnvironment('npm_config_proxy'))
  const all = pick(readEnvironment('all_proxy'))
  const proxy = https ?? all ?? http
  return {
    proxied: proxy !== undefined,
    proxy: redactUrl(proxy),
    httpProxy: redactUrl(http),
    httpsProxy: redactUrl(https),
    allProxy: redactUrl(all),
  }
}

/**
 * Snapshot every proxy variable exactly as the host received it.
 *
 * This is the byte-for-byte baseline `system` mode restores and `direct` mode
 * clears. It must be taken before this plugin publishes any value of its own,
 * and only once per activation.
 */
let launchEnvironmentSnapshot
function captureLaunchEnvironment() {
  if (launchEnvironmentSnapshot !== undefined) return launchEnvironmentSnapshot
  launchEnvironmentSnapshot = Object.fromEntries(
    PROXY_ENV_NAMES.map((name) => [name, process.env[name]]),
  )
  const httpProxy = launchEnvironmentSnapshot.http_proxy ?? launchEnvironmentSnapshot.HTTP_PROXY
  const httpsProxy = launchEnvironmentSnapshot.https_proxy ?? launchEnvironmentSnapshot.HTTPS_PROXY
  const noProxy = launchEnvironmentSnapshot.no_proxy ?? launchEnvironmentSnapshot.NO_PROXY
  let source = 'none'
  if (httpProxy !== undefined && httpProxy.trim() !== '' || httpsProxy !== undefined && httpsProxy.trim() !== '') {
    source = process.env.DSH_NEXT_TRUSTED_HOSTS !== undefined ? 'next' : 'environment'
  }
  state.launch = { httpProxy, httpsProxy, noProxy, source }
  return launchEnvironmentSnapshot
}

/**
 * Apply an overlay to the proxy environment variables every consumer reads.
 *
 * Passing `undefined` removes a variable; `restore` reinstates the exact launch
 * value. The dispatcher install can then publish its own values on top, which
 * is why this runs before `installProxyFromEnvironment` and why `direct` clears
 * first: a consumer that reads the environment directly must agree with the
 * dispatcher the policy just installed.
 */
function applyProxyEnvironment(values) {
  for (const [name, value] of Object.entries(values)) {
    if (!PROXY_ENV_NAMES.includes(name)) continue
    if (value === undefined || value === '') Reflect.deleteProperty(process.env, name)
    else process.env[name] = value
  }
}

/** Restore the exact proxy environment this process launched with. */
function restoreLaunchEnvironment() {
  if (launchEnvironmentSnapshot !== undefined) applyProxyEnvironment(launchEnvironmentSnapshot)
}

/** Path of the NEXT launch environment file. */
function envFilePath() {
  const home = harnessHome()
  return home === undefined ? undefined : join(home, '.env')
}

/** Parse `KEY=value` lines of a dotenv file without interpreting them. */
function parseEnvFile(text) {
  const values = new Map()
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line)
    if (match === null) continue
    let value = match[2].trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    values.set(match[1], value)
  }
  return values
}

/** Remove this plugin's managed block from dotenv text. */
function stripEnvBlock(text) {
  const lines = text.split(/\r?\n/)
  const kept = []
  let inside = false
  for (const line of lines) {
    if (line.trim() === ENV_BLOCK_START) {
      inside = true
      continue
    }
    if (inside) {
      if (line.trim() === ENV_BLOCK_END) inside = false
      continue
    }
    kept.push(line)
  }
  return kept.join('\n')
}

/** The line ending a dotenv file already uses, so rewriting it changes only our block. */
function lineEndingOf(text) {
  return text.includes('\r\n') ? '\r\n' : '\n'
}

/**
 * The `.env` file as it was before this plugin touched it.
 *
 * Captured once per activation, before the first write, so unloading can hand
 * the file back in its original shape instead of leaving a proxy behind.
 */
let envFileSnapshot
function captureEnvFileSnapshot() {
  if (envFileSnapshot !== undefined) return envFileSnapshot
  const path = envFilePath()
  if (path === undefined) {
    envFileSnapshot = { path: undefined, existed: false, text: '' }
    return envFileSnapshot
  }
  let existed = false
  let text = ''
  try {
    if (existsSync(path)) {
      existed = true
      text = readFileSync(path, 'utf8')
    }
  } catch {
    /* An unreadable file is reported by the page; the snapshot stays empty. */
  }
  envFileSnapshot = { path, existed, text }
  return envFileSnapshot
}

/**
 * Whether this profile still lists the plugin's own bundle.
 *
 * Disposal alone cannot tell "the app is shutting down" from "the user removed
 * or disabled us", and the two need opposite handling: a shutdown must keep the
 * `persistEnv` block so the next launch has the proxy before plugins mount, while
 * a removal must remove it or the dead proxy outlives the plugin. The profile
 * manifest is what the plugin manager rewrites first, so it is the signal.
 *
 * @returns false only when the manifest is readable and no longer names us.
 */
function packageStillEnabled() {
  const dir = process.env.DSH_PROFILE_DIR
  if (typeof dir !== 'string' || dir === '') return true
  try {
    const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    const bundles = manifest?.dsh?.profile?.bundles
    const dependencies = manifest?.dependencies
    const listed = Array.isArray(bundles) && bundles.includes('dsh-proxy-settings')
    const installed = dependencies !== null && typeof dependencies === 'object' && 'dsh-proxy-settings' in dependencies
    return listed || installed
  } catch {
    // Unknown profile: keep the configured behaviour rather than deleting a
    // block the user may still rely on.
    return true
  }
}

/**
 * Hand `$DSH_HOME/.env` back to its pre-plugin state.
 *
 * Only this plugin's delimited block is removed, so lines the user wrote are
 * kept even if they edited the file while the plugin was running. A file this
 * plugin created and that nothing else uses is deleted rather than left empty.
 * Best effort: unloading must never throw.
 */
function restoreEnvFile() {
  const snapshot = envFileSnapshot
  if (snapshot === undefined || snapshot.path === undefined) return
  try {
    if (!snapshot.existed) {
      if (!existsSync(snapshot.path)) return
      const remaining = stripEnvBlock(readFileSync(snapshot.path, 'utf8'))
      if (remaining.trim() === '') {
        rmSync(snapshot.path, { force: true })
        return
      }
      writeFileSync(snapshot.path, `${remaining.replace(/[ \t]+$/gm, '').replace(/(\r?\n)+$/, '')}${lineEndingOf(remaining)}`, 'utf8')
      return
    }
    const current = readFileSync(snapshot.path, 'utf8')
    const stripped = stripEnvBlock(current)
    // Untouched apart from our block: restore the original bytes exactly. Trailing
    // blank lines are compared away because removing our block can leave one of
    // the separator newlines behind.
    const normalize = (text) => text.replace(/[ \t]+$/gm, '').replace(/(\r?\n)+$/, '')
    if (normalize(stripped) === normalize(snapshot.text)) {
      writeFileSync(snapshot.path, snapshot.text, 'utf8')
      return
    }
    // The user edited the file while we were running: keep their lines and drop
    // only our block.
    writeFileSync(snapshot.path, `${normalize(stripped)}${lineEndingOf(current)}`, 'utf8')
  } catch {
    /* Reported through state.envFile on the page, never thrown from disposal. */
  }
}

/**
 * Describe, and optionally rewrite, the managed block in `$DSH_HOME/.env`.
 * @param config - current settings.
 * @param write - when true, apply the block for the current mode.
 * @returns the observed state of the file.
 */
function syncEnvFile(config, write) {
  const path = envFilePath()
  const observed = { path, exists: false, managed: false, httpProxy: undefined, httpsProxy: undefined }
  state.envFile = observed
  if (path === undefined) return observed
  let text = ''
  try {
    if (existsSync(path)) {
      text = readFileSync(path, 'utf8')
      observed.exists = true
    }
  } catch (error) {
    if (write) throw new Error(`无法读取 ${path}: ${messageOf(error)}`)
    return observed
  }
  observed.managed = text.includes(ENV_BLOCK_START)
  const parsed = parseEnvFile(stripEnvBlock(text))
  observed.httpProxy = parsed.get('http_proxy') ?? parsed.get('HTTP_PROXY')
  observed.httpsProxy = parsed.get('https_proxy') ?? parsed.get('HTTPS_PROXY')
  if (!write) return observed

  const wantBlock = config.mode === 'custom' && config.persistEnv === true
  const eol = lineEndingOf(text)
  const base = stripEnvBlock(text).replace(/[ \t]+$/gm, '').replace(/(\r?\n)+$/, '')
  let next
  if (wantBlock) {
    const target = proxyTarget(config)
    const noProxy = config.noProxy === '' ? 'localhost,127.0.0.1,::1,.local' : config.noProxy
    const block = [ENV_BLOCK_START, `http_proxy=${target}`, `https_proxy=${target}`, `no_proxy=${noProxy}`, ENV_BLOCK_END].join(eol)
    next = base === '' ? `${block}${eol}` : `${base}${eol}${eol}${block}${eol}`
  } else {
    next = base === '' ? '' : `${base}${eol}`
  }
  if (next !== text) writeFileSync(path, next, 'utf8')
  return syncEnvFile(config, false)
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
    admission: state.admission,
    diagnostics: state.diagnostics.slice(0, 8),
    runtime: {
      flavor: runtimeFlavor(),
      dsh: dshVersion(),
      node: process.version,
    },
    configured: {
      mode: current.mode,
      proxyUrl: redactUrl(current.proxyUrl),
      username: current.username,
      hasPassword: current.password !== '',
      noProxy: current.noProxy,
      probeUrl: current.probeUrl,
      persistEnv: current.persistEnv,
    },
    launch: {
      source: state.launch.source,
      httpProxy: redactUrl(state.launch.httpProxy),
      httpsProxy: redactUrl(state.launch.httpsProxy),
      noProxy: state.launch.noProxy,
    },
    envFile: {
      path: state.envFile.path,
      exists: state.envFile.exists,
      managed: state.envFile.managed,
      httpProxy: redactUrl(state.envFile.httpProxy),
      httpsProxy: redactUrl(state.envFile.httpsProxy),
    },
    routes: {
      llm: describeRoute(LLM_URL),
      probe: describeRoute(probeTarget(current)),
    },
    system: {
      httpProxy: redactUrl(readEnvironment('http_proxy')),
      httpsProxy: redactUrl(readEnvironment('https_proxy')),
    },
    // What a package that reads the environment instead of the global
    // dispatcher would do right now. `dshmarket` builds its own dispatcher from
    // these variables on every request, so this is the field that proves the
    // plugin and an environment-only consumer agree.
    environment: environmentOnlyRoute(),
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

  // Capability-based admission instead of a manifest version floor. The package
  // ships no `engines.dsh`, because the only thing this plugin needs is the host
  // surfaces checked here; when one is missing, record it, skip installation and
  // still register the status route so the page can explain itself instead of
  // failing to load.
  const admission = await hostAdmissionFailures(ctx)
  state.admission = admission.length === 0 ? 'ok' : 'unsupported'
  if (admission.length > 0) {
    state.error = `宿主不满足插件要求：${admission.join('；')}`
    ctx.logger?.warn?.(state.error)
    ctx.inject(['webServer'], (webCtx) => {
      webCtx.effect(() => webCtx.webServer.register({
        kind: 'exact',
        path: STATUS_PATH,
        resource: () => jsonResponse({
          mode: readConfig(config).mode,
          managed: false,
          diagnostics: admission,
          error: state.error,
          runtime: { flavor: runtimeFlavor(), dsh: dshVersion(), node: process.version },
          admission: 'unsupported',
        }),
      }), 'dsh-proxy-settings: unsupported-host status')
    })
    return
  }

  // The NEXT shell already installed its own policy from `.env` before plugins
  // mounted; remember that environment so the page can report what the process
  // inherited rather than what this plugin later published over it, and so
  // `system` mode can put it back exactly.
  captureLaunchEnvironment()
  // Snapshot `.env` before the first write, so unloading can restore it.
  captureEnvFileSnapshot()
  try {
    state.envFile = syncEnvFile(readConfig(config), false)
  } catch {
    /* A missing home is reported by the page instead of failing activation. */
  }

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
      if (settings.mode === 'system') {
        // Nothing to install: hand every consumer the launch environment again,
        // including the packages that never look at the global dispatcher.
        restoreLaunchEnvironment()
        try {
          state.envFile = syncEnvFile(settings, true)
        } catch (error) {
          state.error = messageOf(error)
        }
        return
      }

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

        // The policy steers the global dispatcher and the children it spawns,
        // but some packages read the environment directly and build their own
        // dispatcher from it — dshmarket does exactly that on every request.
        // Installing a direct policy restores the launch variables, so this
        // reconciliation has to run AFTER the install, not before.
        if (settings.mode === 'direct') {
          applyProxyEnvironment(Object.fromEntries(PROXY_ENV_NAMES.map((name) => [name, undefined])))
        } else {
          // The install published http(s)_proxy and no_proxy in both casings;
          // drop the names it does not own so no other variable can contradict
          // the configured proxy for an environment-reading consumer.
          applyProxyEnvironment({
            all_proxy: undefined,
            ALL_PROXY: undefined,
            npm_config_proxy: undefined,
            npm_config_https_proxy: undefined,
          })
        }

        const published = process.env.no_proxy ?? process.env.NO_PROXY
        if (typeof published === 'string' && published !== '') state.noProxy = published
        if (settings.mode === 'custom' && !describeRoute(LLM_URL).proxied) {
          state.error = '策略已安装，但 AI 请求目标未被代理（请检查代理地址与绕过列表）'
        }
        state.envFile = syncEnvFile(settings, true)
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
    // Unloading must not leave the process on this plugin's routing: hand the
    // launch environment back to the dispatcher disposer and to the environment
    // readers that never looked at the dispatcher in the first place.
    return (async () => {
      try {
        await dispose?.()
      } finally {
        restoreLaunchEnvironment()
        // A removal or disable must also take the managed `.env` block with it,
        // or the proxy outlives the only thing that could ever update it. A
        // plain shutdown keeps it: `persistEnv` exists so the next launch
        // routes before plugins mount.
        if (!packageStillEnabled()) restoreEnvFile()
      }
    })()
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

  const settings = readConfig(config)
  ctx.logger?.info?.(
    'network-proxy: %s mode=%s managed=%s launch=%s',
    runtimeFlavor(),
    settings.mode,
    state.managed,
    redactUrl(state.launch.httpsProxy ?? state.launch.httpProxy ?? 'none'),
  )
}

export { Config }