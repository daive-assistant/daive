/**
 * The commands of `daive`, as a table: what each one is, and which entry point of the server it
 * starts. Pure: the table is what a test reads to hold that only `dev` and `start` ever reach the
 * real entry point, the one that will compose the real Claude Code.
 */

/** An entry point of the server: started as a process, never imported. */
export type ServerEntry = "main" | "sandbox"

/**
 * The module each entry point is. `main` is this package's own file, found from this one;
 * `sandbox` is the entry of `@daive/sandbox`, resolved from the project, which depends on it to
 * run one.
 */
export const ENTRIES: Readonly<Record<ServerEntry, string>> = {
  main: "../server/main.ts",
  sandbox: "@daive/sandbox/main",
}

/**
 * Where the module `relative` (an entry of `ENTRIES` written as a source, `../server/main.ts`) is
 * for the module `running` (its `import.meta.url`): of the same kind as it. From the sources, the
 * source; from an installed package, which holds only what was built (`dist/**\/*.js`), the
 * built file beside it. Pure.
 */
export const entryUrlOf = (relative: string, running: string): URL => {
  const extension = /\.[cm]?[jt]s$/.exec(new URL(running).pathname)?.[0] ?? ".ts"
  return new URL(relative.replace(/\.ts$/, extension), running)
}

/**
 * The sandbox's Devtools, as the project resolves them: the interface of a sandbox is built with
 * them (`WebOptions.devtools`), every other interface without.
 */
export const SANDBOX_DEVTOOLS = "@daive/sandbox/web"

interface CommandRow {
  /** The entry point it starts, `null` when it starts no server. */
  readonly entry: ServerEntry | null
  /** Whether it runs on the project's state (`--home`), which only the real app has. */
  readonly state: boolean
  readonly about: string
}

export const COMMANDS = {
  dev: {
    entry: "main",
    state: true,
    about: "the project, its server started again as its sources change",
  },
  start: {
    entry: "main",
    state: true,
    about: "the project, its interface built once and served by its server",
  },
  build: { entry: null, state: true, about: "the project's interface, built" },
  sandbox: {
    entry: "sandbox",
    state: false,
    about: "the project on a home of its own, for trying it (its own options follow)",
  },
  happen: {
    entry: "sandbox",
    state: false,
    about: "a cue happens in the project's running sandbox (its own options follow)",
  },
} as const satisfies Record<string, CommandRow>

export type Command = keyof typeof COMMANDS

const isCommand = (word: string): word is Command => Object.hasOwn(COMMANDS, word)

/** The entry point `command` starts, `null` when it starts no server. */
export const entryOf = (command: Command): ServerEntry | null => COMMANDS[command].entry

export const USAGE = [
  "daive <command> [--project <folder>] [--home <folder>]",
  "",
  ...Object.entries(COMMANDS).map(([name, { about }]) => `  ${name.padEnd(10)} ${about}`),
  "",
  "  --project  the project's folder (without it, the nearest daive.config.ts from here up)",
  "  --home     where Daive keeps its state (without it, DAIVE_HOME, else <project>/.daive)",
  "",
  "daive sandbox [--home <folder>] [--keep] [--watch] [--seed <name>] [--pace <ms>]",
  "  --home     the sandbox's home (without it, a temporary folder, removed when it stops)",
  "  --keep     keep the temporary home when it stops",
  "  --watch    start its server again as the project's sources change",
  "  --seed     what a new home is seeded with: empty, ready, or a seed of the project",
  "  --pace     the milliseconds before each step of the scripted Claude Code",
  "",
  "daive happen <cue> [--args <json>] [--url <url> | --state <file>]",
  "  the sandbox the project runs (its .daive-sandbox.json), unless --url or --state names another",
].join("\n")

/** `args` without the option `name` (`--name value`, `--name=value`), and its last value. */
export const take = (
  args: ReadonlyArray<string>,
  name: string,
): {
  readonly value: string | null
  readonly rest: ReadonlyArray<string>
  readonly bare: boolean
} => {
  const rest: Array<string> = []
  let value: string | null = null
  let bare = false
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? ""
    if (arg === name) {
      const next = args[index + 1]
      if (next === undefined || next.startsWith("--")) bare = true
      else {
        value = next
        index++
      }
    } else if (arg.startsWith(`${name}=`)) value = arg.slice(name.length + 1)
    else rest.push(arg)
  }
  return { value, rest, bare }
}

/** What was asked of `daive`. */
export interface Asked {
  readonly command: Command
  /** `--project`, as given. */
  readonly project: string | null
  /** `--home`, as given, for a command that runs on the project's state. */
  readonly home: string | null
  /** What follows, for the entry point: a sandbox and `happen` keep their own options, `--home` too. */
  readonly rest: ReadonlyArray<string>
}

export type Parsed =
  | { readonly _tag: "Run"; readonly asked: Asked }
  /** `problem` is `null` when the usage itself was asked for. */
  | { readonly _tag: "Usage"; readonly problem: string | null }

/** Reads the arguments of `daive` (without `node` and the script). */
export const parse = (argv: ReadonlyArray<string>): Parsed => {
  const [word, ...given] = argv
  if (word === undefined || word === "--help" || word === "-h" || word === "help") {
    return { _tag: "Usage", problem: null }
  }
  if (!isCommand(word)) return { _tag: "Usage", problem: `daive knows no command "${word}".` }
  const project = take(given, "--project")
  if (project.bare) return { _tag: "Usage", problem: "--project names a folder." }
  if (!COMMANDS[word].state) {
    return {
      _tag: "Run",
      asked: { command: word, project: project.value, home: null, rest: project.rest },
    }
  }
  const home = take(project.rest, "--home")
  if (home.bare) return { _tag: "Usage", problem: "--home names a folder." }
  if (home.rest.length > 0) {
    return {
      _tag: "Usage",
      problem: `daive ${word} takes --project and --home only, not ${home.rest.join(" ")}.`,
    }
  }
  return {
    _tag: "Run",
    asked: { command: word, project: project.value, home: home.value, rest: home.rest },
  }
}

/** What the command says of a server it starts: nothing else of `DAIVE_*` decides for it. */
export const SERVER_VARIABLES = [
  "DAIVE_PROJECT",
  "DAIVE_HOME",
  "DAIVE_SERVER_PORT",
  "DAIVE_WEB_DIST",
  "DAIVE_WEB_PORT",
  // The access token of the run: the server takes it out of its environment as it starts.
  "DAIVE_ACCESS_TOKEN",
] as const

export type ServerVariables = Partial<Record<(typeof SERVER_VARIABLES)[number], string>>

/**
 * The environment of a server the command starts: the one the command has (the person's `PATH`,
 * what their Claude Code reads), with the four variables that say what to run set here and only
 * here. One left in the shell (a `DAIVE_WEB_DIST` of another run, an access token) never reaches
 * the server.
 */
export const serverEnv = (
  ambient: Readonly<Record<string, string | undefined>>,
  said: ServerVariables,
): Record<string, string | undefined> => {
  const env = { ...ambient }
  for (const name of SERVER_VARIABLES) delete env[name]
  return { ...env, ...said }
}

/**
 * What a sandbox server keeps of the command's environment: where things are and who runs it,
 * never an account or a credential (`ANTHROPIC_*`, `CLAUDE_*`, a cloud's, a token). A sandbox
 * reaches no service: what it runs is scripted, and its children get an isolated environment.
 */
const SANDBOX_ALLOW: ReadonlyArray<string | RegExp> = [
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TMPDIR",
  "TZ",
  "LANG",
  /^LC_/,
  "TERM",
  "NO_COLOR",
  "FORCE_COLOR",
  /^DAIVE_SANDBOX_/,
]

/** The environment of a sandbox server: `SANDBOX_ALLOW` of the command's, and what it says. */
export const sandboxServerEnv = (
  ambient: Readonly<Record<string, string | undefined>>,
  said: ServerVariables,
): Record<string, string | undefined> => {
  const env: Record<string, string> = {}
  for (const [name, value] of Object.entries(serverEnv(ambient, {}))) {
    const allowed = SANDBOX_ALLOW.some((rule) =>
      typeof rule === "string" ? rule === name : rule.test(name),
    )
    if (value !== undefined && allowed) env[name] = value
  }
  return { ...env, ...said }
}

/**
 * Whether a change of `file` (a path inside a watched folder) may change what a server runs: a
 * source, outside what only the browser loads, the tests, what is built and what is installed.
 * A hidden file or folder never is: the run files the command writes in the project
 * (`.daive-sandbox.json`, `.daive-dev.json`) would otherwise start the server again at once.
 */
export const isServerSource = (file: string): boolean => {
  const path = file.replaceAll("\\", "/")
  if (!/\.(ts|json|ya?ml)$/.test(path)) return false
  if (/(^|\/)\./.test(path)) return false
  if (/(^|\/)(node_modules|web|test|dist)\//.test(path)) return false
  return !/\.test\.tsx?$/.test(path)
}
