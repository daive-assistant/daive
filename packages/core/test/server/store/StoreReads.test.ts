import { isTextKey, literal } from "@daive/sdk/contracts"
import { defineStore, ref } from "@daive/sdk/plugin"
import type { Batch, RunRowQuery, RunStores, StoreRefused } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Layer, Option, Ref, type Scope } from "effect"
import { Home, PluginGate, Redactor } from "../../../src/server/platform/index.ts"
import { DataSources, StoreLive, StoreReads, Stores } from "../../../src/server/store/index.ts"

const MINUTE = 60_000
const EVERY = { everyMs: 10 * MINUTE }

const FORGE = defineStore({
  kinds: {
    project: { id: "number", fields: { path: "string" } },
    merge_request: {
      id: "string",
      fields: {
        state: "string",
        draft: "boolean",
        size: "number",
        labels: "string[]",
        project: ref("project"),
      },
      lazy: ["commits"],
    },
    pipeline: {
      id: "number",
      fields: { mergeRequest: ref("merge_request", { owner: true }), status: "string" },
    },
  },
  sources: {
    mine: { label: literal("Mine"), kinds: ["merge_request"] },
    view: { label: literal("View"), kinds: ["merge_request"] },
    projects: { label: literal("Projects"), kinds: ["project"] },
  },
})

const mr = (id: string, data: Readonly<Record<string, unknown>> = {}) => ({
  id,
  data: { state: "opened", draft: false, size: 1, labels: [], project: 1, ...data },
})

/** What each instance of the merge requests' sources reads. */
const BATCHES: Readonly<Record<string, Batch>> = {
  me: {
    full: true,
    rows: {
      merge_request: [
        {
          ...mr("a", { labels: ["bug"] }),
          children: { pipeline: [{ id: 1, data: { status: "failed" } }] },
        },
        mr("b", { state: "merged", size: 2 }),
      ],
    },
  },
  team: { full: true, rows: { merge_request: [mr("b", { state: "merged", size: 2 }), mr("c")] } },
  all: { full: true, rows: { merge_request: [mr("d", { draft: true })] } },
}

/**
 * The store of `forge`, read by `mine` (two instances, `me` and `team`) and `view` (`all`), with
 * the reads asked so far by `<source>:<instance>`.
 */
const withForge = <A, E>(
  test: (
    stores: RunStores,
    reads: Effect.Effect<ReadonlyArray<string>>,
  ) => Effect.Effect<A, E, Stores | DataSources | StoreReads | Scope.Scope>,
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-store-reads-" })
    return yield* Effect.gen(function* () {
      yield* (yield* Stores).declare("forge", FORGE)
      const asked = yield* Ref.make<ReadonlyArray<string>>([])
      const facet = yield* (yield* DataSources).facetOf("forge")
      for (const [source, keys] of [
        ["mine", ["me", "team"]],
        ["view", ["all"]],
      ] as const) {
        const handle = yield* facet.source<{ readonly key: string }>(source, {
          read: ({ key }) =>
            Effect.as(
              Ref.update(asked, (all) => [...all, `${source}:${key}`]),
              BATCHES[key] ?? { full: true, rows: {} },
            ),
        })
        for (const key of keys) {
          yield* handle.open(key, { key }, EVERY)
          yield* handle.refresh(key)
        }
      }
      yield* Ref.set(asked, [])
      return yield* test(yield* StoreReads, Ref.get(asked))
    }).pipe(
      Effect.provide(
        StoreLive.pipe(
          Layer.provideMerge(Layer.merge(Redactor.layer, PluginGate.layer(new Map()))),
          Layer.provideMerge(Home.layerAt(directory)),
        ),
      ),
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const MR = "forge.merge_request"

const idsOf = (stores: RunStores, query: RunRowQuery) =>
  Effect.map(stores.rows(query), (rows) => rows.map((row) => row.id))

/** The key of the refusal, its English sentence being there too. */
const refusalOf = <A>(read: Effect.Effect<A, StoreRefused>) =>
  Effect.map(Effect.flip(read), ({ message, reason }) => {
    assert.isAbove(reason.length, 10)
    assert.notInclude(reason, "core.store")
    return isTextKey(message) ? message.key.replace("core.store.", "") : null
  })

describe("the stores read by whole names", () => {
  it.live("gives a row, the rows by id, and how many there are", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        const row = Option.getOrThrow(yield* stores.get(MR, "a"))
        assert.deepStrictEqual([row.id, row.data.state], ["a", "opened"])
        assert.isTrue(Option.isNone(yield* stores.get(MR, "z")))
        assert.isTrue(Option.isSome(yield* stores.get("forge.pipeline", 1)))
        assert.deepStrictEqual(yield* idsOf(stores, { kind: MR }), ["a", "b", "c", "d"])
        assert.strictEqual(yield* stores.count({ kind: MR }), 4)
        // A cut keeps the first ones; the count does not know of it.
        assert.deepStrictEqual(yield* idsOf(stores, { kind: MR, limit: 2 }), ["a", "b"])
        assert.strictEqual(yield* stores.count({ kind: MR, limit: 2 }), 4)
      }),
    ),
  )

  it.live("narrows by each type of field, and by what any instance of a source holds", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        const where = (fields: NonNullable<RunRowQuery["where"]>) =>
          idsOf(stores, { kind: MR, where: fields })
        assert.deepStrictEqual(yield* where({ state: "merged" }), ["b"])
        assert.deepStrictEqual(yield* where({ draft: true }), ["d"])
        assert.deepStrictEqual(yield* where({ size: 2, state: "merged" }), ["b"])
        assert.deepStrictEqual(yield* where({ labels: "bug" }), ["a"])
        assert.strictEqual((yield* where({ project: 1 })).length, 4)

        // `b` is held by both instances: given once.
        const mine = { kind: MR, source: "forge.mine" }
        assert.deepStrictEqual(yield* idsOf(stores, mine), ["a", "b", "c"])
        assert.strictEqual(yield* stores.count(mine), 3)
        assert.deepStrictEqual(yield* idsOf(stores, { kind: MR, source: "forge.view" }), ["d"])
        // What a row owns comes with it.
        assert.deepStrictEqual(
          yield* idsOf(stores, { kind: "forge.pipeline", source: "forge.mine" }),
          [1],
        )
      }),
    ),
  )

  it.live("refuses what is not declared with a sentence, never a defect", () =>
    withForge((stores) =>
      Effect.gen(function* () {
        for (const kind of ["forge.note", "nobody.note", "merge_request", "", "forge."]) {
          assert.strictEqual(yield* refusalOf(stores.rows({ kind })), "unknownKind")
          assert.strictEqual(yield* refusalOf(stores.count({ kind })), "unknownKind")
          assert.strictEqual(yield* refusalOf(stores.get(kind, 1)), "unknownKind")
        }
        const rows = (query: Omit<RunRowQuery, "kind">) =>
          refusalOf(stores.rows({ kind: MR, ...query }))
        for (const field of ["title", "commits", "toString"]) {
          assert.strictEqual(yield* rows({ where: { [field]: "x" } }), "unknownField")
        }
        assert.strictEqual(yield* rows({ where: { state: 1 } }), "whereType.string")
        assert.strictEqual(yield* rows({ where: { labels: true } }), "whereType.string")
        assert.strictEqual(yield* rows({ where: { size: "1" } }), "whereType.number")
        assert.strictEqual(yield* rows({ where: { draft: "true" } }), "whereType.boolean")
        assert.strictEqual(yield* rows({ where: { project: true } }), "whereType.ref")
        for (const source of ["forge.theirs", "mine", "nobody.mine"]) {
          assert.strictEqual(yield* rows({ source }), "unknownSourceNamed")
        }
        assert.strictEqual(yield* rows({ source: "forge.projects" }), "notItsSource")
        for (const limit of [0, -1, 1.5, 1_001, Number.NaN]) {
          assert.strictEqual(yield* rows({ limit }), "rowsLimit")
        }
        assert.strictEqual(yield* refusalOf(stores.refresh("forge.theirs")), "unknownSourceNamed")
        assert.strictEqual(yield* refusalOf(stores.refresh("mine")), "unknownSourceNamed")
      }),
    ),
  )

  it.live("reads the open instances of a source again, and answers once they are read", () =>
    withForge((stores, reads) =>
      Effect.gen(function* () {
        yield* stores.refresh("forge.mine")
        assert.deepStrictEqual([...(yield* reads)].sort(), ["mine:me", "mine:team"])
        // Nothing is open of it: answered at once.
        yield* stores.refresh("forge.projects")
        assert.strictEqual((yield* reads).length, 2)
      }),
    ),
  )

  it.live("reads again the instances that hold a row, and says whether any does", () =>
    withForge((stores, reads) =>
      Effect.gen(function* () {
        // `b` is held by two instances of `mine`, and by nothing else: those two are read, once.
        assert.isTrue(yield* stores.refreshRow(MR, "b"))
        assert.deepStrictEqual([...(yield* reads)].sort(), ["mine:me", "mine:team"])
        // `d` is held by the one instance of another source.
        assert.isTrue(yield* stores.refreshRow(MR, "d"))
        assert.deepStrictEqual([...(yield* reads)].sort(), ["mine:me", "mine:team", "view:all"])
        // A row another owns is held through its owner: `a` owns the pipeline 1.
        assert.isTrue(yield* stores.refreshRow("forge.pipeline", 1))
        assert.strictEqual((yield* reads).length, 4)
        assert.strictEqual((yield* reads).at(-1), "mine:me")
      }),
    ),
  )

  it.live("reads nothing, and says so, for a row nothing holds", () =>
    withForge((stores, reads) =>
      Effect.gen(function* () {
        // Not there at all, and not an instance's: no read is made for either.
        assert.isFalse(yield* stores.refreshRow(MR, "z"))
        assert.isFalse(yield* stores.refreshRow("forge.pipeline", 99))
        // A row of a kind no source reads for it: nothing holds it either.
        assert.isFalse(yield* stores.refreshRow("forge.project", 1))
        assert.deepStrictEqual(yield* reads, [])
        assert.strictEqual(yield* refusalOf(stores.refreshRow("forge.note", 1)), "unknownKind")
        assert.strictEqual(yield* refusalOf(stores.refreshRow("merge_request", 1)), "unknownKind")
      }),
    ),
  )
})
