import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import {
  admit,
  type Behind,
  CatalogRpcs,
  type Checkout,
  CORE_EVENT_KINDS,
  CORE_EVENTS_OWNER,
  DEFAULT_RADAR_POLICY,
  DEFAULT_WORKTREE_RECIPE,
  type EntityRef,
  type Firing,
  type FiringEvent,
  firingIdOf,
  type LaunchRefused,
  type LaunchRequest,
  launchableIn,
  literal,
  ME_GRANT,
  type Need,
  type NewNotification,
  NO_CHOICES,
  type PlannedPlacement,
  plan,
  QueueRpcs,
  Refused,
  type Run,
  RunRpcs,
  type RunStatus,
  type Subject,
  type Text,
  type Workspace,
  worktreeFolderOf,
  worktreePathFor,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { Clock, Effect, FileSystem, Layer, Option, Stream } from "effect"
import { RpcTest } from "effect/rpc"
import { type AloneStillHolder, AloneStillLive } from "../../../src/server/app/AloneStillLive.ts"
import { ClaudeLimitLive } from "../../../src/server/app/ClaudeLimitLive.ts"
import { LinkedSessionsLive } from "../../../src/server/app/LinkedSessionsLive.ts"
import { CatalogHandlers, CatalogLive, CatalogSources } from "../../../src/server/catalog/index.ts"
import { EventKinds, EventsLive } from "../../../src/server/events/index.ts"
import {
  AppInfo,
  Home,
  PluginGate,
  Redactor,
  ShellCommands,
} from "../../../src/server/platform/index.ts"
import {
  AloneStill,
  Gate,
  LaunchAlone,
  QueueHandlers,
  RUNS_FOLDER,
  RunClock,
  RunHandlers,
  RunNotices,
  RunStoreReads,
  Runs,
  RunsLive,
} from "../../../src/server/runs/index.ts"
import { KeeperProcess } from "../../../src/server/secrets/index.ts"
import {
  ScriptedClaudeCode,
  ScriptedHub,
  SessionNotices,
  SessionsLive,
  SilentWriteNotes,
} from "../../../src/server/sessions/index.ts"
import { SettingsLive } from "../../../src/server/settings/index.ts"
import { WouldDos } from "../../../src/server/shadow/index.ts"
import {
  type Cloner,
  GitReads,
  GitSnapshots,
  Workspaces,
  WorkspacesLive,
  WorktreePreparation,
  Worktrees,
} from "../../../src/server/workspaces/index.ts"
import { eventually } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"

/** A git workspace at `path` (a real folder: sessions check their cwd). */
export const workspaceAt = (id: string, path: string, available = true): Workspace => ({
  id,
  name: id,
  path,
  kind: "git",
  remote: null,
  defaultBranch: "main",
  available,
  worktrees: { root: ".claude/worktrees", branch: "{name}" },
  recipe: DEFAULT_WORKTREE_RECIPE,
  radar: DEFAULT_RADAR_POLICY,
  addedAt: 0,
})

/** What a test's app keeps of what it was asked: the checkouts placed, the notices sent. */
export interface Seen {
  /** Every checkout `place` was asked for, the latest last. */
  readonly placed: Array<Checkout>
  /** Who `place` was told is behind each of them (`PlaceContext.behind`), in the same order. */
  readonly placedBehind: Array<Behind>
  /** Every notice the runs sent, the latest last. */
  readonly notices: Array<NewNotification>
  /** Every notice the sessions sent: the session and its kind, the latest last. */
  readonly sessionNotices: Array<{ readonly session: string; readonly kind: string }>
  /** The scripted Claude Code: every conversation it opened (`opened`), the latest last. */
  readonly claude: ScriptedHub
}

export const seen = (): Seen => ({
  placed: [],
  placedBehind: [],
  notices: [],
  sessionNotices: [],
  claude: new ScriptedHub(),
})

/**
 * How `place` behaves: at once (making the folder), never (a run cut while preparing), or as the
 * real workspaces context does (git and the preparation for real), its worktrees cloned by `real`
 * (`null`: the real cloner).
 */
export type Placing = "at once" | "never" | { readonly real: Layer.Layer<Cloner> | null }

const pathOf = (workspace: Workspace, checkout: Checkout): string => {
  switch (checkout._tag) {
    case "Main":
      return workspace.path
    case "Existing":
      return checkout.path
    case "Isolated":
      return worktreePathFor(workspace, checkout.name)
    case "Branch":
      return worktreePathFor(workspace, worktreeFolderOf(checkout.branch))
  }
}

const refusedNo = () => Effect.fail(new Refused({ message: literal("no") }))

/**
 * A double of the workspaces context: `list`, `get` and `place` over `workspaces` (git reads
 * refused), worktrees that list none (the core `worktree` kind publishes nothing), and nothing
 * prepared in them.
 */
export const FakeWorkspaces = (
  workspaces: ReadonlyArray<Workspace>,
  placing: Placing,
  kept: Seen,
) =>
  Layer.mergeAll(
    Layer.succeed(
      WorktreePreparation,
      WorktreePreparation.of({
        prepare: () => Effect.void,
        preview: refusedNo,
        given: () => Effect.succeed({ env: {}, told: null }),
      }),
    ),
    Layer.succeed(
      Worktrees,
      Worktrees.of({
        list: () => Effect.succeed([]),
        changes: () => Stream.concat(Stream.make([]), Stream.never),
        create: refusedNo,
        checkoutBranch: refusedNo,
        remove: refusedNo,
        prune: refusedNo,
      }),
    ),
    Layer.succeed(
      Workspaces,
      Workspaces.of({
        list: Effect.succeed(workspaces),
        recheck: Effect.succeed(workspaces),
        changes: Stream.concat(Stream.make(workspaces), Stream.never),
        get: (id) => {
          const found = workspaces.find((it) => it.id === id)
          return found === undefined
            ? Effect.fail(new Refused({ message: literal(`no ${id}`) }))
            : Effect.succeed(found)
        },
        add: refusedNo,
        update: refusedNo,
        remove: refusedNo,
        byRemote: () => Effect.succeed([]),
        git: refusedNo,
        diff: refusedNo,
        watchGit: () => Stream.fail(new Refused({ message: literal("no") })),
        place: (id, checkout, context) =>
          placing === "never"
            ? Effect.never
            : Effect.gen(function* () {
                const workspace = workspaces.find((it) => it.id === id)
                if (workspace === undefined) {
                  return yield* new Refused({ message: literal(`no ${id}`) })
                }
                kept.placed.push(checkout)
                kept.placedBehind.push(context.behind)
                const path = pathOf(workspace, checkout)
                mkdirSync(path, { recursive: true })
                return { workspace: id, checkout, path } satisfies PlannedPlacement
              }),
      }),
    ),
  )

/** The `RunNotices` that keeps what it is told in `kept`. */
const RecordedNotices = (kept: Seen) =>
  Layer.succeed(
    RunNotices,
    RunNotices.of({ notify: (notice) => Effect.sync(() => void kept.notices.push(notice)) }),
  )

/** The `SessionNotices` that keeps what it is told in `kept`. */
const RecordedSessionNotices = (kept: Seen) =>
  Layer.succeed(
    SessionNotices,
    SessionNotices.of({
      notify: Effect.fn("sessions.SessionNotices.notify")((session, kind) =>
        Effect.sync(() => void kept.sessionNotices.push({ session: session.id, kind })),
      ),
    }),
  )

/** No store, and the kinds of event of the core alone: what the catalog reads of the app here. */
const NoSources = Layer.succeed(
  CatalogSources,
  CatalogSources.of({
    rows: () => Stream.concat(Stream.make([]), Stream.never),
    stores: Stream.concat(Stream.make([]), Stream.never),
    schemas: Stream.concat(Stream.make([]), Stream.never),
    variables: Stream.concat(Stream.make([]), Stream.never),
    eventKinds: Stream.concat(Stream.make(CORE_EVENT_KINDS), Stream.never),
  }),
)

const noStore = () => Effect.die(new Error("no store here"))

/** No store for the bodies of the runs either: `app/RunStores.rpc.test.ts` reads real ones. */
const NoStoreReads = Layer.succeed(
  RunStoreReads,
  RunStoreReads.of({
    get: noStore,
    rows: noStore,
    count: noStore,
    refresh: noStore,
    refreshRow: noStore,
  }),
)

/** The clock of the bodies, without the core's: it waits on Effect's own. */
const PlainRunClock = Layer.succeed(
  RunClock,
  RunClock.of({
    sleepUntil: (at) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis
        if (now < at) yield* Effect.sleep(at - now)
        return { lateMs: Math.max(0, (yield* Clock.currentTimeMillis) - at) }
      }),
  }),
)

/** The core's own kinds of event, declared as the app declares them. */
const CoreEventKinds = Layer.effectDiscard(
  Effect.gen(function* () {
    const kinds = yield* EventKinds
    yield* kinds.declare(CORE_EVENTS_OWNER, CORE_EVENT_KINDS)
  }),
)

/** No rule's yes changes in the runs' own tests: what a rule launched alone still leaves alone. */
const AloneHolds = Layer.succeed(AloneStill, AloneStill.of({ whyNot: () => Effect.succeed(null) }))

/** No space here: every launch Claude asks for waits on its card. */
const NoneAlone = Layer.succeed(LaunchAlone, LaunchAlone.of({ take: () => Effect.succeed(false) }))

/**
 * The runs context wired by hand, as the app will wire it, with its handlers and the catalog's,
 * on `home`: the real catalog (with the core `workspace` kind), the real sessions over the
 * scripted Claude Code, the real events and settings; a double of the workspaces context, whose
 * `place` can hang (a run cut while preparing); notices kept in `kept`.
 */
export const runsApp = (
  home: string,
  workspaces: ReadonlyArray<Workspace>,
  placing: Placing = "at once",
  kept: Seen = seen(),
  alone: AloneStillHolder | null = null,
) => {
  const services = RunsLive.pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        RecordedNotices(kept),
        NoStoreReads,
        LinkedSessionsLive,
        ClaudeLimitLive,
        PlainRunClock,
        NoneAlone,
        alone === null ? AloneHolds : AloneStillLive(alone),
      ),
    ),
    Layer.provideMerge(CatalogLive.pipe(Layer.provideMerge(NoSources))),
    Layer.provideMerge(SessionsLive),
    Layer.provideMerge(
      Layer.mergeAll(
        RecordedSessionNotices(kept),
        SilentWriteNotes.layer,
        typeof placing === "string"
          ? Layer.mergeAll(
              FakeWorkspaces(workspaces, placing, kept),
              GitReads.layer,
              GitSnapshots.layer,
            )
          : WorkspacesLive,
      ),
    ),
    Layer.provideMerge(
      Layer.merge(WouldDos.layer, CoreEventKinds.pipe(Layer.provideMerge(EventsLive))),
    ),
    Layer.provideMerge(SettingsLive),
    Layer.provideMerge(
      Layer.mergeAll(Redactor.layer, ShellCommands.layer, PluginGate.layer(new Map())),
    ),
    Layer.provideMerge(
      Layer.mergeAll(
        KeeperProcess.none,
        ScriptedClaudeCode.layer({ hub: kept.claude, pace: 0 }),
        Layer.succeed(AppInfo, {
          mode: "test",
          version: "test",
          project: { name: "test", root: home },
          home,
          port: null,
          startedAt: 0,
        }),
      ),
    ),
    Layer.provideMerge(
      WorkspacePortsAt(
        home,
        typeof placing === "string" || placing.real === null ? {} : { cloner: placing.real },
      ),
    ),
    Layer.provideMerge(Home.layerAt(home)),
  )
  return Layer.mergeAll(RunHandlers, QueueHandlers, CatalogHandlers).pipe(
    Layer.provideMerge(services),
    Layer.provideMerge(NodeServices.layer),
  )
}

/** A home with the folder of the workspace `api`. */
export const withHome = <A, E, R>(test: (home: string, folder: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const home = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-runs-" }))
    const folder = join(home, "api")
    mkdirSync(folder)
    return yield* test(home, folder)
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** The plan the launch dialog would show: made with the catalog's snapshot and targets. */
export const planFor = (
  subject: Subject,
  targets: ReadonlyArray<{ readonly kind: string; readonly id: string }>,
  workspaces: ReadonlyArray<Workspace>,
  inputs: LaunchRequest["inputs"] = {},
) =>
  Effect.gen(function* () {
    const catalog = yield* RpcTest.makeClient(CatalogRpcs)
    const snapshot = Option.getOrThrow(yield* Stream.runHead(catalog.WatchCatalog()))
    const launchable = launchableIn(snapshot, subject)
    if (launchable === null) throw new Error("unknown subject")
    const found = yield* catalog.ListTargets({ refs: targets })
    return plan({
      launchable,
      targets: found.flatMap((it) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces,
      reads: {},
      choices: { ...NO_CHOICES, inputs },
    })
  })

/** The request the launch dialog would send; a plan that still needs something throws its needs. */
export const requestFor = (
  subject: Subject,
  targets: ReadonlyArray<{ readonly kind: string; readonly id: string }>,
  workspaces: ReadonlyArray<Workspace>,
  inputs: LaunchRequest["inputs"] = {},
) =>
  Effect.map(planFor(subject, targets, workspaces, inputs), (planned) => {
    if (planned.request === null) throw new Error(JSON.stringify(planned.needs))
    return planned.request
  })

export const runsClient = RpcTest.makeClient(RunRpcs)

/** The run `id` once `when` holds of it, within 10 seconds. */
export const runWhen = (id: string, when: (run: Run) => boolean) =>
  Effect.gen(function* () {
    const runs = yield* Runs
    return yield* runs
      .watch(id)
      .pipe(
        Stream.filter(when),
        Stream.runHead,
        Effect.map(Option.getOrThrow),
        Effect.timeout("10 seconds"),
      )
  })

/** The run `id` once it ended well or not. */
export const runEnded = (id: string) =>
  runWhen(id, (run) => run.status === "succeeded" || run.status === "failed")

/** The run `id` once its status is one of `statuses`, within 10 seconds. */
export const waitStatus = (id: string, ...statuses: ReadonlyArray<RunStatus>) =>
  runWhen(id, (run) => statuses.includes(run.status))

/*
 * The guard tests' words for what came of what they start. A launch, a rule's firing or a
 * plugin's launch alone either `started` (its run is on its way), is `held` (it waits: for my
 * go-ahead, for a place), was `skipped` (a guardrail, or the same action already there), or was
 * `refused` (to whoever asked, with why). How the core keeps that (a refusal, a firing's state, a
 * run that waits) is read here alone: a change that turns a refusal into a wait changes these
 * functions and the one assertion that says so, never the rest of a test.
 */

/** What came of a launch: its run when there is one, and why it did not start when it did not. */
export interface Launched {
  readonly outcome: "started" | "held" | "refused"
  readonly run: Run | null
  readonly needs: ReadonlyArray<Need>
  readonly message: Text | null
}

/**
 * Whether the run `id` waits in the queue now: the gate holds it for a reason (`admit`). One the
 * gate is about to start, or started, is not held.
 */
export const heldNow = (id: string) =>
  Effect.gen(function* () {
    const view = Option.getOrThrow(yield* Stream.runHead((yield* Gate).view))
    return admit(view.state, yield* Clock.currentTimeMillis).held.has(id)
  })

/** Launches with `launching` (mine, a rule's, a plugin's alone) and says what came of it. */
export const launch = <R>(launching: Effect.Effect<Run, LaunchRefused, R>) =>
  launching.pipe(
    Effect.flatMap((run) =>
      Effect.map(
        heldNow(run.id),
        (held): Launched => ({
          outcome: held ? "held" : "started",
          run,
          needs: [],
          message: null,
        }),
      ),
    ),
    Effect.catchTag("LaunchRefused", (refused) =>
      Effect.succeed<Launched>({
        outcome: "refused",
        run: null,
        needs: refused.needs,
        message: refused.message,
      }),
    ),
  )

/** The run of `launched`, which must have one. */
export const runOf = (launched: Launched): Run => {
  if (launched.run === null) throw new Error(`no run: ${launched.outcome}`)
  return launched.run
}

/** What came of one event for one rule, as the tests read it. */
export interface Fired {
  readonly outcome: "started" | "held" | "skipped"
  readonly id: string
  readonly event: FiringEvent
  readonly target: EntityRef | null
  readonly root: string | null
  readonly depth: number
  /** `alone` when it went toward its launch by itself, `ask` when it waited for me from the start. */
  readonly mode: Firing["mode"]
  /** The run it launched, or the run already there that made it skip. */
  readonly run: string | null
  readonly note: Text | null
  readonly released: boolean
  readonly settledAt: number
}

/**
 * What came of `firing`; `null` while it is launching. Skipped: it says why. Launched: its run is
 * in the queue, `held` while the gate holds it there (for my go-ahead, for a place, the pause),
 * `started` otherwise (`held` says which, `heldNow`).
 */
export const firedOf = (firing: Firing, held: boolean): Fired | null => {
  const outcome =
    firing.status === "skipped"
      ? "skipped"
      : firing.status === "launched"
        ? held
          ? "held"
          : "started"
        : null
  if (outcome === null) return null
  return {
    outcome,
    id: firing.id,
    event: firing.event,
    target: firing.target,
    root: firing.root,
    depth: firing.depth,
    mode: firing.mode,
    run: firing.run,
    note: firing.note,
    released: firing.released === true,
    settledAt: firing.settledAt,
  }
}

/**
 * What came of `event` for the rule `rule` of `owner`, once it settled (10 seconds at most), read
 * from `firings` (every firing kept, at once and on every change), and its run from the queue
 * (`held`: whether the gate holds a run now, `heldNow` by default).
 */
export const fire = <E, R, E2 = never, R2 = Gate>(
  firings: Stream.Stream<ReadonlyArray<Firing>, E, R>,
  event: string,
  rule = "r-1",
  owner = "acme",
  held: (run: string) => Effect.Effect<boolean, E2, R2> = heldNow as never,
) =>
  firings.pipe(
    Stream.map((all) => all.find((one) => one.id === firingIdOf({ owner, id: rule }, event))),
    Stream.filter((found): found is Firing => found !== undefined && found.status !== "launching"),
    Stream.mapEffect((found) =>
      Effect.map(
        found.status === "launched" && found.run !== null ? held(found.run) : Effect.succeed(false),
        (held) => firedOf(found, held),
      ),
    ),
    Stream.filter((fired): fired is Fired => fired !== null),
    Stream.runHead,
    Effect.map(Option.getOrThrow),
    Effect.timeout("10 seconds"),
  )

/**
 * My go-ahead to the run `id`, which waits for it, on the plan it has now (`ApproveRuns`): the ids
 * whose plan changed come back.
 */
export const approve = (id: string) =>
  Effect.gen(function* () {
    const run = yield* (yield* Runs).get(id)
    const queue = yield* RpcTest.makeClient(QueueRpcs)
    return (yield* queue.ApproveRuns({ runs: [{ id, seen: run.request.seen }] })).changed
  })

/** The run `id` as its file of `home` keeps it, once `when` holds of it (two seconds at most). */
export const onDisk = (home: string, id: string, when: (run: Run) => boolean) =>
  Effect.gen(function* () {
    const read = Effect.sync((): Run | null => {
      const path = join(home, RUNS_FOLDER, `${id}.json`)
      if (!existsSync(path)) return null
      try {
        return (JSON.parse(readFileSync(path, "utf8")) as { run: Run }).run
      } catch {
        // Read while it is written.
        return null
      }
    })
    const run = yield* eventually(read, (it) => it !== null && when(it))
    if (run === null || !when(run)) throw new Error(`run ${id} is not kept as expected`)
    return run
  })

const DAY = 24 * 60 * 60 * 1000

/**
 * A run as a run file keeps it: `id` of `status`, of the kind `acme`, ended `daysAgo` days before
 * `now` when its status is an end.
 */
export const storedRun = (
  now: number,
  id: string,
  status: RunStatus,
  daysAgo: number,
  patch: Partial<Run> = {},
): Run => ({
  id,
  subject: { kind: "acme", name: "build" },
  digest: "digest",
  label: literal("build"),
  targets: {},
  placement: { workspace: "ws-1", checkout: { _tag: "Main" }, path: "/w/api" },
  launchedBy: { _tag: "Me" },
  parent: null,
  paused: false,
  abandoning: false,
  receipt: null,
  base: null,
  changed: null,
  sessions: [],
  status,
  waits: [],
  waitingForMe: false,
  readOutside: false,
  result: null,
  produced: [],
  error: null,
  exit: null,
  limit: null,
  usage: null,
  hold: null,
  claims: { folder: null, target: null, claude: false },
  group: null,
  tell: null,
  checked: null,
  now: null,
  createdAt: now - (daysAgo + 1) * DAY,
  startedAt: now - (daysAgo + 1) * DAY,
  endedAt:
    status === "succeeded" || status === "failed" || status === "cancelled"
      ? now - daysAgo * DAY
      : null,
  updatedAt: now - daysAgo * DAY,
  grant: ME_GRANT,
  request: {
    subject: { kind: "acme", name: "build" },
    targets: {},
    inputs: {},
    workspace: "ws-1",
    seen: "",
  },
  inputs: [],
  outputs: {},
  fromParent: null,
  page: null,
  checks: null,
  outputForm: null,
  declared: null,
  ...patch,
})
