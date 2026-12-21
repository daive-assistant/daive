import {
  CLOCK_FILE_NAME,
  CLOCK_FILE_VERSION,
  ClockFile,
  isolatedUserHome,
  PLAYED_FILE_NAME,
  PlayedFile,
  RUNS_FOLDER,
  RUNS_INDEX_FILE,
  SESSIONS_FILE_NAME,
  SessionsFile,
} from "@daive/core/composition"
import { Run, RunIndexLine, type SeedInfo, UserMessage, WorkspaceId } from "@daive/sdk/contracts"
import type { RepoSpec } from "@daive/sdk/sandbox"
import { Effect, FileSystem, Path, Schema } from "effect"
import { parse as parseYaml } from "yaml"
import {
  HEAVY,
  type HeavyShape,
  heavyRuns,
  heavySessions,
  READY_WORKSPACE,
  readyPresence,
} from "./coreSeeds.ts"
import { SandboxUsageError, SEED_NAME, SEED_PROFILES, type SeedProfile } from "./SandboxOptions.ts"

/**
 * The seeds of the sandbox: a named world a new sandbox starts from. The bases `empty` and `ready`
 * are seeds of their own; any folder of the project's `fixtures/seeds/` holding a `seed.yaml` is
 * one too: its base, the cues played on it, a `files/` folder copied into the home for what no cue
 * makes, and a `repos/` folder of the git repositories it makes in place of the core's. Plugins
 * never learn a seed's name: they seed the base, then the sandbox plays the seed's cues through
 * the same path as `Happen`.
 */

/** Where the seeds are, from the root of the project. */
export const SEEDS_FOLDER = "fixtures/seeds"
/** The folder of the seeds of the project whose folder is `root`. */
export const seedsFolderOf = (root: string): string => `${root}/${SEEDS_FOLDER}`

/** A seed's declaration, in its folder. */
export const SEED_YAML = "seed.yaml"
/** What a seed copies into the home, in its folder. */
export const SEED_FILES = "files"
/** The repositories a seed makes, in its folder: one folder each. */
export const SEED_REPOS = "repos"
/** A repository's declaration, in its folder under `repos/`. */
export const REPO_YAML = "repo.yaml"

/** A cue a seed plays: `<plugin>/<name>`, with the arguments its schema decodes. */
export const SeedCue = Schema.Struct({
  cue: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/)),
  args: Schema.optionalKey(Schema.Unknown),
})
export type SeedCue = typeof SeedCue.Type

/** `seed.yaml` v1. */
export const SEED_FILE_VERSION = 1
export const SeedFile = Schema.Struct({
  version: Schema.Literal(1),
  base: Schema.Literals(SEED_PROFILES),
  /** Played in order, after the base's seeds. */
  cues: Schema.optionalKey(Schema.Array(SeedCue)),
})
export type SeedFile = typeof SeedFile.Type

/**
 * `repos/<name>/repo.yaml` v1: a repository of the seed. Its first commit is the tree of `main/`;
 * each branch is cut from it, the files of `branches/<branch>/` written over main's; then each
 * `later` commit lands on main, the files of `later/<name>/` written over it.
 */
export const RepoFile = Schema.Struct({
  version: Schema.Literal(1),
  /** The group of its remote: `team` when absent. */
  group: Schema.optionalKey(Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]*$/))),
  /** The workspace it is added as, under that name; none when absent. */
  workspace: Schema.optionalKey(WorkspaceId),
  /** The message of its first commit. */
  message: Schema.optionalKey(Schema.String),
  branches: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        name: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9._-]*$/)),
        message: Schema.optionalKey(Schema.String),
        /** Pushed to its remote: `true` when absent. */
        pushed: Schema.optionalKey(Schema.Boolean),
      }),
    ),
  ),
  later: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        name: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9._-]*$/)),
        message: Schema.String,
      }),
    ),
  ),
})
export type RepoFile = typeof RepoFile.Type

/** A repository of a seed: what makes it, and the workspace it is added as. */
export interface SeedRepo {
  readonly spec: RepoSpec
  readonly workspace: string | null
}

/** A seed, as a sandbox starts from it. */
export interface Seed {
  readonly name: string
  readonly base: SeedProfile
  readonly cues: ReadonlyArray<SeedCue>
  /** Its `files/` folder, when it has one. */
  readonly files: string | null
  /** The repositories of its `repos/` folder, made in place of the core's; `null` without one. */
  readonly repos: ReadonlyArray<SeedRepo> | null
}

/** A base, as a seed: nothing of its own. */
export const baseSeed = (base: SeedProfile): Seed => ({
  name: base,
  base,
  cues: [],
  files: null,
  repos: null,
})

/** `text` as YAML, decoded by `schema`; unknown keys are refused, so that a typo does not pass. */
const decodeYaml = <A, I>(schema: Schema.Codec<A, I>, text: string): Effect.Effect<A, string> =>
  Effect.try({ try: (): unknown => parseYaml(text), catch: (error) => String(error) }).pipe(
    Effect.flatMap((raw) =>
      Schema.decodeUnknownEffect(schema)(raw, { onExcessProperty: "error" }).pipe(
        Effect.mapError((error) => error.message),
      ),
    ),
  )

/** `seed.yaml`'s text, decoded; unknown keys are refused, so that a typo does not pass. */
export const decodeSeedFile = (text: string): Effect.Effect<SeedFile, string> =>
  decodeYaml(SeedFile, text)

/** A `repo.yaml`'s text, decoded; unknown keys are refused. */
export const decodeRepoFile = (text: string): Effect.Effect<RepoFile, string> =>
  decodeYaml(RepoFile, text)

/** The folders of `seedsDir` that hold a `seed.yaml`, sorted. */
export const seedFolders = (
  seedsDir: string,
): Effect.Effect<ReadonlyArray<string>, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const names = yield* Effect.orElseSucceed(fs.readDirectory(seedsDir), () => [])
    const found: Array<string> = []
    for (const name of names.toSorted()) {
      if (!SEED_NAME.test(name)) continue
      const has = yield* Effect.orElseSucceed(
        fs.exists(path.join(seedsDir, name, SEED_YAML)),
        () => false,
      )
      if (has) found.push(name)
    }
    return found
  })

/** The seed `name` of `seedsDir`, read and decoded. */
export const readSeed = (
  seedsDir: string,
  name: string,
): Effect.Effect<Seed, string, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const folder = path.join(seedsDir, name)
    const text = yield* fs
      .readFileString(path.join(folder, SEED_YAML))
      .pipe(Effect.mapError((error) => error.message))
    const file = yield* decodeSeedFile(text)
    const files = path.join(folder, SEED_FILES)
    const hasFiles = yield* Effect.orElseSucceed(fs.exists(files), () => false)
    const repos = path.join(folder, SEED_REPOS)
    const hasRepos = yield* Effect.orElseSucceed(fs.exists(repos), () => false)
    return {
      name,
      base: file.base,
      cues: file.cues ?? [],
      files: hasFiles ? files : null,
      repos: hasRepos ? yield* readSeedRepos(repos) : null,
    }
  })

/** The text files of `folder`, by path from it; a binary file is refused. */
const treeOf = (
  folder: string,
): Effect.Effect<Readonly<Record<string, string>>, string, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const tree: Record<string, string> = {}
    for (const relative of yield* filesOf(folder)) {
      const bytes = yield* fs
        .readFile(path.join(folder, relative))
        .pipe(Effect.mapError((error) => error.message))
      const text = textOf(bytes)
      if (text === null) return yield* Effect.fail(`${relative} is not a text file`)
      tree[relative.split(path.sep).join("/")] = text
    }
    return tree
  })

/**
 * The repositories of a seed's `repos/` folder (`repos/<name>/repo.yaml`, `main/`, `branches/`,
 * `later/`), in the order of their names. A branch or a later commit without files is refused:
 * it would commit nothing.
 */
export const readSeedRepos = (
  folder: string,
): Effect.Effect<ReadonlyArray<SeedRepo>, string, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const names = yield* fs.readDirectory(folder).pipe(Effect.mapError((error) => error.message))
    const repos: Array<SeedRepo> = []
    for (const name of names.toSorted()) {
      if (name.startsWith(".")) continue
      const at = path.join(folder, name)
      const yaml = yield* fs
        .readFileString(path.join(at, REPO_YAML))
        .pipe(Effect.mapError(() => `repos/${name} has no ${REPO_YAML}`))
      const file = yield* decodeRepoFile(yaml).pipe(
        Effect.mapError((reason) => `repos/${name}/${REPO_YAML}: ${reason}`),
      )
      const filled = (where: string, what: string) =>
        Effect.gen(function* () {
          const tree = yield* treeOf(path.join(at, where))
          if (Object.keys(tree).length === 0) {
            return yield* Effect.fail(`repos/${name}/${where} holds no file for ${what}`)
          }
          return tree
        })
      const main = yield* filled("main", "main")
      const branches = []
      for (const branch of file.branches ?? []) {
        branches.push({
          name: branch.name,
          files: yield* filled(path.join("branches", branch.name), `the branch ${branch.name}`),
          pushed: branch.pushed ?? true,
          ...(branch.message === undefined ? {} : { message: branch.message }),
        })
      }
      const later = []
      for (const commit of file.later ?? []) {
        later.push({
          message: commit.message,
          files: yield* filled(path.join("later", commit.name), `the commit ${commit.name}`),
        })
      }
      repos.push({
        spec: {
          name,
          files: main,
          ...(file.group === undefined ? {} : { group: file.group }),
          ...(file.message === undefined ? {} : { message: file.message }),
          ...(branches.length === 0 ? {} : { branches }),
          ...(later.length === 0 ? {} : { later }),
        },
        workspace: file.workspace ?? null,
      })
    }
    return repos
  })

/**
 * The seed `--seed` names: a base, or a folder of `seedsDir`. Any other name is a usage error that
 * lists the valid ones; a seed that cannot be read says why.
 */
export const resolveSeed = (
  seedsDir: string,
  name: string,
): Effect.Effect<Seed, SandboxUsageError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    if ((SEED_PROFILES as ReadonlyArray<string>).includes(name)) {
      return baseSeed(name as SeedProfile)
    }
    const folders = yield* seedFolders(seedsDir)
    if (!folders.includes(name)) {
      return yield* Effect.fail(
        new SandboxUsageError({
          message: `--seed is one of ${[...SEED_PROFILES, ...folders].join(", ")}, not ${name}.`,
        }),
      )
    }
    return yield* readSeed(seedsDir, name).pipe(
      Effect.mapError(
        (reason) =>
          new SandboxUsageError({ message: `The seed ${name} cannot be read: ${reason}` }),
      ),
    )
  })

/** Every seed a sandbox can start from: the bases, then the folders that decode. */
export const listSeeds = (
  seedsDir: string,
): Effect.Effect<ReadonlyArray<SeedInfo>, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const listed: Array<SeedInfo> = SEED_PROFILES.map((base) => ({ name: base, base }))
    for (const name of yield* seedFolders(seedsDir)) {
      const seed = yield* readSeed(seedsDir, name).pipe(
        Effect.tapError((reason) => Effect.logWarning(`The seed ${name} cannot be read`, reason)),
        Effect.option,
      )
      if (seed._tag === "None") continue
      listed.push({ name, base: seed.value.base })
    }
    return listed
  })

/** The words a text file of `files/` may hold, filled in as it is copied. */
export interface Placeholders {
  readonly home: string
  readonly userHome: string
  readonly repos: string
}

/** The placeholders of the home `home`. */
export const placeholdersOf = (home: string): Placeholders => ({
  home,
  userHome: isolatedUserHome(home),
  repos: `${home}/repos`,
})

/** `text` with `{{home}}`, `{{userHome}}` and `{{repos}}` filled in. Pure. */
export const fillPlaceholders = (text: string, values: Placeholders): string =>
  text
    .replaceAll("{{home}}", values.home)
    .replaceAll("{{userHome}}", values.userHome)
    .replaceAll("{{repos}}", values.repos)

/** `bytes` as text, when they are UTF-8 without a NUL byte; `null` for a binary file. */
export const textOf = (bytes: Uint8Array): string | null => {
  if (bytes.includes(0)) return null
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** The files of `folder`, relative to it, sorted. */
export const filesOf = (
  folder: string,
): Effect.Effect<ReadonlyArray<string>, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const all = yield* Effect.orElseSucceed(fs.readDirectory(folder, { recursive: true }), () => [])
    const found: Array<string> = []
    for (const relative of all.toSorted()) {
      const info = yield* Effect.option(fs.stat(path.join(folder, relative)))
      if (info._tag === "Some" && info.value.type === "File") found.push(relative)
    }
    return found
  })

/**
 * Copies a seed's `files/` into the home `home`, each text file with its placeholders filled in.
 * Done before any service opens its files, so that each reads what the seed wrote.
 */
export const copySeedFiles = (
  folder: string,
  home: string,
): Effect.Effect<void, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const values = placeholdersOf(home)
    for (const relative of yield* filesOf(folder)) {
      const bytes = yield* fs.readFile(path.join(folder, relative))
      const text = textOf(bytes)
      const target = path.join(home, relative)
      yield* fs.makeDirectory(path.dirname(target), { recursive: true })
      if (text === null) yield* fs.writeFile(target, bytes)
      else yield* fs.writeFileString(target, fillPlaceholders(text, values))
    }
  }).pipe(Effect.orDie)

/** `value` as `schema` encodes it, in a file's text. */
const jsonOf = <A, I>(schema: Schema.Codec<A, I>, value: A): string =>
  `${JSON.stringify(Schema.encodeSync(schema)(value), null, 2)}\n`

/**
 * Writes the long past of `heavy` (`HEAVY`, or `shape`) into the new home `home`, as the app keeps
 * it, before any service opens its files: its sessions at rest in the workspace `api`
 * (`sessions.json`), what the scripted Claude Code keeps of them (`claude-code.json`), and its
 * finished runs (`runs/`, `runs.json`). Nothing is played; `Seeds` then makes what `ready` makes.
 */
export const writeHeavySeed = (
  home: string,
  now: number,
  shape: HeavyShape = HEAVY,
): Effect.Effect<void, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    const cwd = path.join(home, "repos", READY_WORKSPACE)
    const sessions = heavySessions(cwd, now, shape)
    yield* fs.writeFileString(
      path.join(home, SESSIONS_FILE_NAME),
      jsonOf(SessionsFile, {
        version: 2,
        sessions: sessions.map(({ session, spec }) => ({ session, spec, parked: [] })),
      }),
      { mode: 0o600 },
    )
    yield* fs.writeFileString(
      path.join(home, PLAYED_FILE_NAME),
      jsonOf(PlayedFile, {
        version: 1,
        sessions: sessions.map(({ session, transcript }) => {
          const turns = transcript.filter((event) => event instanceof UserMessage).length
          return {
            id: session.id,
            cwd,
            title: session.title,
            conversation: "echo",
            turn: turns,
            transcript,
            answered: turns,
            open: null,
            updatedAt: session.updatedAt,
          }
        }),
      }),
    )
    const runs = heavyRuns(cwd, now, shape)
    yield* fs.makeDirectory(path.join(home, RUNS_FOLDER), { recursive: true })
    for (const run of runs) {
      yield* fs.writeFileString(
        path.join(home, RUNS_FOLDER, `${run.id}.json`),
        `${JSON.stringify({ version: 2, run: Schema.encodeSync(Run)(run) }, null, 2)}\n`,
      )
    }
    const lines = runs.map(
      (run): RunIndexLine => ({
        id: run.id,
        subject: run.subject,
        targets: [],
        workspace: run.placement.workspace,
        branch: null,
        launchedBy: run.launchedBy,
        parent: null,
        status: run.status,
        produced: [],
        at: run.updatedAt,
      }),
    )
    yield* fs.writeFileString(
      path.join(home, RUNS_INDEX_FILE),
      `${JSON.stringify({ version: 2, runs: Schema.encodeSync(Schema.Array(RunIndexLine))(lines) }, null, 2)}\n`,
    )
  }).pipe(Effect.orDie)

/**
 * Writes when Daive ran over the two weeks before `now` in `zone` (`readyPresence`) into the new
 * home `home`, as the clock keeps it in `clock.json`, before the clock opens it: the clock reads it
 * then as its own, and goes on from it.
 */
export const writePresenceSeed = (
  home: string,
  now: number,
  zone: string,
): Effect.Effect<void, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const path = yield* Path.Path
    yield* fs.writeFileString(
      path.join(home, CLOCK_FILE_NAME),
      jsonOf(ClockFile, {
        version: CLOCK_FILE_VERSION,
        last: {},
        presence: readyPresence(now, zone),
      }),
    )
  }).pipe(Effect.orDie)
