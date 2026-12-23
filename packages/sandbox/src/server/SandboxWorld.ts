import {
  Alarms,
  AUTHORED_FOLDER,
  Catalog,
  DataSources,
  Home,
  isolatedUserHome,
  Launcher,
  NotificationCenter,
  Planner,
  PluginSettingsStore,
  Quota,
  RunStore,
  runNoticeKey,
  type ScriptedHub,
  Workspaces,
} from "@daive/core/composition"
import {
  type CatalogSnapshot,
  type CueInfo,
  cueArgsOf,
  type FakeWrite,
  isEnded,
  type LaunchRequest,
  launchableIn,
  ME_GRANT,
  parseSubjectKey,
  Refused,
  type Run,
  type SandboxInfo,
  SandboxMessages,
  type SeedInfo,
} from "@daive/sdk/contracts"
import { literal, type Text } from "@daive/sdk/i18n"
import {
  type Cue,
  type CueContext,
  defineCue,
  FakePush,
  FakeStore,
  FakeWrites,
  type PastRun,
  SandboxControl,
  type SandboxEnv,
  type SandboxLaunch,
} from "@daive/sdk/sandbox"
import {
  Cause,
  Clock,
  Context,
  type Duration,
  Effect,
  FileSystem,
  Layer,
  Option,
  Path,
  Schedule,
  Schema,
  Stream,
  SubscriptionRef,
} from "effect"
import {
  askedPortOf,
  FAKE_WRITES_KEY,
  FAKES_FOLDER,
  fakeStoreOf,
  fakeWritesOf,
  followedRemote,
  pluginFakeStoreOf,
  REMOTES_FILE,
  REMOTES_FILE_SPEC,
  remoteAddressOf,
  serveRemote,
} from "./FakeRemotes.ts"
import { makeFakePush } from "./fakePush.ts"
import { advanceOf, type SandboxClock } from "./SandboxClock.ts"
import { SandboxFaults } from "./SandboxFaults.ts"
import { SANDBOX_FILE, SANDBOX_FILE_SPEC } from "./SandboxFile.ts"
import { SEED_PROFILES, type SeedProfile } from "./SandboxOptions.ts"
import type { LoadedSandboxPlugin } from "./SandboxPlugins.ts"

export interface SandboxWorldOptions {
  readonly plugins: ReadonlyArray<LoadedSandboxPlugin>
  readonly hub: ScriptedHub
  readonly pace: number
  /** The base of the seed this sandbox was started with: what a home not seeded yet gets. */
  readonly profile: SeedProfile
  /** Every seed a new sandbox can start from (`ListSandboxInfo`); the bases alone when absent. */
  readonly seeds?: ReadonlyArray<SeedInfo>
  /**
   * Starts the sandbox again on a new home seeded with `seed`, once this one has answered: the
   * launcher's, when it gave one; `null` refuses a restart.
   */
  readonly restart: ((seed: string) => Effect.Effect<void>) | null
  /** The sandbox's clock (`SandboxClock`), which `advanceClock` moves on. */
  readonly clock: SandboxClock
}

/** The owner of the sandbox's own signals: `core/<name>`. */
export const CORE_CUES_OWNER = "core"

/** A duration of zero or more, as `advanceClock` takes it: `3 hours`, `45 minutes`. */
const ClockBy = Schema.String.check(
  Schema.makeFilter(
    (by: string) => advanceOf(by as never) !== null || "not a duration, such as 3 hours",
  ),
)

/**
 * The core's own signals, beside the plugins' cues: `core/clock` moves the sandbox's clock on
 * (`daive happen clock --args '{"by":"3 hours"}'`).
 */
export const CORE_CUES: ReadonlyArray<Cue<unknown>> = [
  defineCue({
    name: "clock",
    description: SandboxMessages.text("cue.clock"),
    args: Schema.Struct({ by: ClockBy }),
    run: ({ by }) =>
      Effect.gen(function* () {
        yield* (yield* SandboxControl).advanceClock(by as never)
      }),
  }) as Cue<unknown>,
]

/** Whose channel a cue concerns: the plugin's, every one that is open without it. */
const ChannelOf = Schema.Struct({ plugin: Schema.optionalKey(Schema.String) })

/**
 * The signals about the connection a plugin's channel holds to its fake remote, the same for every
 * plugin: `core/channel-drops` cuts it, and Daive opens another; `core/channel-refused` cuts it and
 * has the remote refuse every request (its 401 fault, seen and removed in the Devtools). None when
 * no plugin has a remote.
 */
export const channelCues = (options: {
  /** The plugins whose fake remote the sandbox serves. */
  readonly remotes: ReadonlyArray<string>
  readonly pushOf: (plugin: string) => FakePush["Service"]
  readonly faults: Pick<SandboxFaults["Service"], "set">
}): ReadonlyArray<Cue<unknown>> => {
  if (options.remotes.length === 0) return []
  const concerned = ({ plugin }: typeof ChannelOf.Type) =>
    Effect.gen(function* () {
      if (plugin !== undefined) {
        return options.remotes.includes(plugin)
          ? [plugin]
          : yield* Effect.fail(new Error(`The plugin ${plugin} has no fake remote.`))
      }
      const open = yield* Effect.filter(options.remotes, (id) =>
        Effect.map(options.pushOf(id).open, (count) => count > 0),
      )
      return open.length > 0 ? open : yield* Effect.fail(new Error("No channel is open."))
    })
  return [
    defineCue({
      name: "channel-drops",
      description: SandboxMessages.text("cue.channelDrops"),
      args: ChannelOf,
      run: (args) =>
        Effect.flatMap(concerned(args), (ids) =>
          Effect.forEach(ids, (id) => options.pushOf(id).drop, { discard: true }),
        ),
    }) as Cue<unknown>,
    defineCue({
      name: "channel-refused",
      description: SandboxMessages.text("cue.channelRefused"),
      args: ChannelOf,
      run: (args) =>
        Effect.flatMap(concerned(args), (ids) =>
          Effect.forEach(
            ids,
            (plugin) =>
              options.faults
                .set({
                  _tag: "Remote",
                  plugin,
                  latencyMs: 0,
                  error: { _tag: "Status", status: 401, retryAfterSeconds: null },
                })
                .pipe(Effect.andThen(options.pushOf(plugin).drop)),
            { discard: true },
          ),
        ),
    }) as Cue<unknown>,
  ]
}

/** How often `SandboxControl.launch` plans again while its action or targets are not there yet. */
const LAUNCH_TRIES = { every: "500 millis", times: 60 } as const

/** How far apart the past runs of `SandboxControl.addPastRuns` end. */
const PAST_RUNS_APART_MS = 60_000

/** How long after `RestartSandbox` answers the sandbox stops: its answer reaches the web first. */
const RESTART_AFTER_MS = 200

/**
 * The `index`th of `count` past runs (`SandboxControl.addPastRuns`): launched by me, succeeded, on
 * no target, in `workspace`'s own folder, ending `PAST_RUNS_APART_MS` before the next, the last that
 * long before `now`; named as the catalog names its action, else by its action. Pure.
 */
const pastRunOf = (
  past: PastRun,
  index: number,
  count: number,
  now: number,
  workspace: { readonly id: string; readonly path: string },
  snapshot: CatalogSnapshot | undefined,
): Run => {
  const subject = parseSubjectKey(past.action) ?? { kind: "session", name: "new" }
  const endedAt = now - (count - index) * PAST_RUNS_APART_MS
  const startedAt = endedAt - past.tookMs
  const launchable = snapshot === undefined ? null : launchableIn(snapshot, subject)
  return {
    id: `past-${now.toString(36)}-${String(index + 1).padStart(3, "0")}`,
    subject,
    digest: launchable?.digest ?? "past",
    label: launchable?.label ?? literal(subject.name),
    targets: {},
    placement: { workspace: workspace.id, checkout: { _tag: "Main" }, path: workspace.path },
    launchedBy: { _tag: "Me" },
    parent: null,
    grant: ME_GRANT,
    sessions: [],
    status: "succeeded",
    waits: [],
    waitingForMe: false,
    readOutside: false,
    result: null,
    produced: [],
    error: null,
    paused: false,
    abandoning: false,
    receipt: null,
    base: null,
    changed: null,
    exit: null,
    limit: null,
    usage: { costUsd: 0, durationMs: past.tookMs, turns: 1 },
    hold: null,
    claims: { folder: null, target: null, claude: false },
    group: null,
    tell: null,
    checked: null,
    now: null,
    createdAt: startedAt - 1_000,
    startedAt,
    endedAt,
    updatedAt: endedAt,
    request: { subject, targets: {}, inputs: {}, workspace: null, seen: "past" },
    inputs: [],
    outputs: {},
    outputForm: null,
    declared: null,
    fromParent: null,
    page: null,
    checks: null,
  }
}

/** The form of a cue's arguments, when its schema is an object of properties (`cueArgsOf`). */
const argsOf = (cue: Cue<unknown>): Pick<CueInfo, "args"> => {
  if (cue.args === undefined) return {}
  const args = cueArgsOf(cue.args)
  return args === null ? {} : { args }
}

/** Each cue of `plugins`, then the core's own signals, with what the Devtools are told of each. */
export const cuesOf = (
  plugins: ReadonlyArray<LoadedSandboxPlugin>,
  core: ReadonlyArray<Cue<unknown>> = CORE_CUES,
): ReadonlyArray<{ readonly info: CueInfo; readonly cue: Cue<unknown> }> =>
  [...plugins, { id: CORE_CUES_OWNER, entry: { cues: core } }].flatMap(({ id, entry }) =>
    (entry.cues ?? []).map((cue) => ({
      cue: cue as Cue<unknown>,
      info: {
        id: `${id}/${cue.name}`,
        plugin: id,
        name: cue.name,
        description:
          typeof cue.description === "string" ? literal(cue.description) : cue.description,
        takesArgs: cue.args !== undefined,
        ...argsOf(cue as Cue<unknown>),
        ...(cue.routes === undefined ? {} : { routes: [...cue.routes] }),
      },
    })),
  )

/**
 * The world of a sandbox: each plugin's fake remote on a port of its own, its fake world
 * (`FakeStore`) and the writes it took (`FakeWrites`), what a cue may ask of the sandbox, the cues of the plugins' sandbox entries
 * (`Happen`), the pace of its scripted Claude Code, what the next session plays, and a restart on
 * another seed. Built under the app's extra routes, where every core service exists.
 */
export class SandboxWorld extends Context.Service<
  SandboxWorld,
  {
    readonly info: Effect.Effect<SandboxInfo>
    readonly cues: ReadonlyArray<CueInfo>
    /**
     * `<plugin>/<name>`, a plugin's cue by its name alone, or what a scripted session waits for:
     * a cue runs, then whatever session waits for its name goes on.
     */
    readonly happen: (cue: string, args: unknown) => Effect.Effect<void, Refused>
    /** The writes the fake remotes took, of `plugin` alone when given, the latest first. */
    readonly writes: (plugin?: string) => Effect.Effect<ReadonlyArray<FakeWrite>>
    /** The pace of the scripted Claude Code from its next step. */
    readonly setPace: (pace: number) => Effect.Effect<void>
    /** Starts the sandbox again on a new home seeded with `seed`, after answering. */
    readonly restart: (seed: string) => Effect.Effect<void, Refused>
    /**
     * The next session opened plays `conversation`; with `action`, the next session opened for
     * that action only, the others playing as they would.
     */
    readonly playConversation: (
      conversation: string,
      action?: string,
    ) => Effect.Effect<void, Refused>
    /** What the fake remote, the seed and the cues of the plugin `plugin` are given. */
    readonly envOf: (plugin: string) => Context.Context<SandboxEnv>
    /** The address of the fake remote of `plugin`, `null` when its entry serves none. */
    readonly remoteOf: (plugin: string) => string | null
  }
>()("@daive/sandbox/server/SandboxWorld") {
  static readonly layer = (
    options: SandboxWorldOptions,
  ): Layer.Layer<
    SandboxWorld,
    never,
    | Home
    | PluginSettingsStore
    | DataSources
    | Alarms
    | SandboxFaults
    | Catalog
    | Planner
    | Launcher
    | RunStore
    | Quota
    | Workspaces
    | NotificationCenter
    | FileSystem.FileSystem
    | Path.Path
  > =>
    Layer.effect(
      SandboxWorld,
      Effect.gen(function* () {
        const home = yield* Home
        const pluginSettings = yield* PluginSettingsStore
        const sources = yield* DataSources
        const alarms = yield* Alarms
        const faults = yield* SandboxFaults
        const catalog = yield* Catalog
        const planner = yield* Planner
        const launcher = yield* Launcher
        const runStore = yield* RunStore
        const quota = yield* Quota
        const workspaces = yield* Workspaces
        const notifications = yield* NotificationCenter
        const fs = yield* FileSystem.FileSystem
        const path = yield* Path.Path
        const scope = yield* Effect.scope
        const seededFile = yield* Effect.orDie(home.file(SANDBOX_FILE, SANDBOX_FILE_SPEC))
        const seeds: ReadonlyArray<SeedInfo> =
          options.seeds ?? SEED_PROFILES.map((base) => ({ name: base, base }))
        const refused = (message: Text) => new Refused({ message })

        const bind = (conversation: string, action: string | undefined) =>
          Effect.gen(function* () {
            if (!options.hub.playNext(conversation, action)) {
              return yield* refused(SandboxMessages.text("unknownConversation", { conversation }))
            }
          })

        const control = SandboxControl.of({
          refreshSources: Effect.fn("sandbox.SandboxControl.refreshSources")(function* (
            owner?: string,
          ) {
            if (owner !== undefined) return yield* sources.refreshOf(owner)
            yield* Effect.ignore(sources.refresh())
          }),
          userHome: isolatedUserHome(home.directory),
          playConversation: Effect.fn("sandbox.SandboxControl.playConversation")(function* (
            conversation: string,
            asked?: { readonly action?: string },
          ) {
            yield* bind(conversation, asked?.action).pipe(
              Effect.catch(() =>
                Effect.die(new Error(`No scripted conversation is named ${conversation}.`)),
              ),
            )
          }),
          advanceClock: Effect.fn("sandbox.SandboxControl.advanceClock")(function* (
            by: Duration.Input,
          ) {
            const ms = advanceOf(by)
            if (ms === null) return yield* Effect.die(new Error(`${String(by)} is not a duration.`))
            yield* options.clock.advance(ms).pipe(Effect.provideService(FileSystem.FileSystem, fs))
            yield* alarms.look
          }),
          launch: Effect.fn("sandbox.SandboxControl.launch")(function* (asked: SandboxLaunch) {
            const subject = parseSubjectKey(asked.action)
            if (subject === null) {
              return yield* Effect.die(new Error(`${asked.action} names no action.`))
            }
            const request: LaunchRequest = {
              subject,
              targets:
                (asked.targets ?? []).length === 0 ? {} : { targets: [...(asked.targets ?? [])] },
              inputs: { ...asked.inputs },
              workspace: asked.workspace ?? null,
              seen: "",
            }
            // The catalog may not offer it yet, nor have read its targets: planned again a while.
            const planned = yield* planner.plan(request).pipe(
              Effect.flatMap((plan) =>
                plan.request === null ? Effect.fail(plan.needs) : Effect.succeed(plan.request),
              ),
              Effect.retry({
                schedule: Schedule.spaced(LAUNCH_TRIES.every),
                times: LAUNCH_TRIES.times,
              }),
              Effect.catch((needs) =>
                Effect.die(
                  new Error(`${asked.action} could not be planned: ${JSON.stringify(needs)}`),
                ),
              ),
            )
            const run = yield* launcher
              .launch(
                planned,
                { _tag: "Me" },
                asked.notBefore === undefined ? undefined : { notBefore: asked.notBefore },
              )
              .pipe(Effect.orDie)
            return run.id
          }),
          ended: Effect.fn("sandbox.SandboxControl.ended")(function* (id: string) {
            yield* runStore.get(id).pipe(Effect.orDie)
            const found = yield* SubscriptionRef.changes(runStore.runs).pipe(
              Stream.map((runs) => runs.get(id)),
              Stream.filter((run) => run === undefined || isEnded(run.status)),
              Stream.runHead,
            )
            const run = Option.getOrUndefined(found)
            if (run === undefined) {
              return yield* Effect.die(new Error(`The run ${id} is gone before it ended.`))
            }
            return run
          }),
          releaseOne: Effect.fn("sandbox.SandboxControl.releaseOne")(function* (cue: string) {
            return yield* options.hub.releaseOne(cue)
          }),
          setQuota: Effect.fn("sandbox.SandboxControl.setQuota")(function* (
            resetsAt: number | null,
          ) {
            yield* Effect.sync(() => {
              options.hub.quotaReachedUntil = resetsAt
            })
            // Read again at once: the queue holds what opens a session on what was last read.
            yield* quota.refresh
          }),
          addPastRuns: Effect.fn("sandbox.SandboxControl.addPastRuns")(function* (
            past: ReadonlyArray<PastRun>,
          ) {
            const now = yield* Clock.currentTimeMillis
            const [workspace] = yield* workspaces.list
            if (workspace === undefined) {
              return yield* Effect.die(new Error("Past runs need a workspace."))
            }
            const snapshot = Option.getOrUndefined(yield* Stream.runHead(catalog.snapshot))
            const runs = past.map((one, index) =>
              pastRunOf(one, index, past.length, now, workspace, snapshot),
            )
            for (const run of runs) yield* runStore.put(run)
            // Each succeeded, as runs of mine tell: what is news to nobody leaves no notice.
            const keys = new Set(runs.map((run) => runNoticeKey(run.id)))
            const kept = Option.getOrElse(yield* Stream.runHead(notifications.changes), () => [])
            const told = kept
              .filter((one) => one.key !== null && keys.has(one.key))
              .map((one) => one.id)
            if (told.length > 0) yield* notifications.dismiss(told)
          }),
        })
        const envs = new Map<string, Context.Context<SandboxEnv>>()
        const envOf = (plugin: string): Context.Context<SandboxEnv> => {
          const known = envs.get(plugin)
          if (known !== undefined) return known
          const store = fakeStoreOf(home, plugin, scope)
          const kept = fs
            .exists(path.join(home.directory, FAKES_FOLDER, plugin, `${FAKE_WRITES_KEY}.json`))
            .pipe(Effect.orElseSucceed(() => false))
          const env = Context.make(FakeStore, pluginFakeStoreOf(store)).pipe(
            Context.add(FakeWrites, fakeWritesOf(store, plugin, kept)),
            Context.add(FakePush, makeFakePush()),
            Context.add(SandboxControl, control),
            Context.add(FileSystem.FileSystem, fs),
            Context.add(Path.Path, path),
          )
          envs.set(plugin, env)
          return env
        }

        // Each plugin's fake remote, on a port of its own, for as long as the sandbox runs: the
        // one it had on this home when it is free, so that the settings seeded once still reach it.
        const remotesFile = yield* Effect.orDie(home.file(REMOTES_FILE, REMOTES_FILE_SPEC))
        const kept = (yield* remotesFile.read).ports
        const ports: Record<string, number> = {}
        const remotes: Record<string, string> = {}
        for (const { id, entry } of options.plugins) {
          if (entry.remote === undefined) continue
          const before = kept[id]
          const port = yield* serveRemote({
            plugin: id,
            remote: entry.remote,
            env: envOf(id),
            faults,
            port: askedPortOf(before),
            scope,
          })
          ports[id] = port
          remotes[id] = remoteAddressOf(port)
          options.hub.remotes = remotes
          // Its port was taken: the plugin's settings follow the fake to its new address.
          if (before !== undefined && before !== port) {
            const moved = followedRemote(
              yield* pluginSettings.values(id),
              remoteAddressOf(before),
              remoteAddressOf(port),
            )
            if (Object.keys(moved).length > 0) {
              yield* pluginSettings
                .save(id, moved)
                .pipe(
                  Effect.catch((refused) =>
                    Effect.logWarning(
                      `The settings of ${id} could not follow its fake remote`,
                      refused,
                    ),
                  ),
                )
            }
          }
        }
        yield* remotesFile.write({ version: 1, ports })
        // The plugins started before their fakes listened: what they read meanwhile failed.
        yield* Effect.forEach(Object.keys(remotes), (id) => sources.refreshOf(id), {
          discard: true,
        }).pipe(Effect.forkIn(scope, { startImmediately: true }))

        const cues = cuesOf(options.plugins, [
          ...CORE_CUES,
          ...channelCues({
            remotes: Object.keys(remotes),
            pushOf: (plugin) => Context.get(envOf(plugin), FakePush),
            faults,
          }),
        ])

        const happen = Effect.fn("sandbox.SandboxWorld.happen")(function* (
          name: string,
          args: unknown,
        ) {
          const found = cues.filter(({ info }) =>
            name.includes("/") ? info.id === name : info.name === name,
          )
          if (found.length > 1) {
            return yield* refused(
              SandboxMessages.text("ambiguousCue", {
                cue: name,
                ids: found.map(({ info }) => info.id).join(", "),
              }),
            )
          }
          const [one] = found
          const shortName = one?.info.name ?? name.slice(name.lastIndexOf("/") + 1)
          if (one === undefined) {
            // Not a plugin's: perhaps what a scripted session waits for.
            if ((yield* options.hub.happen(shortName)) > 0) return
            return yield* refused(SandboxMessages.text("unknownCue", { cue: name }))
          }
          const decoded =
            one.cue.args === undefined
              ? args
              : yield* Schema.decodeUnknownEffect(one.cue.args)(args ?? {}).pipe(
                  Effect.mapError((error) =>
                    refused(
                      SandboxMessages.text("badArgs", { cue: one.info.id, reason: error.message }),
                    ),
                  ),
                )
          const plugin = one.info.plugin
          const context: CueContext = {
            dataDirectory: yield* home.dataOf(plugin),
            // The core's own cues have no plugin folder of the person's: theirs is a place of the home.
            authoredDirectory: yield* home
              .authoredOf(plugin)
              .pipe(Effect.orElseSucceed(() => path.join(home.directory, AUTHORED_FOLDER, plugin))),
          }
          yield* one.cue.run(decoded, context).pipe(
            Effect.provide(envOf(one.info.plugin)),
            Effect.catchCause((cause) =>
              Effect.fail(
                refused(
                  SandboxMessages.text("cueFailed", {
                    cue: one.info.id,
                    reason: Cause.pretty(cause),
                  }),
                ),
              ),
            ),
          )
          // A scripted session may wait for it too.
          yield* options.hub.happen(shortName)
        })

        const writes = Effect.fn("sandbox.SandboxWorld.writes")(function* (plugin?: string) {
          const ids = options.plugins
            .map(({ id }) => id)
            .filter((id) => plugin === undefined || id === plugin)
          const each = yield* Effect.forEach(ids, (id) => Context.get(envOf(id), FakeWrites).list)
          return each.flat().sort((a, b) => b.at - a.at)
        })

        return SandboxWorld.of({
          info: Effect.map(seededFile.read, (seeded) => ({
            home: home.directory,
            pace: options.hub.pace ?? options.pace,
            profile: seeded.profile ?? options.profile,
            restartable: options.restart !== null,
            seed: seeded.seed,
            seeds,
            remotes: { ...remotes },
          })),
          cues: cues.map(({ info }) => info),
          happen,
          writes,
          setPace: Effect.fn("sandbox.SandboxWorld.setPace")(function* (pace: number) {
            yield* Effect.sync(() => {
              options.hub.pace = pace
            })
          }),
          restart: Effect.fn("sandbox.SandboxWorld.restart")(function* (seed: string) {
            const startAgain = options.restart
            if (startAgain === null) return yield* refused(SandboxMessages.text("notRestartable"))
            if (!seeds.some(({ name }) => name === seed)) {
              return yield* refused(SandboxMessages.text("unknownSeed", { seed }))
            }
            yield* Effect.sleep(RESTART_AFTER_MS).pipe(
              Effect.andThen(startAgain(seed)),
              Effect.forkIn(scope, { startImmediately: true }),
            )
          }),
          playConversation: Effect.fn("sandbox.SandboxWorld.playConversation")(function* (
            conversation: string,
            action?: string,
          ) {
            yield* bind(conversation, action)
          }),
          envOf,
          remoteOf: (plugin) => remotes[plugin] ?? null,
        })
      }),
    )
}
