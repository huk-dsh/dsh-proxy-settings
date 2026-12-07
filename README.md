# dsh-proxy-settings

A single-purpose network proxy settings plugin for DeepSeek Harness (DSH). It installs a process-wide HTTP proxy policy for AI calls, web traffic and child processes, and exposes a read-only status page with a live connectivity probe.

DeepSeek Harness 的网络代理设置插件。它安装进程级 HTTP 代理策略，覆盖 AI 请求、网页访问与子进程，并提供一个带连通性探测的只读状态页。

## Features / 功能

| Mode | Behaviour |
| --- | --- |
| `system` | Keep the proxy policy inherited at DSH launch; no changes are installed. |
| `custom` | Install the configured HTTP(S) proxy URL, optional credentials and bypass list. |
| `direct` | Install a direct policy and remove proxy keys, without touching the OS proxy settings. |

- Proxy URL accepts `http(s)://host:port` and the shorthand `host:port`.
- Username/password can be embedded in the URL or supplied separately; the password is stored as a secret and is never returned to the settings page.
- Loopback addresses are always bypassed; `noProxy` adds extra bypass entries.
- `GET /network-proxy/status` reports the installed policy, the environment-based proxy, the AI route and (with `?probe=1`) a timed connection test against the configured target.
- On DSH NEXT the optional `persistEnv` switch maintains a delimited block in `$DSH_HOME/.env`, so a restart can apply the proxy before plugins mount.

## Install / 安装

```sh
dsh plugin add github:huk-dsh/dsh-proxy-settings
```

For a named profile:

```sh
dsh plugin --profile <profile> add github:huk-dsh/dsh-proxy-settings
```

In DSH Desktop use **Settings → Plugins**, search for `dsh-proxy-settings` and install from there.

## Host admission / 宿主准入

The package deliberately declares **no `engines.dsh` floor**. A static version
requirement rejects hosts that provide everything the plugin needs — this build
runs DSH `0.2.2-rc.1`, which a `>=0.2.3` manifest would refuse before any code
could run.

Admission is instead decided by capability at load time. `apply()` checks the
host surfaces the plugin actually uses:

| Surface | Required? | Behaviour when missing |
| --- | --- | --- |
| `@deepseek-ai/dsh-http-proxy` resolving **and exporting** `installProxyFromEnvironment` + `proxyRouteFor` | yes | refuse; no policy installed |
| `@deepseek-ai/schemastery` (`Schema.object`) | yes | refuse; config cannot be parsed |
| `webServer.register` | no | policy still installs; status page unavailable |

A refused host still registers the status route, so `GET /network-proxy/status`
answers `admission: "unsupported"` with the reasons, and the settings page shows
them instead of offering a save that could never work. Nothing crashes and no
policy is half-installed.

本包**不声明 `engines.dsh` 版本下限**：静态版本要求会拒绝掉能力齐备的宿主（本机
DSH 为 `0.2.2-rc.1`，`>=0.2.3` 的清单会在代码运行前就拒绝安装）。准入改为加载时按
能力判定：`apply()` 校验宿主是否真的提供 `dsh-http-proxy` 的两个入口、schemastery
以及可选的 `webServer.register`；不满足时拒绝安装、仍注册状态路由，页面直接显示原因。

### Uninstall restores what it changed / 卸载时还原

Removing the bundle (uninstall) or disabling it puts the process back the way it found it:

| Surface | Restored on uninstall |
| --- | --- |
| Global dispatcher | previous policy (the launch policy, or direct) |
| `http_proxy` / `https_proxy` / `all_proxy` / `no_proxy` / `npm_config_*` | the launch snapshot, byte for byte |
| `$DSH_HOME/.env` managed block | removed; a `.env` this plugin created is deleted |

A plain shutdown is treated differently on purpose: the managed block stays,
because `persistEnv` exists so the next launch routes before plugins mount. The
plugin tells the two apart by reading the profile manifest — the plugin manager
rewrites it when a bundle is removed or disabled, while a shutdown leaves it
intact.

The profile patch override a settings save writes (`- id: network-proxy …`) is
deliberately **not** touched: plugin code never rewrites the user's profile
patch. It becomes inert once the bundle is gone, and the loader logs a
`patch: entry "network-proxy" not found` warning until it is removed by hand.

卸载或停用该 bundle 时会还原：全局 dispatcher、整套代理环境变量（逐字节恢复启动快照）、以及
`$DSH_HOME/.env` 中本插件写入的区块（若该文件是本插件创建的则删除）。正常退出则保留
区块，因为 `persistEnv` 的意义就是下次启动在插件加载前生效；两者通过读取 profile
清单区分——卸载/停用会先改写清单，正常退出不会。

配置文件里由设置保存写入的 `- id: network-proxy …` 覆盖项不会被插件改动（插件不重写
用户的 profile patch），它会在 bundle 移除后失效，并在被人手工清理前持续输出
`patch: entry "network-proxy" not found` 警告。

## Configuration / 配置

The plugin adds a `network-proxy` settings page. It can also be configured through the profile patch:

```yaml
- id: network-proxy
  name: dsh-proxy-settings
  config:
    mode: custom
    proxyUrl: http://127.0.0.1:7890
    username: ''
    password: ''
    noProxy: localhost,127.0.0.1,::1,.local
    probeUrl: https://api.deepseek.com
    persistEnv: false
```

All config fields are volatile because the harness settings service only exposes volatile fields to its revisioned writer.

### DSH NEXT and `.env`

DSH NEXT resolves a proxy in the Electron shell **before any plugin mounts** (system proxy plus `$DSH_HOME/.env`). This plugin therefore layers on top of that launch policy, and restores it when returning to `system` mode. On NEXT, enabling `persistEnv` writes the chosen proxy into a managed block in `$DSH_HOME/.env` that the plugin owns, so the next launch uses it before the Host and plugins start. The block is removed when the mode leaves `custom` or the switch is turned off; nothing else in the file is touched. The status page reports the runtime flavor, the proxy inherited at launch and the state of the `.env` block.

DSH NEXT 会在插件加载之前由 Electron shell 解析代理（系统代理 + `$DSH_HOME/.env`）。本插件在该启动策略之上叠加，切回 `system` 会恢复原策略。在 NEXT 上勾选 `persistEnv` 后，插件会把所选代理写入 `$DSH_HOME/.env` 中由它管理的区块，使下次启动在宿主和插件加载前就使用代理；关闭后该区块会被移除，文件中的其他内容不受影响。状态页会显示运行时与 `.env` 区块状态。

### Environment-reading consumers / 直接读环境变量的消费者

The global dispatcher alone is not enough: some packages build their own dispatcher from `http_proxy` / `https_proxy` / `npm_config_*` on every request (`dshmarket` is one). This plugin therefore reconciles the whole proxy environment in every mode: `system` restores the byte-for-byte launch snapshot, `custom` clears conflicting `all_proxy` / `npm_config_*` entries, and `direct` removes every proxy variable. Unloading the plugin restores the launch snapshot too. The status route exposes `environment`, which shows what an environment-only consumer would use right now.

仅有全局 dispatcher 不够：有些包每次请求都从 `http_proxy` / `https_proxy` / `npm_config_*` 自建 dispatcher（例如 `dshmarket`）。因此本插件在每种模式下都会同步整套代理环境变量：`system` 逐字节恢复启动快照，`custom` 清除冲突的 `all_proxy` / `npm_config_*`，`direct` 移除全部代理变量。插件卸载时同样恢复启动快照。状态路由的 `environment` 字段展示了仅读环境变量的消费者当前会使用的代理。

## How it works / 实现说明

The plugin resolves `@deepseek-ai/dsh-http-proxy` and `@deepseek-ai/schemastery` **from the running DSH installation** rather than from the profile. This keeps the module state shared with the harness and with `dsh-subprocess`'s child-environment overlay, so the installed policy is authoritative. No npm install or build step is needed; the source is plain ESM.

插件从当前运行的 DSH 安装中解析 `@deepseek-ai/dsh-http-proxy` 与 `@deepseek-ai/schemastery`，而不是把它们装进 profile。这样模块状态与宿主、`dsh-subprocess` 的子进程环境覆盖层保持一致，安装的策略才是生效的那一份。不需要额外 npm 安装或构建步骤，源码就是纯 ESM。

The loader entry id remains `network-proxy` because it is both the loader id and the settings namespace; renaming it would orphan already-saved settings.

## Differences from `dsh-network-proxy`

This is an independent, single-purpose implementation. Compared with the existing `dsh-network-proxy` plugin:

- Ships as plain ESM with no build step and no package dependencies.
- Adds a dedicated read-only status route (`/network-proxy/status`) with a timed connectivity probe and route reporting.
- Ships its own settings page and bilingual locale files instead of installing into a general settings row.
- Works on both DSH Desktop and DSH NEXT, including NEXT's pre-plugin `.env` proxy switch.
- Kept as a standalone repository so it can be reviewed and updated on its own.

## Security note / 安全说明

Installing a plugin executes third-party code with your privileges. This plugin writes process-level proxy environment variables, which affects all outgoing requests of the DSH process. Review the source before installing. Proxy passwords are stored through the harness secret mechanism and are not echoed back to the browser page.

## License

MIT
