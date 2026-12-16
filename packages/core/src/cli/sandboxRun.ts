import { take } from "./commands.ts"

/**
 * What `daive sandbox` and `daive happen` decide, apart from what they start: the arguments of
 * the sandbox's entry, what to do once a sandbox's server stopped, and whether the project's run
 * file names a sandbox still running. Pure, but `isAlive`.
 */

/**
 * The code the sandbox's entry exits with when its Devtools ask it to start again on a new home
 * (`RESTART_EXIT_CODE` of `@daive/sandbox`), after writing `{"seed"}` to its `--restart-file`.
 */
export const RESTART_EXIT_CODE = 75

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
  /** The person's options, but `--home`, `--seed`, `--watch` and `--restart-file`. */
  readonly base: ReadonlyArray<string>
  /** `--home`: the one given, or one this run made; `null` lets the sandbox make a temporary one. */
  readonly home: string | null
  /** Whether `home` was made by this run: the sandbox keeps it (`--keep`), the run removes it. */
  readonly made: boolean
  /** `--seed`, `null` for the sandbox's own default. */
  readonly seed: string | null
}

/** The start `given` (the options of `daive sandbox`) asks for, before any restart. */
export const firstStart = (given: ReadonlyArray<string>): SandboxStart => {
  const home = take(given, "--home")
  const seed = take(home.rest, "--seed")
  const base = take(seed.rest, "--restart-file").rest.filter((arg) => arg !== "--watch")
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

/** What follows a sandbox's server that stopped. */
export type AfterExit =
  | { readonly _tag: "Stop" }
  /** `--watch` stopped it for a change of the sources: the same start again. */
  | { readonly _tag: "Reload" }
  /** It asked for a new home seeded with `seed`. */
  | { readonly _tag: "Restart"; readonly seed: string }

/**
 * What follows a server that exited with `code`: `reloading` when the run stopped it to start it
 * again; `restart` the text of its restart file, `null` when there is none.
 */
export const afterExit = (exit: {
  readonly code: number | null
  readonly reloading: boolean
  readonly restart: string | null
}): AfterExit => {
  if (exit.reloading) return { _tag: "Reload" }
  if (exit.code !== RESTART_EXIT_CODE) return { _tag: "Stop" }
  const seed = restartSeedOf(exit.restart)
  return seed === null ? { _tag: "Stop" } : { _tag: "Restart", seed }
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
