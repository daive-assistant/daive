import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import {
  CatalogRpcs,
  type Checkout,
  CORE_EVENT_KINDS,
  CORE_EVENTS_OWNER,
  type LaunchRequest,
  launchableIn,
  literal,
  type NewNotification,
  NO_CHOICES,
  type PlannedPlacement,
  plan,
  Refused,
  type Run,
  RunRpcs,
  type RunStatus,
  type Subject,
  type Workspace,
  worktreeFolderOf,
  worktreePathFor,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { Effect, FileSystem, Layer, Option, Stream } from "effect"
import { RpcTest } from "effect/rpc"
import { LinkedSessionsLive } from "../../../src/server/app/LinkedSessionsLive.ts"
import { CatalogHandlers, CatalogLive, CatalogSources } from "../../../src/server/catalog/index.ts"
import { EventKinds, EventsLive } from "../../../src/server/events/index.ts"
import { AppInfo, Home, Redactor } from "../../../src/server/platform/index.ts"
import {
  RUNS_FOLDER,
  RunHandlers,
  RunNotices,
  RunStoreReads,
  Runs,
  RunsLive,
} from "../../../src/server/runs/index.ts"
import {
  ScriptedClaudeCode,
  ScriptedHub,
  SessionsLive,
  SilentNotices,
} from "../../../src/server/sessions/index.ts"
import { MemoryVault, SecretsRedaction, SettingsLive } from "../../../src/server/settings/index.ts"
import { Workspaces, Worktrees } from "../../../src/server/workspaces/index.ts"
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
  addedAt: 0,
})

/** What a test's app keeps of what it was asked: the checkouts placed, the notices sent. */
export interface Seen {
  /** Every checkout `place` was asked for, the latest last. */
  readonly placed: Array<Checkout>
  /** Every notice the runs sent, the latest last. */
  readonly notices: Array<NewNotification>
  /** The scripted Claude Code: every conversation it opened (`opened`), the latest last. */
  readonly claude: ScriptedHub
}

export const seen = (): Seen => ({ placed: [], notices: [], claude: new ScriptedHub() })

/** How `place` behaves: at once (making the folder), or never (a run cut while preparing). */
export type Placing = "at once" | "never"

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
 * refused), and worktrees that list none (the core `worktree` kind publishes nothing).
 */
export const FakeWorkspaces = (
  workspaces: ReadonlyArray<Workspace>,
  placing: Placing,
  kept: Seen,
) =>
  Layer.mergeAll(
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
        place: (id, checkout) =>
          placing === "never"
            ? Effect.never
            : Effect.gen(function* () {
                const workspace = workspaces.find((it) => it.id === id)
                if (workspace === undefined) {
                  return yield* new Refused({ message: literal(`no ${id}`) })
                }
                kept.placed.push(checkout)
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

/** No store, and the kinds of event of the core alone: what the catalog reads of the app here. */
const NoSources = Layer.succeed(
  CatalogSources,
  CatalogSources.of({
    rows: () => Stream.concat(Stream.make([]), Stream.never),
    stores: Stream.concat(Stream.make([]), Stream.never),
    eventKinds: Stream.concat(Stream.make(CORE_EVENT_KINDS), Stream.never),
  }),
)

const noStore = () => Effect.die(new Error("no store here"))

/** No store for the bodies of the runs either: `app/RunStores.rpc.test.ts` reads real ones. */
const NoStoreReads = Layer.succeed(
  RunStoreReads,
  RunStoreReads.of({ get: noStore, rows: noStore, count: noStore, refresh: noStore }),
)

/** The core's own kinds of event, declared as the app declares them. */
const CoreEventKinds = Layer.effectDiscard(
  Effect.gen(function* () {
    const kinds = yield* EventKinds
    yield* kinds.declare(CORE_EVENTS_OWNER, CORE_EVENT_KINDS)
  }),
)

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
) => {
  const services = RunsLive.pipe(
    Layer.provideMerge(Layer.mergeAll(RecordedNotices(kept), NoStoreReads, LinkedSessionsLive)),
    Layer.provideMerge(CatalogLive.pipe(Layer.provideMerge(NoSources))),
    Layer.provideMerge(SessionsLive),
    Layer.provideMerge(
      Layer.mergeAll(SilentNotices.layer, FakeWorkspaces(workspaces, placing, kept)),
    ),
    Layer.provideMerge(CoreEventKinds.pipe(Layer.provideMerge(EventsLive))),
    Layer.provideMerge(SecretsRedaction),
    Layer.provideMerge(SettingsLive),
    Layer.provideMerge(Redactor.layer),
    Layer.provideMerge(
      Layer.mergeAll(
        MemoryVault.layer,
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
    Layer.provideMerge(WorkspacePortsAt(home)),
    Layer.provideMerge(Home.layerAt(home)),
  )
  return Layer.mergeAll(RunHandlers, CatalogHandlers).pipe(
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
  attended: true,
  paused: false,
  abandoning: false,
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
  createdAt: now - (daysAgo + 1) * DAY,
  startedAt: now - (daysAgo + 1) * DAY,
  endedAt:
    status === "succeeded" || status === "failed" || status === "cancelled"
      ? now - daysAgo * DAY
      : null,
  updatedAt: now - daysAgo * DAY,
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
  outputForm: null,
  ...patch,
})
