import { homedir } from "node:os"
import { dirname, join } from "node:path"
import {
  CORE_STATE_NAMES,
  isWithin,
  PROJECT_CONFIG_FILE,
  realPathOf,
  SANDBOX_MARKER_FILE,
} from "@daive/core/composition"
import { Effect, FileSystem, Schema, type Scope } from "effect"

/**
 * The home of a sandbox: a folder of its own, never the person's Daive or
 * Claude Code, and never a project's. A given folder is resolved through the real path of its
 * first existing ancestor (so a link cannot lead elsewhere), and refused when it is, holds or lies
 * inside the person's `~/.daive` or `~/.claude`, is their home folder itself, or is,
 * holds or lies inside a Daive project (a folder with a `daive.config.ts`): a sandbox seeds its
 * home and removes it, and what a person wrote in a project is not its to touch.
 */

/** A folder the sandbox will not take, and why. Said to whoever started it. */
export class SandboxHomeRefused extends Schema.TaggedError<SandboxHomeRefused>()(
  "SandboxHomeRefused",
  { path: Schema.String, reason: Schema.String },
) {
  override get message() {
    return `The sandbox will not use ${this.path}: ${this.reason}`
  }
}

/** The folders of the person a sandbox never touches. */
export interface Guarded {
  /** The person's home folder (`os.homedir()`). */
  readonly userHome: string
}

/** The person's own folders, as `userHome` holds them. */
export const guardedOf = ({ userHome }: Guarded) => ({
  home: userHome,
  daive: join(userHome, ".daive"),
  claude: join(userHome, ".claude"),
})

/** The Daive projects found around a folder: the folders that hold a `daive.config.ts`. */
export interface ProjectsAround {
  /** The nearest one that is the folder or holds it, `null` when it is in none. */
  readonly around: string | null
  /** The first one found under the folder, `null` when it holds none. */
  readonly inside: string | null
}

/** No project around: what a folder far from any is given. */
export const NO_PROJECT: ProjectsAround = { around: null, inside: null }

/** Why the real path `candidate` may not be a sandbox's home, `null` when it may. Pure. */
export const refusalOf = (
  candidate: string,
  real: { readonly home: string; readonly daive: string; readonly claude: string },
  projects: ProjectsAround,
): string | null => {
  if (candidate === real.home) return "it is the home folder of the person."
  for (const [name, guarded] of [
    ["~/.daive", real.daive],
    ["~/.claude", real.claude],
  ] as const) {
    if (isWithin(candidate, guarded)) return `it is or lies inside ${name}.`
    if (isWithin(guarded, candidate)) return `it holds ${name}.`
  }
  if (projects.around === candidate) {
    return `it is a Daive project (it holds a ${PROJECT_CONFIG_FILE}).`
  }
  if (projects.around !== null) return `it lies inside the Daive project ${projects.around}.`
  if (projects.inside !== null) return `it holds the Daive project ${projects.inside}.`
  return null
}

/**
 * The folders a search for projects never enters: a project is never one of a package's files,
 * and git's own folder holds no working file.
 */
const NEVER_A_PROJECT = new Set(["node_modules", ".git"])

/**
 * The Daive projects around the real path `folder`: the nearest folder, itself or above, that
 * holds a `daive.config.ts`, and the first one under it. Links are not followed down: what a link
 * leads to is not in the folder. A folder that cannot be read holds nothing the sandbox can touch.
 */
export const projectsAround = (
  folder: string,
): Effect.Effect<ProjectsAround, never, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const isProject = (path: string) =>
      Effect.orElseSucceed(fs.exists(join(path, PROJECT_CONFIG_FILE)), () => false)

    let around: string | null = null
    for (let at = folder; around === null; at = dirname(at)) {
      if (yield* isProject(at)) around = at
      if (dirname(at) === at) break
    }
    if (around !== null) return { around, inside: null }

    // Breadth first: the project nearest to the folder is the one to name.
    const pending = [folder]
    for (let next = pending.shift(); next !== undefined; next = pending.shift()) {
      const entries = yield* Effect.orElseSucceed(fs.readDirectoryEntries(next), () => [])
      for (const entry of entries.toSorted((a, b) => a.name.localeCompare(b.name))) {
        if (entry.type !== "Directory" || NEVER_A_PROJECT.has(entry.name)) continue
        const path = join(next, entry.name)
        if (yield* isProject(path)) return { around: null, inside: path }
        pending.push(path)
      }
    }
    return NO_PROJECT
  })

/** Checks that `path` may be a sandbox's home; gives its real path. */
export const checkHome = (
  path: string,
  guarded: Guarded = { userHome: homedir() },
): Effect.Effect<string, SandboxHomeRefused, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const own = guardedOf(guarded)
    const real = {
      home: yield* realPathOf(own.home),
      daive: yield* realPathOf(own.daive),
      claude: yield* realPathOf(own.claude),
    }
    const candidate = yield* realPathOf(path)
    // The person's own folders first: one of them, or what holds them, is never searched.
    const theirs = refusalOf(candidate, real, NO_PROJECT)
    if (theirs !== null) return yield* new SandboxHomeRefused({ path, reason: theirs })
    const reason = refusalOf(candidate, real, yield* projectsAround(candidate))
    if (reason !== null) return yield* new SandboxHomeRefused({ path, reason })
    return candidate
  })

/**
 * Why the folder `directory` may not be a sandbox's home for what it holds, `null` when it may:
 * the state of a Daive that is no sandbox's (its pid file, its plugins' data, its sessions,
 * workspaces, settings or secrets, its store's folder, its events' folder or its notifications,
 * without the mark a sandbox leaves: `CORE_STATE_NAMES`). A sandbox would run on that data, and
 * leave its mark there for good.
 */
export const refusalOfState = (
  directory: string,
): Effect.Effect<string | null, never, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const has = (name: string) =>
      Effect.orElseSucceed(fs.exists(join(directory, name)), () => false)
    if (yield* has(SANDBOX_MARKER_FILE)) return null
    for (const name of CORE_STATE_NAMES) {
      if (yield* has(name)) return "it holds the state of a Daive that is not a sandbox."
    }
    return null
  })

/** A sandbox's home, and whether it goes when the sandbox stops. */
export interface SandboxHome {
  readonly directory: string
  readonly temporary: boolean
}

/**
 * The home of a sandbox: `given` once checked, or a new temporary folder (`daive-sandbox-*`),
 * removed when the scope closes unless `keep`.
 */
export const resolveHome = (
  options: { readonly given: string | null; readonly keep: boolean },
  guarded: Guarded = { userHome: homedir() },
): Effect.Effect<SandboxHome, SandboxHomeRefused, FileSystem.FileSystem | Scope.Scope> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    if (options.given !== null) {
      const directory = yield* checkHome(options.given, guarded)
      const reason = yield* refusalOfState(directory)
      if (reason !== null) return yield* new SandboxHomeRefused({ path: options.given, reason })
      yield* Effect.orDie(fs.makeDirectory(directory, { recursive: true }))
      return { directory, temporary: false }
    }
    const made = options.keep
      ? yield* Effect.orDie(fs.makeTempDirectory({ prefix: "daive-sandbox-" }))
      : yield* Effect.orDie(fs.makeTempDirectoryScoped({ prefix: "daive-sandbox-" }))
    // The temporary folder too: a machine whose temporary folder is the person's would be odd.
    const directory = yield* checkHome(made, guarded)
    return { directory, temporary: true }
  })
