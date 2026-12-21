import { dataSourceId, literal, type Workspace } from "@daive/sdk/contracts"
import type { ActionKind, RunScope } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Option, Stream } from "effect"
import { Catalog } from "../../../src/server/catalog/index.ts"
import { Launcher } from "../../../src/server/runs/index.ts"
import { coreClient, pluginClient, TestApp } from "../../../src/testing/index.ts"
import { Tally } from "../../fixtures/plugins/tally/src/shared/plugin.ts"
import { first, keyOf, TALLY } from "../../helpers.ts"
import { WorkspacePortsAt } from "../workspaces/ports.ts"
import { makeRepo } from "../workspaces/repos.ts"

// Real git on a real repository: slower than the default 5 s when the machine is busy.
vi.setConfig({ testTimeout: 60_000 })

/** The real app with the plugin `tally`, and the repository `api` added as a workspace. */
const withApp = <A, E, R>(test: (workspace: string) => Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "daive-reads-" }))
    const home = `${root}/home`
    yield* fs.makeDirectory(`${home}/user-home`, { recursive: true })
    yield* makeRepo(`${home}/user-home`, "api").pipe(Effect.provide(WorkspacePortsAt(root)))
    return yield* Effect.gen(function* () {
      const client = yield* coreClient
      const { id } = yield* client.AddWorkspace({ path: "~/api" })
      yield* first(client.WatchWorkspaces(), (all: ReadonlyArray<Workspace>) =>
        all.some((one) => one.id === id),
      )
      return yield* test(id)
    }).pipe(Effect.provide(TestApp({ home, plugins: [TALLY] })))
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** Runs `body` as the body of a run of another plugin's kind; the run once it ended. */
const ranWith = (workspace: string, body: (scope: RunScope) => Effect.Effect<void>) =>
  Effect.gen(function* () {
    const kind: ActionKind = {
      kind: "probe",
      label: literal("Probe"),
      definitions: Stream.concat(
        Stream.make([
          {
            name: "read",
            label: literal("Read"),
            description: literal("Read"),
            inputs: [],
            outputs: [],
            bindings: [{ kind: "workspace" }],
            effects: "read",
            issues: [],
          },
        ]),
        Stream.never,
      ),
      start: body,
    }
    yield* (yield* Catalog).registerActionKind("probe", kind)
    const client = yield* coreClient
    yield* first(client.WatchCatalog(), (all) =>
      all.launchables.some((one) => one.subject.kind === "probe"),
    )
    const run = yield* (yield* Launcher).launchByTrigger("probe", {
      trigger: "test",
      subject: { kind: "probe", name: "read" },
      targets: [{ kind: "workspace", id: workspace }],
    })
    return yield* first(
      client.WatchRun({ id: run.id }),
      (one) => one.status === "succeeded" || one.status === "failed",
    ).pipe(Effect.timeout("15 seconds"))
  }).pipe(Effect.scoped)

describe("the stores of the plugins, read by a run's body", () => {
  it.live("are read by whole names, once refreshed, and mark the run", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const tally = yield* pluginClient(Tally)
        yield* client.RefreshDataSource({ id: dataSourceId("tally", "ticks", "all") })
        yield* tally.Bump()
        yield* tally.Bump()
        const read: Array<unknown> = []
        const run = yield* ranWith(workspace, ({ stores }) =>
          Effect.gen(function* () {
            read.push(yield* stores.count({ kind: "tally.tick" }))
            yield* stores.refresh("tally.ticks")
            const even = { kind: "tally.tick", where: { parity: "even" }, source: "tally.ticks" }
            read.push((yield* stores.rows(even)).map((row) => row.id))
            read.push(Option.isSome(yield* stores.get("tally.tick", 1)))
          }).pipe(Effect.orDie),
        )
        assert.deepStrictEqual([run.status, run.readOutside], ["succeeded", true])
        assert.deepStrictEqual(read, [0, [2], true])
      }),
    ),
  )

  it.live("leave the run unmarked when it reads nothing: a refusal, a refresh", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const refused: Array<string | null> = []
        const run = yield* ranWith(workspace, ({ stores }) =>
          Effect.gen(function* () {
            const unknown = yield* Effect.flip(stores.rows({ kind: "tally.tock" }))
            refused.push(keyOf(unknown.message))
            assert.include(unknown.reason, "tally.tock")
            yield* Effect.orDie(stores.refresh("tally.ticks"))
          }).pipe(Effect.orDie),
        )
        assert.deepStrictEqual([run.status, run.readOutside], ["succeeded", false])
        assert.deepStrictEqual(refused, ["core.store.unknownKind"])
      }),
    ),
  )

  it.live("read a row again without marking the run, and say false for a row nothing holds", () =>
    withApp((workspace) =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const tally = yield* pluginClient(Tally)
        yield* client.RefreshDataSource({ id: dataSourceId("tally", "ticks", "all") })
        yield* tally.Bump()
        const answers: Array<unknown> = []
        const run = yield* ranWith(workspace, ({ stores }) =>
          Effect.gen(function* () {
            // The tick 1 is at the counter, not yet in the store: nothing holds it.
            answers.push(yield* stores.refreshRow("tally.tick", 1))
            // The read it asked for brought it in: now the one instance holds it.
            yield* stores.refresh("tally.ticks")
            answers.push(yield* stores.refreshRow("tally.tick", 1))
            answers.push(yield* stores.refreshRow("tally.tick", 99))
            answers.push(keyOf((yield* Effect.flip(stores.refreshRow("tally.tock", 1))).message))
          }).pipe(Effect.orDie),
        )
        assert.deepStrictEqual([run.status, run.readOutside], ["succeeded", false])
        assert.deepStrictEqual(answers, [false, true, false, "core.store.unknownKind"])
      }),
    ),
  )
})
