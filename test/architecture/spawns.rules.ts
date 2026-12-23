/**
 * What a child process gets: a child never inherits the server's environment. Every start passes
 * an `env` built by `ChildEnv` and `extendEnv: false`, so a secret the person gave Daive reaches
 * only the process it was meant for; and `process.env` is read in two files of the server only,
 * `platform/Config.ts` (the settings of the server) and `platform/ChildEnv.ts` (what a child may
 * see).
 *
 * The `daive` command (`cli/launch.ts`) is the one exception. Its child is the server itself,
 * which is given the environment the person started the command in (their `PATH`, what their
 * Claude Code reads): the server is where that environment stops, each of its own children
 * getting what `ChildEnv` builds. The command holds no secret, and says what the server runs
 * through `serverEnv`, which every one of its starts must pass, or `sandboxServerEnv` for a
 * sandbox, which keeps even less of the person's environment. It also starts the keeper of the
 * person's secrets, which gets next to nothing of it (`keeperEnv`).
 *
 * A plugin's runtime (`src/runtime/`) is the other one. It never runs in the server: it is what
 * runs in a process the plugin started, with the environment `ChildEnv` built for it (a person's
 * script), or in a program it hands to another (an editor's extension host). There it may read its environment and start processes of its own with Node, as any
 * program the person runs. It imports nothing of the server (imports.rules.ts); every other file
 * of a plugin stays under the rules above.
 *
 * These rules read the text of the sources: they see what is written, not what code computes. So
 * a plugin's server and web sides also name every module they import or require by a literal,
 * and hold `process` nowhere but before a `.` (`process.execPath`): a module named by a computed
 * string, or `process` kept under another name, would pass every rule unseen. A plugin is trusted
 * code that runs in the server: the rules keep honest mistakes out, not a plugin that means harm.
 */

import { filesJudged, foldersJudged, type Judged, topsJudged } from "./idle.ts"
import { EMPTY_TOPS, PLUGIN_PLACES, pluginFolders } from "./layout.ts"
import { callsOf, codeOf, foldersIn, importsOf, matchesGlob, type Source } from "./scan.ts"

const PLATFORM = "packages/core/src/server/platform"
export const CHILD_ENV = `${PLATFORM}/ChildEnv.ts`
export const CONFIG = `${PLATFORM}/Config.ts`
const ENV_READERS = [CONFIG, CHILD_ENV]

/**
 * A plugin's runtime: code that never runs in the server (a process the plugin starts, or a
 * program it hands to another). It may
 * import `node:child_process` and read `process.env`.
 */
export const RUNTIME = `${PLUGIN_PLACES}/src/runtime/**`

/** The `daive` command: the one file that starts a process with node's own `spawn`. */
export const LAUNCHER = "packages/core/src/cli/launch.ts"

const READS_PROCESS_ENV = [
  /\bprocess\s*\.\s*env\b/,
  /\bprocess\s*\[\s*"#\d+"\s*\]/,
  /\}\s*=\s*process\b(?!\s*\.)/,
  /\bglobalThis\s*\.\s*process\s*\.\s*env\b/,
]

export const ENV_MESSAGE = "process.env is read only in platform/Config.ts and platform/ChildEnv.ts"

/** The sources of a plugin that run in the server or in a browser: all but its runtime. */
const PLUGIN_SOURCES = `${PLUGIN_PLACES}/src/**`

/** An `import(…)` or `require(…)` whose one argument is not a string literal. */
const COMPUTED_IMPORT = /(?<![.\w$])(?:import|require)\s*\((?!\s*"#\d+"\s*\))/g
/** A `createRequire(…)` used for anything but `.resolve`: a `require` of its own. */
const OWN_REQUIRE = /\bcreateRequire\s*\([^()]*(?:\([^()]*\)[^()]*)*\)(?!\s*\.\s*resolve\b)/g
/** `process` itself, not one of its members: kept, passed or reflected on. */
const PROCESS_HELD = /(?<![.\w$])process\b(?!\s*\.(?!\.))/g

const lineIn = (code: string, index: number): number => code.slice(0, index).split("\n").length

export interface SpawnViolation {
  readonly path: string
  readonly line: number
  readonly message: string
}

/** Every way the sources start a child process or read the environment, against the rules. */
export const spawnViolations = (sources: ReadonlyArray<Source>): ReadonlyArray<SpawnViolation> =>
  sources.flatMap((source) => {
    const { path, text } = source
    const found: SpawnViolation[] = []
    const fail = (line: number, message: string) => found.push({ path, line, message })
    const code = codeOf(text)

    for (const call of callsOf(text, /\bChildProcess\s*\.\s*make\b/)) {
      const args = call.args
      if (args === undefined) {
        fail(call.line, "ChildProcess.make`…` takes no options: use the form that passes env")
      } else if (!/\benv\b/.test(args) || !/[Cc]hildEnv/.test(args)) {
        fail(call.line, "ChildProcess.make must pass `env` built from ChildEnv")
      } else if (!/\bextendEnv\s*:\s*false\b/.test(args)) {
        fail(call.line, "ChildProcess.make must pass `extendEnv: false`")
      }
    }

    if (path === LAUNCHER) {
      for (const call of callsOf(text, /(?<![.\w])spawn\b/)) {
        if (
          !/\benv\s*:/.test(call.args ?? "") ||
          !/\b(?:serverEnv|sandboxServerEnv|keeperEnv)\s*\(/.test(call.args ?? "")
        ) {
          fail(
            call.line,
            "the command starts a process with an `env` built by serverEnv, sandboxServerEnv or keeperEnv",
          )
        }
      }
      return found
    }

    // The environment it reads, and the processes it starts, are those of a child already.
    if (matchesGlob(path, RUNTIME)) return found

    if (matchesGlob(path, PLUGIN_SOURCES)) {
      for (const [pattern, message] of [
        [COMPUTED_IMPORT, "a plugin names each module it imports by a string literal"],
        [OWN_REQUIRE, "a plugin uses createRequire only to resolve a path"],
        [PROCESS_HELD, "a plugin reads process only through one of its members"],
      ] as const) {
        for (const match of code.matchAll(pattern)) fail(lineIn(code, match.index), message)
      }
    }

    for (const ref of importsOf(text)) {
      if (/^(?:node:)?child_process$/.test(ref.specifier)) {
        fail(ref.line, "node:child_process: start a process with ChildProcess.make and ChildEnv")
      }
      if (/^(?:node:)?process$/.test(ref.specifier) && ref.names.includes("env")) {
        if (!ENV_READERS.includes(path)) fail(ref.line, ENV_MESSAGE)
      }
    }

    if (!ENV_READERS.includes(path)) {
      code.split("\n").forEach((row, index) => {
        if (READS_PROCESS_ENV.some((pattern) => pattern.test(row))) fail(index + 1, ENV_MESSAGE)
      })
    }
    return found
  })

/**
 * The folders whose code runs in the server, the command, the sandbox or a browser: every
 * package's and every plugin's sources, the tests next to the code and the harnesses included.
 */
export const scanned = (): ReadonlyArray<string> => [
  ...foldersIn("packages").map((name) => `packages/${name}/src`),
  ...pluginFolders().map((folder) => `${folder}/src`),
]

/**
 * The tops of the workspace that list reads nothing of, and why (`topsJudged`): a top the
 * workspace gains is not left out by saying nothing. `examples` is read for its plugins; a
 * project's config imports the core alone (imports.rules.ts), and what else it holds is data.
 */
export const NOT_SCANNED: Readonly<Record<string, string>> = {
  ...EMPTY_TOPS,
  website:
    "the project's site, built by Astro into static pages: none of its code runs in Daive, the command or the sandbox",
}

/** What the list reads of each top of the workspace (`idle.ts`). */
export const spawnTopsJudged = (
  tops: ReadonlyArray<string>,
  folders: ReadonlyArray<string> = scanned(),
  left: Readonly<Record<string, string>> = NOT_SCANNED,
): ReadonlyArray<Judged> => topsJudged("child processes and the environment", tops, folders, left)

/**
 * What the rules judged (`idle.ts`): the sources of each folder they read, each file they name,
 * and the runtimes their exception is for: an exception over no file is one nobody sees go.
 */
export const spawnsJudged = (
  sources: ReadonlyArray<Source>,
  folders: ReadonlyArray<string> = scanned(),
): ReadonlyArray<Judged> => [
  ...foldersJudged("child processes and the environment", folders, sources),
  ...filesJudged("child processes and the environment name", [...ENV_READERS, LAUNCHER], sources),
  {
    rule: `child processes and the environment, a plugin's runtime: ${RUNTIME}`,
    count: sources.filter((source) => matchesGlob(source.path, RUNTIME)).length,
  },
]
