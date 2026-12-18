import {
  type ActionDef,
  admit,
  type CatalogSnapshot,
  LAUNCH_MANY_AT_MOST,
  literal,
  NO_CHOICES,
  plan,
  type QueueView,
  type Refused,
  type Run,
  type RunStart,
  type Subject,
  subjectKey,
  type TargetLookup,
  WORKSPACE_KIND,
} from "@daive/sdk/contracts"
import type { ActionKind } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { coreClient, TestApp } from "../../../src/testing/index.ts"
import { first, keyOf } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

/** A Daive on a home whose person's folder holds the repository `api`, added as a workspace. */
const withApp = <A, E, R>(test: (workspace: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-queue-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
    yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const workspace = (yield* client.AddWorkspace({ path: "~/api" })).id
      return yield* test(workspace)
    }).pipe(Effect.provide(TestApp({ home })), Effect.scoped)
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** Registers the kind `acme`, whose one action reads the workspace and works until stopped. */
const registerAcme = Effect.gen(function* () {
  const catalog = yield* Catalog
  const work: ActionDef = {
    name: "work",
    label: literal("work"),
    description: literal("work"),
    inputs: [],
    outputs: [],
    bindings: [{ kind: WORKSPACE_KIND }],
    effects: "read",
    issues: [],
  }
  yield* catalog.registerActionKind("acme", {
    kind: "acme",
    label: literal("Acme"),
    definitions: Stream.concat(Stream.make([work]), Stream.never),
    start: (() => Effect.never) satisfies ActionKind["start"],
  })
})

/** The request of `acme:work` on the workspace, planned as the dialog plans it. */
const requestOf = (workspace: string) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const subject: Subject = { kind: "acme", name: "work" }
    const snapshot = yield* first(client.WatchCatalog(), (it: CatalogSnapshot) =>
      it.launchables.some((one) => subjectKey(one.subject) === subjectKey(subject)),
    )
    const launchable = snapshot.launchables.find(
      (one) => subjectKey(one.subject) === subjectKey(subject),
    )
    if (launchable === undefined) return yield* Effect.die("unknown subject")
    const found = yield* client.ListTargets({ refs: [{ kind: WORKSPACE_KIND, id: workspace }] })
    const planned = plan({
      launchable,
      targets: found.flatMap((it: TargetLookup) => (it._tag === "Found" ? [it.snapshot] : [])),
      kinds: snapshot.targetKinds,
      workspaces: yield* first(client.WatchWorkspaces()),
      reads: {},
      choices: NO_CHOICES,
    })
    if (planned.request === null) return yield* Effect.die(JSON.stringify(planned.needs))
    return planned.request
  })

/** Launches `acme:work` on the workspace as the dialog would, planned as it plans; `start`. */
const launch = (workspace: string, start?: RunStart) =>
  Effect.gen(function* () {
    const client = yield* coreClient
    const request = yield* requestOf(workspace)
    return (yield* client.Launch({ request, ...(start === undefined ? {} : { start }) })).run
  })

/** The queue as the page reads it, once `when` holds of it. */
const queueWhen = (when: (view: QueueView) => boolean) =>
  Effect.flatMap(coreClient, (client) =>
    first(client.WatchQueue(), when).pipe(Effect.timeout("10 seconds")),
  )

/** The order of the queued runs, and why each waits, as the page works them out. */
const orderOf = (view: QueueView) => admit(view.state, Date.now()).order

const runWhen = (id: string, when: (run: Run) => boolean) =>
  Effect.flatMap(coreClient, (client) =>
    first(client.WatchRun({ id }), when).pipe(Effect.timeout("10 seconds")),
  )

describe("the queue, over RPC", () => {
  it.live("is watched, moved and started now; paused, nothing leaves it", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* registerAcme
        const settings = yield* first(client.WatchPreferences())
        yield* client.SetPreferences({ patch: { runs: { ...settings.runs, paused: true } } })

        const one = yield* launch(workspace)
        const two = yield* launch(workspace)
        assert.deepStrictEqual([one.status, two.status], ["queued", "queued"])
        const view = yield* queueWhen((it) => it.state.runs.length === 2)
        assert.deepStrictEqual(orderOf(view), [one.id, two.id])
        assert.isTrue(view.state.limits.paused)

        yield* client.MoveRuns({ ids: [two.id], to: { _tag: "First" } })
        yield* queueWhen((it) => orderOf(it)[0] === two.id)
        const refused = yield* Effect.flip(
          client.MoveRuns({ ids: [two.id], to: { _tag: "After", run: "gone" } }),
        )
        assert.strictEqual(keyOf((refused as Refused).message), "core.queue.moveChanged")

        // Started now, past the pause; the other stays.
        yield* client.SetRunStart({ id: one.id, start: { _tag: "Now", over: false } })
        yield* runWhen(one.id, (it) => it.status === "running")
        assert.strictEqual((yield* runWhen(two.id, () => true)).status, "queued")

        // Nothing waits for my go-ahead: nothing to approve, nothing changed.
        const approved = yield* client.ApproveRuns({ runs: [{ id: two.id, seen: "" }] })
        assert.deepStrictEqual(approved.changed, [two.id])

        yield* client.SetPreferences({ patch: { runs: { ...settings.runs, paused: false } } })
        yield* runWhen(two.id, (it) => it.status === "running")
      }),
    ),
  )

  it.live("is launched into with Start now, or not before an hour", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* registerAcme
        const settings = yield* first(client.WatchPreferences())
        yield* client.SetPreferences({ patch: { runs: { ...settings.runs, paused: true } } })

        // Launched in its turn, it waits; launched with Start now, it goes past the pause.
        const inTurn = yield* launch(workspace)
        assert.strictEqual(inTurn.status, "queued")
        const now = yield* launch(workspace, { _tag: "Now", over: false })
        assert.notStrictEqual(now.status, "queued")
        yield* runWhen(now.id, (it) => it.status === "running")
        const at = Date.now() + 3_600_000
        const later = yield* launch(workspace, { _tag: "NotBefore", at })
        assert.deepStrictEqual(
          [later.status, (yield* runWhen(later.id, () => true)).hold?.notBefore],
          ["queued", at],
        )
        assert.strictEqual((yield* runWhen(inTurn.id, () => true)).status, "queued")
      }),
    ),
  )

  it.live("takes a batch: one run per request, one group, a refused one stops no other", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        yield* registerAcme
        const settings = yield* first(client.WatchPreferences())
        yield* client.SetPreferences({ patch: { runs: { ...settings.runs, paused: true } } })

        const request = yield* requestOf(workspace)
        // Twelve targets checked; what the dialog showed of the sixth changed since.
        const requests = Array.from({ length: 12 }, (_, index) =>
          index === 5 ? { ...request, seen: "stale" } : request,
        )
        const made = yield* client.LaunchMany({ requests, start: { _tag: "InTurn" } })
        assert.strictEqual(made.launched.length, 11)
        assert.deepStrictEqual(
          made.refused.map((one) => [one.index, one.needs.map((need) => need._tag)]),
          [[5, ["Changed"]]],
        )
        // Each carries the batch's label, and they wait one after the other, as asked.
        const runs = yield* first(client.WatchRuns({ limit: 50 }), (all) => all.length === 11)
        assert.isTrue(runs.every((run) => run.group === made.group && run.status === "queued"))
        const view = yield* queueWhen((it) => it.state.runs.length === 11)
        assert.deepStrictEqual(orderOf(view), made.launched)

        // Past the most, nothing is launched.
        const tooMany = yield* Effect.flip(
          client.LaunchMany({
            requests: Array.from({ length: LAUNCH_MANY_AT_MOST + 1 }, () => request),
            start: { _tag: "InTurn" },
          }),
        )
        assert.strictEqual(keyOf((tooMany as Refused).message), "core.queue.tooMany")
        assert.strictEqual((yield* first(client.WatchRuns({ limit: 300 }))).length, 11)
      }),
    ),
  )
})
