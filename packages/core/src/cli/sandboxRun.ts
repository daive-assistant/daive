import { linkSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { take } from "./commands.ts"

/**
 * What `daive sandbox` and `daive happen` decide, apart from what they start: the arguments of
 * the sandbox's entry, what to do once a server of a run stopped (`daive dev`'s too), and whether
 * the project's run file names a sandbox still running. Pure, but `isAlive` and `claimRunFile`,
 * which writes it.
 */

/**
 * The code the sandbox's entry exits with when its Devtools ask it to start again on a new home
 * (`RESTART_EXIT_CODE` of `@daive/sandbox`), after writing `{"seed"}` to its `--restart-file`.
 */
export const RESTART_EXIT_CODE = 75

/**
 * `daive sandbox --built`: its interface built for production and served by its server, as an
 * installed shell always is; the launcher's alone, never handed to the sandbox's entry.
 */
export const BUILT_FLAG = "--built"

/**
 * The arguments of `happen` for the sandbox's entry: the cue and its options as given, and the
 * project's run file (`state`) unless the person names the sandbox themselves (`--url`, `--state`).
 */
export const happenArgs = (rest: ReadonlyArray<string>, state: string): ReadonlyArray<string> => {
  const named = rest.some((arg) => /^--(?:state|url)(?:=|$)/.test(arg))
  return ["happen", ...rest, ...(named ? [] : ["--state", state])]
}

/** What a sandbox is started with, beside its ports: the person's options, its home, its seed. */
export interface SandboxStart {
  /** The person's options, but `--home`, `--seed`, `--watch`, `--built` and `--restart-file`. */
  readonly base: ReadonlyArray<string>
  /** `--home`: the one given, or one this run made; `null` lets the sandbox make a temporary one. */
  readonly home: string | null
  /** Whether `home` was made by this run: the sandbox keeps it (`--keep`), the run removes it. */
  readonly made: boolean
  /** `--seed`, `null` for the sandbox's own default. */
  readonly seed: string | null
}

/**
 * Why the options of `daive sandbox` are refused: one names what the launcher chooses itself and
 * writes in the project's run file (its ports, where its interface is built), which a second value
 * would contradict, or how it hands its server the run's access token. `null` when none does.
 */
export const launcherOwnedRefusal = (given: ReadonlyArray<string>): string | null => {
  const owned = given.find((arg) =>
    /^--(?:port|web-port|vault-port|web-dist|access-pipe)(?:=|$)/.test(arg),
  )
  if (owned === undefined) return null
  const name = owned.split("=")[0] ?? owned
  if (name === "--access-pipe") {
    return "daive sandbox hands its server the run's access token itself: --access-pipe is not an option of yours."
  }
  return `daive sandbox chooses ${name} itself: set DAIVE_SANDBOX_SERVER_PORT or DAIVE_SANDBOX_WEB_PORT to pick its ports.`
}

/** The start `given` (the options of `daive sandbox`) asks for, before any restart. */
export const firstStart = (given: ReadonlyArray<string>): SandboxStart => {
  const home = take(given, "--home")
  const seed = take(home.rest, "--seed")
  const base = take(seed.rest, "--restart-file").rest.filter(
    (arg) => arg !== "--watch" && arg !== BUILT_FLAG,
  )
  return { base, home: home.value, made: false, seed: seed.value }
}

/** The arguments of the sandbox's entry for `start`, after its ports and `--restart-file`. */
export const startArgs = (start: SandboxStart): ReadonlyArray<string> => [
  ...start.base,
  ...(start.home === null ? [] : ["--home", start.home]),
  ...(start.made && !start.base.includes("--keep") ? ["--keep"] : []),
  ...(start.seed === null ? [] : ["--seed", start.seed]),
]

/**
 * The start after a restart on `seed`: always a new home, never the one given. `home` is one this
 * run made for it (a watched sandbox keeps its home across its reloads), `null` to let the
 * sandbox make a temporary one.
 */
export const restartOf = (
  previous: SandboxStart,
  seed: string,
  home: string | null,
): SandboxStart => ({ base: previous.base, home, made: home !== null, seed })

/** The seed a restart file says (`{"seed"}`), `null` when it says none. */
export const restartSeedOf = (text: string | null): string | null => {
  if (text === null) return null
  try {
    const read: unknown = JSON.parse(text)
    if (typeof read !== "object" || read === null) return null
    const seed: unknown = (read as { readonly seed?: unknown }).seed
    return typeof seed === "string" && seed !== "" ? seed : null
  } catch {
    return null
  }
}

/**
 * The code a server exits with once interrupted (Ctrl-C, `SIGTERM`): someone asked it to stop. A
 * run that ends while it has no server, asked to, ends with it too.
 */
export const INTERRUPTED_EXIT_CODE = 130

/** What follows a server of a run that stopped. */
export type AfterExit =
  | { readonly _tag: "Stop" }
  /** The run stopped it for a change of the sources: the same start again. */
  | { readonly _tag: "Reload" }
  /** It asked for a new home seeded with `seed`. */
  | { readonly _tag: "Restart"; readonly seed: string }
  /** It failed by itself while the run watches its sources: started again at their next change. */
  | { readonly _tag: "Wait" }

/**
 * The signals that ask a process to stop (a terminal's Ctrl-C, `kill`, a closed terminal): a
 * server they killed was stopped. Any other (`SIGABRT` of a heap out of memory, `SIGSEGV`,
 * `SIGKILL`) is a crash.
 */
const STOPPING_SIGNALS: ReadonlySet<string> = new Set(["SIGINT", "SIGTERM", "SIGHUP"])

/**
 * What follows a server that exited with `code`, or was killed by `signal`: `reloading` when the
 * run stopped it to start it again; `restart` the text of its restart file, `null` when there is
 * none; `watching` when the run watches its sources; `stopping` once the run was asked to stop. A
 * run that watches outlives a server that failed (a syntax error while I edit, a crash), never one
 * that stopped well or was stopped.
 */
export const afterExit = (exit: {
  readonly code: number | null
  readonly signal: string | null
  readonly reloading: boolean
  readonly restart: string | null
  readonly watching: boolean
  readonly stopping: boolean
}): AfterExit => {
  if (exit.stopping) return { _tag: "Stop" }
  if (exit.reloading) return { _tag: "Reload" }
  const seed = exit.code === RESTART_EXIT_CODE ? restartSeedOf(exit.restart) : null
  if (seed !== null) return { _tag: "Restart", seed }
  const failed =
    exit.code === null
      ? exit.signal !== null && !STOPPING_SIGNALS.has(exit.signal)
      : exit.code !== 0 && exit.code !== INTERRUPTED_EXIT_CODE
  return exit.watching && failed ? { _tag: "Wait" } : { _tag: "Stop" }
}

/** What a run file of a sandbox says of who wrote it. */
export interface SandboxRunFile {
  readonly pid: number
  readonly webUrl: string | null
}

/** The run file `text` (`.daive-sandbox.json`), `null` when it cannot be read. */
export const sandboxRunOf = (text: string | null): SandboxRunFile | null => {
  if (text === null) return null
  try {
    const read: unknown = JSON.parse(text)
    if (typeof read !== "object" || read === null) return null
    const { pid, webUrl } = read as { readonly pid?: unknown; readonly webUrl?: unknown }
    if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return null
    return { pid, webUrl: typeof webUrl === "string" ? webUrl : null }
  } catch {
    return null
  }
}

/**
 * The sandbox the run file `text` names, when it still runs: one sandbox of a project at a time,
 * as they would share the file. A file whose writer is gone (stopped without its cleanup) or that
 * cannot be read names none, and is written over.
 */
export const runningSandbox = (
  text: string | null,
  isAlive: (pid: number) => boolean,
): SandboxRunFile | null => {
  const run = sandboxRunOf(text)
  return run !== null && isAlive(run.pid) ? run : null
}

/** Why a second sandbox of a project is refused, in its own words. */
export const alreadyRunning = (run: SandboxRunFile, file: string): string =>
  `A sandbox of this project already runs (pid ${run.pid}${run.webUrl === null ? "" : `, ${run.webUrl}`}): stop it first. If it is gone, remove ${file}.`

/** Whether the process `pid` runs: one this user may not signal runs too. */
export const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

const readText = (file: string): string | null => {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return null
  }
}

/** How many times a run file left by a sandbox that is gone is set aside before giving up. */
const CLAIM_TRIES = 5

/**
 * Writes the run file `file` with `content` for the process `pid`, unless another sandbox of the
 * project runs; gives why not, `null` once written. The file appears whole or not at all (a link
 * to a file written first, which fails when one is there): two started at once never both pass,
 * and a reader never sees it half written. One whose writer is gone, or that cannot be read, is
 * set aside by a rename, which takes whatever is there at that instant: when that is not the file
 * judged gone (another starter's, made in between), it is put back and this start refused.
 */
export const claimRunFile = (
  file: string,
  content: string,
  pid: number,
  alive: (pid: number) => boolean,
): string | null => {
  const own = `${file}.${pid}.new`
  const aside = `${file}.${pid}.gone`
  const starting = `Another sandbox of this project is starting: stop it first. If it is gone, remove ${file}.`
  writeFileSync(own, content)
  try {
    for (let attempt = 0; attempt < CLAIM_TRIES; attempt++) {
      try {
        linkSync(own, file)
        return null
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
      }
      const judged = readText(file)
      const running = runningSandbox(judged, alive)
      if (running !== null) return alreadyRunning(running, file)
      try {
        renameSync(file, aside)
      } catch {
        // Set aside by another starter already: try again.
        continue
      }
      if (readText(aside) !== judged) {
        try {
          linkSync(aside, file)
        } catch {
          // Yet another took the place meanwhile: theirs stays.
        }
        return starting
      }
      rmSync(aside, { force: true })
    }
    return starting
  } finally {
    rmSync(own, { force: true })
    rmSync(aside, { force: true })
  }
}
