import type { Batch } from "../project/index.ts"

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
  /** Whether I may choose the port of the address I open (`--port`). */
  readonly port: boolean
  readonly about: string
}

export const COMMANDS = {
  dev: {
    entry: "main",
    state: true,
    port: true,
    about: "the project, its server started again as its sources change, even after it failed",
  },
  start: {
    entry: "main",
    state: true,
    port: true,
    about: "the project, its interface built once and served by its server",
  },
  build: { entry: null, state: true, port: false, about: "the project's interface, built" },
  setup: {
    entry: null,
    state: true,
    port: false,
    about: "for `daive new`: what the plugins ask (questions), what the vault keeps (secrets)",
  },
  sandbox: {
    entry: "sandbox",
    state: false,
    port: false,
    about: "the project on a home of its own, for trying it (its own options follow)",
  },
  happen: {
    entry: "sandbox",
    state: false,
    port: false,
    about: "a cue happens in the project's running sandbox (its own options follow)",
  },
} as const satisfies Record<string, CommandRow>

export type Command = keyof typeof COMMANDS

/**
 * The two halves of `daive setup`, each a run of its own: `questions` loads the code of the
 * plugins, so it is never the one that reads what I type for the vault.
 */
export const SETUP_STEPS = ["questions", "secrets"] as const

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
  "  --port     dev and start: the port of the address I open (without it, a free one)",
  "",
  "daive sandbox [--home <folder>] [--keep] [--watch] [--built] [--seed <name>] [--pace <ms>]",
  "  --home     the sandbox's home (without it, a temporary folder, removed when it stops)",
  "  --keep     keep the temporary home when it stops",
  "  --watch    start its server again as the project's sources change, even after it failed",
  "  --built    build its interface for production, served by its server: what is measured",
  "  --seed     what a new home is seeded with: empty, ready, heavy, or a seed of the project",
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
  /** `--port`, as given, for a command that opens an address. */
  readonly port: string | null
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
      asked: { command: word, project: project.value, home: null, port: null, rest: project.rest },
    }
  }
  const home = take(project.rest, "--home")
  if (home.bare) return { _tag: "Usage", problem: "--home names a folder." }
  const port = COMMANDS[word].port
    ? take(home.rest, "--port")
    : { value: null, rest: home.rest, bare: false }
  if (port.bare) return { _tag: "Usage", problem: "--port is a number." }
  if (word === "setup") {
    const step = SETUP_STEPS.find((one) => port.rest.length === 1 && one === port.rest[0])
    if (step === undefined) {
      return { _tag: "Usage", problem: `daive setup takes one of ${SETUP_STEPS.join(", ")}.` }
    }
  } else if (port.rest.length > 0) {
    const options = COMMANDS[word].port ? "--project, --home and --port" : "--project and --home"
    return {
      _tag: "Usage",
      problem: `daive ${word} takes ${options} only, not ${port.rest.join(" ")}.`,
    }
  }
  return {
    _tag: "Run",
    asked: {
      command: word,
      project: project.value,
      home: home.value,
      port: port.value,
      rest: port.rest,
    },
  }
}

/** What the command says of a server it starts: nothing else of `DAIVE_*` decides for it. */
export const SERVER_VARIABLES = [
  "DAIVE_PROJECT",
  "DAIVE_HOME",
  "DAIVE_SERVER_PORT",
  "DAIVE_WEB_DIST",
  "DAIVE_WEB_PORT",
] as const

export type ServerVariables = Partial<Record<(typeof SERVER_VARIABLES)[number], string>>

/**
 * The environment of a server the command starts: the one the command has (the person's `PATH`,
 * what their Claude Code reads), with the variables that say what to run set here and only
 * here. One left in the shell (a `DAIVE_WEB_DIST` of another run) never reaches the server. The
 * run's access token is never one of them: it goes over a pipe (`access.ts`).
 */
export const serverEnv = (
  ambient: Readonly<Record<string, string | undefined>>,
  said: ServerVariables,
): Record<string, string | undefined> => {
  const env = { ...ambient }
  for (const name of SERVER_VARIABLES) delete env[name]
  return { ...env, ...said }
}

/** The keeper of the vault: a process of its own, started and never imported. */
export const KEEPER_ENTRY = "../keeper/main.ts"

/** The keeper of a project being installed, likewise. */
export const KEEPER_SETUP_ENTRY = "../keeper/setup.ts"

/** How a machine reaches the network, for the requests the keeper makes. */
const KEEPER_ALLOW: ReadonlyArray<string> = [
  "NODE_EXTRA_CA_CERTS",
  "NODE_USE_SYSTEM_CA",
  "NODE_USE_ENV_PROXY",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
]

/**
 * The environment of the keeper: next to nothing. Never `NODE_OPTIONS`, which would load code of
 * someone else's, or open a debugger, beside my secrets.
 */
export const keeperEnv = (
  ambient: Readonly<Record<string, string | undefined>>,
): Record<string, string> =>
  Object.fromEntries(
    KEEPER_ALLOW.flatMap((name) => {
      const value = ambient[name]
      return value === undefined ? [] : [[name, value]]
    }),
  )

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
 * Why the server starts again for `batch`, to end the line that says so, `null` when it does not.
 * A plugin to load again starts it again too, until the server loads one itself.
 */
export const restartWhyOf = (batch: Batch): string | null => {
  switch (batch._tag) {
    case "None":
      return null
    case "Restart":
      return batch.why
    case "Reload":
      return `${batch.plugins.map(({ id, files }) => `${id} (${files.join(", ")})`).join("; ")} changed`
  }
}
