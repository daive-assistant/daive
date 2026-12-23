import { fileURLToPath } from "node:url"
import { coreClient, TestApp, until } from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  isEnded,
  plan,
  type Run,
  subjectKey,
  type TargetLookup,
  WORKSPACE_KIND,
  type Workspace,
} from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { Effect, FileSystem, type Layer, type Scope } from "effect"

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))
/** Its action `refreshed` reads a merge request again and says what the catalog then resolves. */
const CALLER = fileURLToPath(new URL("./fixtures/caller", import.meta.url))

/** A merge request as the store holds it: its row, and the rows it owns; `null` for none. */
export interface StoredMergeRequest {
  readonly data: Readonly<Record<string, unknown>>
  readonly owned: ReadonlyArray<Readonly<Record<string, unknown>>>
}

/** What the action `refreshed` says of a merge request. */
export interface Refreshed {
  /** Whether an instance held it, and read it again. */
  readonly held: boolean
  readonly resolved: Readonly<Record<string, unknown>> | null
  readonly before: StoredMergeRequest | null
  readonly after: StoredMergeRequest | null
}

type CoreNeeds = Layer.Success<ReturnType<typeof TestApp>> | Scope.Scope

/**
 * The app with GitLab and the test plugin `caller`, and a run of its action `refreshed` on the
 * merge request `target` (GitLab's global id), as the code I write asks for a row.
 */
export const withRefreshed = <A, E>(
  body: (
    refreshed: (target: string) => Effect.Effect<Refreshed, unknown, CoreNeeds>,
  ) => Effect.Effect<A, E, CoreNeeds>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "G-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home/api`, { recursive: true })
    return yield* Effect.gen(function* () {
      yield* (yield* coreClient).AddWorkspace({ path: "~/api" })
      return yield* body(refreshedOf)
    }).pipe(Effect.provide(TestApp({ home, plugins: [PLUGIN, CALLER] })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const refreshedOf = (target: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const workspaces = yield* until(
      core.WatchWorkspaces(),
      (all: ReadonlyArray<Workspace>) => all.length > 0,
    )
    const isRefreshed = (one: CatalogSnapshot["launchables"][number]) =>
      subjectKey(one.subject) === "caller:refreshed"
    const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some(isRefreshed),
    )
    const launchable = snapshot.launchables.find(isRefreshed)
    if (launchable === undefined) return yield* Effect.die("no refreshed")
    const found = yield* core.ListTargets({
      refs: workspaces.map(({ id }) => ({ kind: WORKSPACE_KIND, id })),
    })
    const planned = plan({
      launchable,
      targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces,
      reads: {},
      choices: { inputs: { target }, workspace: null },
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    const { run } = yield* core.Launch({ request: planned.request })
    const ended = yield* until(core.WatchRun({ id: run.id }), (it: Run) => isEnded(it.status))
    if (ended.status !== "succeeded") return yield* Effect.die(JSON.stringify(ended.error))
    return JSON.parse(String(ended.outputs.result)) as Refreshed
  })
