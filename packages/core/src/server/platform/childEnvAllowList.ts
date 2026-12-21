/**
 * What a child process may see of the server's environment. Pure: the layers of `ChildEnv.ts`
 * read the environment once and give it here.
 */

/** An environment as the process has it: a variable may be absent. */
export type Environment = Readonly<Record<string, string | undefined>>

/** What every child gets: where things are, who and where it runs, how to reach the network. */
export const BASE_ALLOW: ReadonlyArray<string | RegExp> = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TMPDIR",
  "TZ",
  "LANG",
  /^LC_/,
  /^XDG_/,
  "SSH_AUTH_SOCK",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  /^(http|https|no)_proxy$/,
  "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
]

/** Claude Code also reads its account, its provider's credentials and its own settings. */
export const CLAUDE_CODE_ALLOW: ReadonlyArray<string | RegExp> = [
  ...BASE_ALLOW,
  /^ANTHROPIC_/,
  /^CLAUDE_/,
  /^AWS_/,
  /^GOOGLE_/,
  /^VERTEX_/,
  "CLOUD_ML_REGION",
]

const allowed = (name: string, allow: ReadonlyArray<string | RegExp>) =>
  allow.some((rule) => (typeof rule === "string" ? rule === name : rule.test(name)))

/**
 * `extra` without any name `BASE_ALLOW` covers (`PATH` first): what a caller adds to a child's
 * environment never replaces what the base holds, a `PATH` with relative folders least of all.
 */
export const beyondBase = (extra: Environment): Record<string, string> => {
  const kept: Record<string, string> = {}
  for (const [name, value] of Object.entries(extra)) {
    if (value !== undefined && !allowed(name, BASE_ALLOW)) kept[name] = value
  }
  return kept
}

/**
 * The absolute folders of `path`. A relative one (`./node_modules/.bin`, which `pnpm exec` puts
 * first) or an empty one (the current folder) is found from the child's own folder: a worktree
 * whose branch commits `node_modules/.bin/git` would run in place of git.
 */
export const absolutePath = (path: string): string =>
  path
    .split(":")
    .filter((folder) => folder.startsWith("/"))
    .join(":")

/** The variables of `env` that `allow` names, and only those; `PATH` without relative folders. */
export const pick = (
  env: Environment,
  allow: ReadonlyArray<string | RegExp>,
): Record<string, string> => {
  const picked: Record<string, string> = {}
  for (const [name, value] of Object.entries(env)) {
    if (value !== undefined && allowed(name, allow)) {
      picked[name] = name === "PATH" ? absolutePath(value) : value
    }
  }
  return picked
}

/**
 * What Claude Code always gets, whatever the server's environment: the SDK's entrypoint as its own
 * (a server started from a Claude Code session would otherwise pass `cli`), and no call of a tool
 * of Daive sent to the background on its own (`core_launch` waits for my card). Neither is a secret.
 */
export const CLAUDE_CODE_FORCED: Readonly<Record<string, string>> = {
  CLAUDE_CODE_ENTRYPOINT: "sdk-ts",
  CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: "0",
}

/** Claude Code's environment: what is allowed of the server's, and `CLAUDE_CODE_FORCED`. */
export const claudeCodeEnvOf = (env: Environment): Record<string, string> => ({
  ...pick(env, CLAUDE_CODE_ALLOW),
  ...CLAUDE_CODE_FORCED,
})

/**
 * Config git is forced to take, whatever the repository or the person's config says: no hook runs,
 * no fsmonitor starts (`GIT_CONFIG_COUNT`, read after every config file).
 */
export const FORCED_GIT_CONFIG: ReadonlyArray<readonly [string, string]> = [
  ["core.hooksPath", "/dev/null"],
  ["core.fsmonitor", "false"],
  ["core.untrackedCache", "false"],
]

/** Git's environment from `base`: no `GIT_*` of the server, no prompt, C messages, forced config. */
export const gitEnvOf = (
  base: Readonly<Record<string, string>>,
  extra: Readonly<Record<string, string>> = {},
): Record<string, string> => {
  const env: Record<string, string> = {}
  for (const [name, value] of Object.entries(base)) {
    if (!name.startsWith("GIT_")) env[name] = value
  }
  Object.assign(env, extra, {
    LC_ALL: "C",
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_COUNT: String(FORCED_GIT_CONFIG.length),
  })
  FORCED_GIT_CONFIG.forEach(([key, value], index) => {
    env[`GIT_CONFIG_KEY_${index}`] = key
    env[`GIT_CONFIG_VALUE_${index}`] = value
  })
  return env
}

/** The system's own folders: no package manager installs there. */
const SYSTEM_FOLDERS = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"]

/**
 * The `PATH` of an isolated child (sandbox, tests): `binFolder`, which holds links to the running
 * node and to git, then the system's folders. Never the person's own folders (Homebrew's,
 * `/usr/local/bin`, node's), where a real `claude` is installed.
 */
export const isolatedPath = (binFolder: string): string => [binFolder, ...SYSTEM_FOLDERS].join(":")

/** The programs an isolated child may find outside the system's folders. */
export const ISOLATED_PROGRAMS = ["node", "git"] as const

/** What an isolated `PATH` must never reach: the real Claude Code. */
export const FORBIDDEN_PROGRAMS = ["claude"] as const

/** Who commits in an isolated home: never the person. */
export const ISOLATED_GIT_IDENTITY: Readonly<Record<string, string>> = {
  GIT_AUTHOR_NAME: "Daive Sandbox",
  GIT_AUTHOR_EMAIL: "sandbox@daive.invalid",
  GIT_COMMITTER_NAME: "Daive Sandbox",
  GIT_COMMITTER_EMAIL: "sandbox@daive.invalid",
}
