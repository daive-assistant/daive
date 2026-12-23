import {
  BY_ME,
  DataSources,
  HeldSessions,
  Home,
  isolatedUserHome,
  Keeper,
  loadOrder,
  PluginSettingsStore,
  Workspaces,
} from "@daive/core/composition"
import { ME_GRANT, MY_SECRETS, type Refused, SessionSpec } from "@daive/sdk/contracts"
import { isLiteral } from "@daive/sdk/i18n"
import type { RepoSpec, SeedContext } from "@daive/sdk/sandbox"
import type { ChildEnv } from "@daive/sdk/server"
import { Clock, Effect, type FileSystem, Layer, type Path } from "effect"
import type { ChildProcessSpawner } from "effect/process"
import { CORE_REPOS, READY_SESSIONS, READY_WORKSPACE } from "./coreSeeds.ts"
import { createRepo } from "./repos.ts"
import { SANDBOX_FILE, SANDBOX_FILE_SPEC } from "./SandboxFile.ts"
import { pluginProfileOf, type SeedProfile } from "./SandboxOptions.ts"
import type { LoadedSandboxPlugin } from "./SandboxPlugins.ts"
import { SandboxWorld } from "./SandboxWorld.ts"
import type { SeedCue, SeedRepo } from "./SeedFiles.ts"

export interface SeedsOptions {
  readonly plugins: ReadonlyArray<LoadedSandboxPlugin>
  /** The seed's base; each plugin's seed is given it, `heavy` as `ready` (`pluginProfileOf`). */
  readonly profile: SeedProfile
  /** The seed's name, kept in `sandbox.json`; the base's own when absent. */
  readonly seed?: string
  /**
   * The seed's repositories, made in place of the core's (`CORE_REPOS`), each added as the
   * workspace it names; the core's when absent.
   */
  readonly repos?: ReadonlyArray<SeedRepo> | null
  /** The seed's cues, played after the plugins' seeds, through the path of `Happen`. */
  readonly cues?: ReadonlyArray<SeedCue>
}

/** A refusal while seeding is a broken sandbox: said, and the sandbox does not start. */
const orBroken =
  (what: string) =>
  <A, R>(effect: Effect.Effect<A, Refused, R>): Effect.Effect<A, never, R> =>
    effect.pipe(
      Effect.catch((refused) =>
        Effect.die(
          new Error(
            `${what}: ${isLiteral(refused.message) ? refused.message.literal : refused.message.key}`,
          ),
        ),
      ),
    )

/** A secret as it is before I widen anything: this machine's addresses, neither Claude nor a card. */
const UNSHARED = { destinations: [], claude: false, ask: false } as const

/**
 * `plugins` in the order their seeds are written: each after those it needs or uses, else as listed.
 * A seed may write in the folder of a plugin it needs (a script of a page), whose server then reads
 * the files it holds open: that plugin's own seed must have written them. None is left out.
 */
export const seedOrder = <P extends Pick<LoadedSandboxPlugin, "id" | "after">>(
  plugins: ReadonlyArray<P>,
): ReadonlyArray<P> => {
  // As `uses`: a plugin it needs may have no sandbox entry, and is then not in the list.
  const { order } = loadOrder(new Map(plugins.map(({ id, after }) => [id, { uses: after }])))
  const placeOf = ({ id }: P) => (order.includes(id) ? order.indexOf(id) : order.length)
  return plugins.toSorted((a, b) => placeOf(a) - placeOf(b))
}

/**
 * Seeds a new home, once, through the real services: the core's repositories `api` and `web`
 * (with `ready` and `heavy`, the workspace `api` and two sessions in it; `heavy`'s long past was
 * written before the services opened their files, `writeHeavySeed`), or the seed's own repositories and
 * the workspaces they name; then each plugin's seed (`seedOrder`); then the seed's cues in order. A
 * home that was seeded is taken as it is.
 */
export const Seeds = (
  options: SeedsOptions,
): Layer.Layer<
  never,
  never,
  | SandboxWorld
  | Home
  | DataSources
  | Workspaces
  | HeldSessions
  | PluginSettingsStore
  | Keeper
  | ChildEnv
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
> =>
  Layer.effectDiscard(
    Effect.gen(function* () {
      const home = yield* Home
      const file = yield* Effect.orDie(home.file(SANDBOX_FILE, SANDBOX_FILE_SPEC))
      if ((yield* file.read).profile !== null) return

      const world = yield* SandboxWorld
      const sources = yield* DataSources
      const workspaces = yield* Workspaces
      const sessions = yield* HeldSessions
      const settings = yield* PluginSettingsStore
      const { theatre } = yield* Keeper
      if (theatre === null) {
        return yield* Effect.die(new Error("A sandbox writes in a vault of fakes alone."))
      }
      const gitContext = yield* Effect.context<
        ChildEnv | ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
      >()
      const repo = (spec: RepoSpec) =>
        createRepo(home.directory, spec).pipe(Effect.orDie, Effect.provide(gitContext))

      /**
       * Holds a session that never started, in a workspace's folder or in a new worktree of it
       * that Daive owns, as a new isolated session would be placed: a session of mine.
       */
      const createSession = (input: {
        readonly workspace: string
        readonly title: string
        readonly isolated?: boolean
      }) =>
        Effect.gen(function* () {
          const found = yield* workspaces.get(input.workspace)
          if (input.isolated !== true) {
            return yield* sessions.create(
              new SessionSpec({
                cwd: found.path,
                workspace: found.id,
                title: input.title,
                grant: ME_GRANT,
              }),
            )
          }
          const branch = input.title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "")
          const placed = yield* workspaces.place(
            found.id,
            { _tag: "Isolated", name: branch, branch, base: null },
            BY_ME,
          )
          return yield* sessions.create(
            new SessionSpec({
              cwd: placed.path,
              workspace: found.id,
              worktree: { path: placed.path, branch, owned: true },
              title: input.title,
              grant: ME_GRANT,
            }),
          )
        })

      // The seed's repositories, each added as the workspace it names; else the core's.
      const added: Array<{ readonly path: string; readonly name: string }> = []
      if (options.repos === undefined || options.repos === null) {
        const folders = yield* Effect.forEach(CORE_REPOS, repo)
        const ready = CORE_REPOS.findIndex((spec) => spec.name === READY_WORKSPACE)
        const folder = folders[ready]
        if (options.profile !== "empty" && folder !== undefined) {
          added.push({ path: folder, name: READY_WORKSPACE })
        }
      } else {
        for (const one of options.repos) {
          const folder = yield* repo(one.spec)
          if (one.workspace !== null) added.push({ path: folder, name: one.workspace })
        }
      }
      for (const workspace of added) {
        yield* workspaces
          .add(workspace)
          .pipe(orBroken(`The workspace ${workspace.name} could not be added`))
      }
      if (options.profile !== "empty" && options.repos == null) {
        for (const session of READY_SESSIONS) {
          yield* createSession({ workspace: READY_WORKSPACE, ...session }).pipe(
            orBroken(`The session ${session.title} could not be held`),
          )
        }
      }

      for (const { id, entry } of seedOrder(options.plugins)) {
        if (entry.seed === undefined) continue
        const context: SeedContext = {
          profile: pluginProfileOf(options.profile),
          remoteUrl: world.remoteOf(id),
          dataDirectory: yield* home.dataOf(id),
          // A plugin whose id is refused there was not loaded: its seed has nowhere to write.
          authoredDirectory: yield* home
            .authoredOf(id)
            .pipe(
              Effect.catch(() =>
                Effect.die(new Error(`${id} has no folder for what the person writes with it`)),
              ),
            ),
          userHome: isolatedUserHome(home.directory),
          repos: { create: repo },
          workspaces: {
            add: (input) =>
              workspaces
                .add(input)
                .pipe(orBroken(`${id} could not add the workspace ${input.path}`)),
          },
          sessions: {
            create: (input) =>
              Effect.gen(function* () {
                const session = yield* createSession(input)
                if (input.firstMessage !== undefined) {
                  yield* sessions.send(session.id, input.firstMessage)
                }
                return session.id
              }).pipe(orBroken(`${id} could not hold the session ${input.title}`)),
          },
          settings: {
            save: (values) =>
              Effect.asVoid(settings.save(id, values)).pipe(
                orBroken(`${id} could not save its settings`),
              ),
            secret: ({ name }, value) =>
              theatre.put({ owner: id, name, value, from: null, ...UNSHARED }),
          },
          secrets: {
            put: ({ name, value, ...rest }) =>
              theatre.put({
                owner: MY_SECRETS,
                name,
                ...UNSHARED,
                ...rest,
                ...(typeof value === "string"
                  ? { value, from: null }
                  : { value: null, from: value }),
              }),
            bridge: ({ type, label, settings: given }) =>
              theatre.addBridge(`${id}/${type}`, label, given),
          },
        }
        yield* entry.seed(context).pipe(
          Effect.provide(world.envOf(id)),
          Effect.catchCause((cause) =>
            Effect.die(new Error(`The seed of ${id} failed`, { cause })),
          ),
        )
      }

      // What the seeds made (a fake world, the address of its remote) is read now, not at the
      // sources' next turn: in the background, the sandbox does not wait for a slow read.
      yield* Effect.forEach(options.plugins, ({ id }) => sources.refreshOf(id), {
        discard: true,
      }).pipe(Effect.forkScoped)

      for (const { cue, args } of options.cues ?? []) {
        yield* world.happen(cue, args).pipe(orBroken(`The seed's cue ${cue} failed`))
      }

      const seededAt = yield* Clock.currentTimeMillis
      yield* file.update((held) => ({
        ...held,
        seed: options.seed ?? options.profile,
        profile: options.profile,
        plugins: options.plugins.map(({ id }) => id),
        seededAt,
      }))
    }),
  )
