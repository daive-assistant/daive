/**
 * code-server beside the conversation: where its files are, the arguments it is started with, and
 * what its version says. Pure.
 *
 * The flags `--reconnection-grace-time`, `--idle-timeout-seconds`, `--session-socket` and
 * `--socket-mode`, and `MIN_CODE_SERVER`, are written as the spec gives them, not verified: the
 * author checks `code-server --help | grep -e reconnection -e idle-timeout -e session-socket -e
 * socket-mode` before trusting them (« Risques »). A flag code-server refuses keeps it from starting.
 */

/** The names of the cookies the door lets through to code-server: its own, and VS Code's. */
export const CODE_SERVER_COOKIES: ReadonlyArray<string> = ["vscode-*", "code-server*"]

/** How long code-server keeps a window it lost, and how long it waits alone: a net under Daive's. */
export const CODE_SERVER_NET_SECONDS = 3 * 60 * 60

/** The files of code-server beside the conversation. */
export interface BesidePaths {
  /** `<dataDirectory>/code-server.yaml`: written by Daive, with no secret. */
  readonly config: string
  /** `<dataDirectory>/user-data`: its profile. */
  readonly userData: string
  /** `<dataDirectory>/extensions`. */
  readonly extensions: string
  /** `<rdv>/<8 hex>/editor.sock`: where it listens, behind the door. */
  readonly editorSocket: string
  /** `<rdv>/<8 hex>/ipc.sock`: its session socket. */
  readonly ipcSocket: string
}

/** The files of code-server in the plugin's `dataDirectory`, its sockets in this Daive's folder of the rendezvous. */
export const besidePathsOf = (
  dataDirectory: string,
  sockets: { readonly editor: string; readonly ipc: string },
): BesidePaths => ({
  config: `${dataDirectory}/code-server.yaml`,
  userData: `${dataDirectory}/user-data`,
  extensions: `${dataDirectory}/extensions`,
  editorSocket: sockets.editor,
  ipcSocket: sockets.ipc,
})

/** `code-server.yaml`: without it, code-server writes one with a password in `~/.config`. */
export const CODE_SERVER_YAML =
  "# Written by Daive. No secret: code-server listens on a Unix socket, behind Daive's door.\nauth: none\n"

/** What `code-server` is started with, beside the conversation. */
export const serveArgsOf = (paths: BesidePaths): ReadonlyArray<string> => [
  "--config",
  paths.config,
  "--auth",
  "none",
  "--socket",
  paths.editorSocket,
  "--socket-mode",
  "600",
  "--session-socket",
  paths.ipcSocket,
  "--user-data-dir",
  paths.userData,
  "--extensions-dir",
  paths.extensions,
  "--disable-telemetry",
  "--disable-update-check",
  "--disable-workspace-trust",
  "--disable-proxy",
  "--disable-getting-started-override",
  "--ignore-last-opened",
  "--reconnection-grace-time",
  String(CODE_SERVER_NET_SECONDS),
  "--idle-timeout-seconds",
  String(CODE_SERVER_NET_SECONDS),
]

/** What asks its version: with `--config`, so that it writes nothing in `~/.config`. */
export const versionArgsOf = (paths: BesidePaths): ReadonlyArray<string> => [
  "--config",
  paths.config,
  "--version",
]

/** What adds the Daive extension to its profile, replacing one of the same version. */
export const installArgsOf = (paths: BesidePaths, vsix: string): ReadonlyArray<string> => [
  "--config",
  paths.config,
  "--user-data-dir",
  paths.userData,
  "--extensions-dir",
  paths.extensions,
  "--install-extension",
  vsix,
  "--force",
]

/**
 * The version `code-server --version` printed (`4.96.4 4b8b6a3… with Code 1.96.4`): its first
 * `x.y.z`, `null` when there is none.
 */
export const serverVersionOf = (printed: string): string | null =>
  /\b(\d+\.\d+\.\d+)\b/.exec(printed)?.[1] ?? null

/** Whether the version `found` comes before `needed` (`x.y.z`, numbers compared one by one). */
export const isOlder = (found: string, needed: string): boolean => {
  const a = found.split(".").map((part) => Number.parseInt(part, 10) || 0)
  const b = needed.split(".").map((part) => Number.parseInt(part, 10) || 0)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x !== y) return x < y
  }
  return false
}

/**
 * What VS Code beside the conversation starts with, in `user-data/Machine/settings.json`, which
 * Daive owns. (The keys my own settings fix are left out once they are copied, step 6.)
 */
export const BESIDE_DEFAULTS: Readonly<Record<string, unknown>> = {
  "chat.disableAIFeatures": true,
  "workbench.startupEditor": "none",
  "workbench.activityBar.location": "top",
  "window.autoDetectColorScheme": true,
}

/** `Machine/settings.json`, from the defaults. */
export const machineSettingsOf = (defaults: Readonly<Record<string, unknown>>): string =>
  `${JSON.stringify(defaults, null, 2)}\n`

/**
 * The path a page frames `folder` at, behind the door: its secret, then code-server's own
 * `?folder=`. The page puts it after `http://<its own host name>:<port>`.
 */
export const framePathOf = (secret: string, folder: string): string =>
  `/${secret}/?folder=${encodeURIComponent(folder)}`

/** The places of `code-server` outside the `PATH`, looked at in `production` only. */
export const serverPlacesOf = (home: string | undefined): ReadonlyArray<string> => [
  "/opt/homebrew/bin/code-server",
  "/usr/local/bin/code-server",
  ...(home?.startsWith("/") === true ? [`${home}/.local/bin/code-server`] : []),
]
