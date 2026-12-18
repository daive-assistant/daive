import {
  type DataSourceStatus,
  type EntityRef,
  isTextKey,
  literal,
  Refused,
  type Text,
} from "@daive/sdk/contracts"
import { defineStore, ref, type StoreSpec } from "@daive/sdk/plugin"
import {
  type Applied,
  type Batch,
  type DataSourceHandle,
  type DataSourceReader,
  type ReadContext,
  type Row,
  SourceFailed,
} from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import {
  Cause,
  Deferred,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Layer,
  Option,
  Ref,
  Schema,
  Scope,
  Stream,
} from "effect"
import { Home, REDACTED_MARK, Redactor } from "../../../src/server/platform/index.ts"
import {
  AppliedOwnWrites,
  DataSources,
  isOwnWrite,
  NodeSqlite,
  Stores,
} from "../../../src/server/store/index.ts"

const MINUTE = 60_000

const FORGE = defineStore({
  kinds: {
    merge_request: { id: "string", fields: { state: "string" }, indexes: ["state"] },
    pipeline: {
      id: "number",
      fields: { mergeRequest: ref("merge_request", { owner: true }), status: "string" },
    },
  },
  sources: {
    mine: { label: literal("Mine"), kinds: ["merge_request"] },
    view: { label: literal("View"), kinds: ["merge_request"] },
  },
})

const sourcesAt = (directory: string, options?: { readonly unopenedGraceMs?: number }) =>
  DataSources.layerWith(options).pipe(
    Layer.provideMerge(Stores.layer),
    Layer.provideMerge(NodeSqlite),
    Layer.provideMerge(Redactor.layer),
    Layer.provideMerge(Home.layerAt(directory)),
  )

type Needs = DataSources | Stores | Scope.Scope

const temporary = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem
  return yield* fs.makeTempDirectoryScoped({ prefix: "daive-sources-" })
})

/** One run of a server on the home at `directory`, with the store of `forge` as `spec` declares it. */
const runAt = <A, E>(
  directory: string,
  body: Effect.Effect<A, E, Needs>,
  options?: { readonly unopenedGraceMs?: number; readonly spec?: StoreSpec },
) =>
  Effect.gen(function* () {
    yield* (yield* Stores).declare("forge", options?.spec ?? FORGE)
    return yield* body
  }).pipe(Effect.provide(sourcesAt(directory, options)), Effect.scoped)

/** One run on a home of its own. */
const run = <A, E>(body: Effect.Effect<A, E, Needs>) =>
  Effect.gen(function* () {
    return yield* runAt(yield* temporary, body)
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

const keyOf = (text: Text | null | undefined) =>
  text !== null && text !== undefined && isTextKey(text) ? text.key : null

/** Waits until the status of the instance `id` satisfies `test`; gives it. */
const until = (id: string, test: (status: DataSourceStatus) => boolean) =>
  Effect.gen(function* () {
    const sources = yield* DataSources
    return yield* sources.statuses.pipe(
      Stream.map((all) => all.find((status) => status.id === id)),
      Stream.filter((status): status is DataSourceStatus => status !== undefined && test(status)),
      Stream.runHead,
      Effect.map(Option.getOrThrow),
      Effect.timeout(10_000),
    )
  })

const statusOf = (id: string) =>
  Effect.gen(function* () {
    const sources = yield* DataSources
    const all = Option.getOrThrow(yield* Stream.runHead(sources.statuses))
    return all.find((status) => status.id === id)
  })

interface Params {
  readonly username: string
}

/** What a reader was asked and told, in order. */
interface Recorded {
  readonly reads: ReadonlyArray<{
    readonly params: Params
    readonly first: boolean
    readonly asked: boolean
    readonly known: ReadonlyArray<Row["id"]>
  }>
  readonly applied: ReadonlyArray<Applied<Params>>
}

/**
 * A reader that gives what `script` says for each read, counted from 1, and records what it was
 * asked and told. Its instances read every 10 min: only what a test asks for reads again.
 */
const recording = (
  script: (read: number, context: ReadContext) => Effect.Effect<Batch, SourceFailed>,
) =>
  Effect.gen(function* () {
    const recorded = yield* Ref.make<Recorded>({ reads: [], applied: [] })
    const reader: DataSourceReader<Params> = {
      read: (params, context) =>
        Effect.gen(function* () {
          const known = (yield* context.known("merge_request")).map((row) => row.id).sort()
          const { reads } = yield* Ref.updateAndGet(recorded, (now) => ({
            ...now,
            reads: [...now.reads, { params, first: context.first, asked: context.asked, known }],
          }))
          return yield* script(reads.length, context)
        }),
      applied: (applied) =>
        Ref.update(recorded, (now) => ({ ...now, applied: [...now.applied, applied] })),
    }
    return { reader, recorded: Ref.get(recorded) }
  })

const EVERY = { everyMs: 10 * MINUTE }
const ME: Params = { username: "me" }

const rowsOf = (...states: ReadonlyArray<readonly [id: string, state: string]>): Batch => ({
  full: true,
  rows: { merge_request: states.map(([id, state]) => ({ id, data: { state } })) },
})

const changedOf = (applied: Applied<Params> | undefined) => ({
  first: applied?.first,
  added: applied?.kinds.merge_request?.added.map((row) => row.id),
  changed: applied?.kinds.merge_request?.changed.map((change) => change.after.id),
  gone: applied?.kinds.merge_request?.gone.map((gone) => gone.row.id),
})

describe("DataSources", () => {
  it.live(
    "reads an instance at once when it is opened, writes it, and reads again when asked",
    () =>
      run(
        Effect.gen(function* () {
          const sources = yield* DataSources
          const store = yield* sources.facetOf("forge")
          const { reader, recorded } = yield* recording((read) =>
            Effect.succeed(
              read === 1 ? rowsOf(["a", "opened"], ["b", "opened"]) : rowsOf(["a", "merged"]),
            ),
          )
          const handle = yield* store.source("mine", reader)
          assert.deepStrictEqual(Option.getOrThrow(yield* Stream.runHead(handle.statuses)), [])
          yield* handle.open("me", ME, EVERY)
          const read = yield* until("forge.mine:me", (status) => status.state === "ok")
          assert.deepStrictEqual(
            [read.owner, read.source, read.key, read.label, read.rows, read.failingSince],
            ["forge", "mine", "me", literal("Mine"), 2, null],
          )
          assert.isNotNull(read.readAt)
          // No page of Daive is open: the next read is at the idle pace.
          const waiting = yield* until("forge.mine:me", (status) => status.nextAt !== null)
          assert.strictEqual(
            (waiting.nextAt ?? 0) - (waiting.readAt ?? 0) >= 10 * MINUTE - 1_000,
            true,
          )
          assert.deepStrictEqual(
            (yield* store.rows({ kind: "merge_request" })).map((row) => row.id).sort(),
            ["a", "b"],
          )

          yield* handle.refresh("me")
          const { reads, applied } = yield* recorded
          assert.deepStrictEqual(reads, [
            { params: ME, first: true, asked: false, known: [] },
            { params: ME, first: false, asked: true, known: ["a", "b"] },
          ])
          assert.deepStrictEqual(applied.map(changedOf), [
            { first: true, added: ["a", "b"], changed: [], gone: [] },
            { first: false, added: [], changed: ["a"], gone: ["b"] },
          ])
          assert.deepStrictEqual(
            applied.map((one) => [one.source, one.key, one.params, one.full]),
            [
              ["mine", "me", ME, true],
              ["mine", "me", ME, true],
            ],
          )

          // By its id, as the sync screen asks; by every instance, with no id; never an unknown one.
          yield* sources.refresh("forge.mine:me")
          yield* sources.refresh()
          yield* handle.refresh()
          yield* handle.refresh("nobody")
          // By plugin, as the sandbox asks.
          yield* sources.refreshOf("forge")
          yield* sources.refreshOf("nobody")
          assert.strictEqual((yield* recorded).reads.length, 6)
          assert.strictEqual(
            keyOf((yield* Effect.flip(sources.refresh("forge.mine:nobody"))).message),
            "core.store.unknownSource",
          )
          assert.deepStrictEqual(
            Option.getOrThrow(yield* Stream.runHead(handle.statuses)).map((status) => status.id),
            ["forge.mine:me"],
          )
        }),
      ),
  )

  it.live(
    "goes on after a restart from what the store holds, and from nothing when it was emptied",
    () =>
      Effect.gen(function* () {
        const directory = yield* temporary
        const once = (batch: Batch, spec?: StoreSpec) =>
          runAt(
            directory,
            Effect.gen(function* () {
              const sources = yield* DataSources
              const store = yield* sources.facetOf("forge")
              const { reader, recorded } = yield* recording(() => Effect.succeed(batch))
              const handle = yield* store.source("mine", reader)
              yield* handle.open("me", ME, EVERY)
              yield* until("forge.mine:me", (status) => status.state === "ok")
              const { reads, applied } = yield* recorded
              return { read: reads[0], told: changedOf(applied[0]) }
            }),
            spec === undefined ? undefined : { spec },
          )

        const first = yield* once(rowsOf(["a", "opened"]))
        assert.deepStrictEqual(first.read?.first, true)

        // What changed while Daive was stopped is news, told once.
        const second = yield* once(rowsOf(["a", "merged"], ["b", "opened"]))
        assert.deepStrictEqual([second.read?.first, second.read?.known], [false, ["a"]])
        assert.deepStrictEqual(second.told, {
          first: false,
          added: ["b"],
          changed: ["a"],
          gone: [],
        })

        // Another declaration emptied the store: what the read finds is where things stand.
        const third = yield* once(rowsOf(["a", "merged"], ["b", "opened"]), {
          ...FORGE,
          version: 2,
        })
        assert.deepStrictEqual([third.read?.first, third.read?.known], [true, []])
        assert.deepStrictEqual(third.told, {
          first: true,
          added: ["a", "b"],
          changed: [],
          gone: [],
        })
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live("waits what the service asked, and does not count a limit as a failure", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const store = yield* sources.facetOf("forge")
        const { reader, recorded } = yield* recording((read) =>
          read === 1 || read === 4
            ? Effect.succeed(rowsOf(["a", "opened"]))
            : Effect.fail(
                new SourceFailed({
                  message: literal("Limited"),
                  transport: true,
                  retryAfterMs: 2 * MINUTE + 5_000,
                }),
              ),
        )
        const handle = yield* store.source("mine", reader)
        yield* handle.open("me", ME, EVERY)
        yield* until("forge.mine:me", (status) => status.state === "ok")

        yield* handle.refresh("me")
        const limited = yield* until("forge.mine:me", (status) => status.state === "limited")
        const stopped = yield* until("forge.mine:me", (status) => status.nextAt !== null)
        // Not a failure: nothing since when, the rows stay, and the store was told nothing.
        assert.deepStrictEqual(
          [stopped.failingSince, stopped.rows, limited.message],
          [null, 1, literal("Limited")],
        )
        const stores = yield* Stores
        assert.isNull((yield* stores.instance("forge", "mine", "me"))?.failingSince)
        // Due when the service said, or the interval when that is longer: here the interval.
        assert.strictEqual((stopped.nextAt ?? 0) - Date.now() > 9 * MINUTE, true)

        // A second limit does not double the wait. A refresh returns once its read is over: the
        // third read is the one shown (both limits may end in the same millisecond, so their
        // `nextAt` cannot tell them apart).
        yield* handle.refresh("me")
        assert.strictEqual((yield* recorded).reads.length, 3)
        const again = yield* until(
          "forge.mine:me",
          (status) => status.nextAt !== null && status.state === "limited",
        )
        assert.isAtLeast(again.nextAt ?? 0, stopped.nextAt ?? 0)
        assert.isNull(again.failingSince)
        assert.isBelow((again.nextAt ?? 0) - Date.now(), 11 * MINUTE)

        yield* handle.refresh("me")
        const back = yield* until("forge.mine:me", (status) => status.state === "ok")
        assert.deepStrictEqual([back.failingSince, back.message], [null, null])
      }),
    ),
  )

  it.live(
    "places the next read at what the service asked when that is longer than the interval",
    () =>
      run(
        Effect.gen(function* () {
          const sources = yield* DataSources
          const store = yield* sources.facetOf("forge")
          const { reader } = yield* recording((read) =>
            read === 1
              ? Effect.succeed(rowsOf(["a", "opened"]))
              : Effect.fail(
                  new SourceFailed({
                    message: literal("Limited"),
                    transport: true,
                    retryAfterMs: 40 * MINUTE,
                  }),
                ),
          )
          const handle = yield* store.source("mine", reader)
          yield* handle.open("me", ME, EVERY)
          yield* until("forge.mine:me", (status) => status.state === "ok")
          yield* handle.refresh("me")
          const limited = yield* until(
            "forge.mine:me",
            (status) => status.state === "limited" && status.nextAt !== null,
          )
          // Past the 30 min cap of a failure: the service's word, not the backoff's.
          assert.isAtLeast((limited.nextAt ?? 0) - Date.now(), 39 * MINUTE)
          assert.isNull(limited.failingSince)
        }),
      ),
  )

  it.live("says a failing read, waits longer after each, keeps the rows, and recovers", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const store = yield* sources.facetOf("forge")
        const { reader, recorded } = yield* recording((read) =>
          read === 1 || read === 4
            ? Effect.succeed(rowsOf(["a", "opened"]))
            : read === 2
              ? Effect.fail(
                  new SourceFailed({
                    message: literal("No answer for glpat-AAAABBBBCCCCDDDD"),
                    transport: true,
                  }),
                )
              : Effect.die(new Error("a bug of the reader")),
        )
        const handle = yield* store.source("mine", reader)
        yield* handle.open("me", ME, EVERY)
        yield* until("forge.mine:me", (status) => status.state === "ok")

        yield* handle.refresh("me")
        const failing = yield* until("forge.mine:me", (status) => status.nextAt !== null)
        assert.deepStrictEqual(
          [failing.state, failing.message, failing.rows],
          // What a sentence quotes of a secret is masked, on the screen and in the file.
          ["failing", literal(`No answer for ${REDACTED_MARK}`), 1],
        )
        assert.isNotNull(failing.readAt)
        // One failure: twice the interval.
        assert.strictEqual((failing.nextAt ?? 0) - (failing.failingSince ?? 0), 20 * MINUTE)
        const stores = yield* Stores
        assert.strictEqual(
          (yield* stores.instance("forge", "mine", "me"))?.failingSince,
          failing.failingSince,
        )

        // A read that dies is a failure too, said in Daive's own words; `failingSince` stays.
        yield* handle.refresh("me")
        const again = yield* until(
          "forge.mine:me",
          (status) => status.nextAt !== null && status.nextAt !== failing.nextAt,
        )
        assert.deepStrictEqual(
          [again.state, keyOf(again.message), again.failingSince],
          ["failing", "core.platform.unexpected", failing.failingSince],
        )
        // Two failures: four times the interval, which the cap of half an hour cuts.
        assert.isAtLeast((again.nextAt ?? 0) - (again.failingSince ?? 0), 30 * MINUTE)
        assert.strictEqual(yield* store.count({ kind: "merge_request" }), 1)

        yield* handle.refresh("me")
        const back = yield* until("forge.mine:me", (status) => status.state === "ok")
        assert.deepStrictEqual([back.failingSince, back.message], [null, null])
        // Only what was written is told.
        assert.strictEqual((yield* recorded).applied.length, 2)
      }),
    ),
  )

  it.live("says a batch its source may not give on the instance, and writes nothing of it", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const store = yield* sources.facetOf("forge")
        const { reader, recorded } = yield* recording(() =>
          Effect.succeed({
            full: true,
            rows: { merge_request: [{ id: "a", data: {} }], pipeline: [{ id: 1, data: {} }] },
          }),
        )
        const handle = yield* store.source("mine", reader)
        yield* handle.open("me", ME, EVERY)
        const status = yield* until("forge.mine:me", (one) => one.state === "failing")
        assert.strictEqual(keyOf(status.message), "core.store.batch.kind")
        assert.strictEqual(yield* store.count({ kind: "merge_request" }), 0)
        assert.deepStrictEqual((yield* recorded).applied, [])
      }),
    ),
  )

  it.live(
    "starts an instance over when it is opened with other parameters, not with the same",
    () =>
      run(
        Effect.gen(function* () {
          const sources = yield* DataSources
          const store = yield* sources.facetOf("forge")
          const { reader, recorded } = yield* recording((read) =>
            Effect.succeed(read === 1 ? rowsOf(["a", "opened"]) : rowsOf(["z", "opened"])),
          )
          const handle = yield* store.source("mine", reader)
          yield* handle.open("me", ME, EVERY)
          yield* until("forge.mine:me", (status) => status.state === "ok")

          // The same parameters: only its cadence, and no read.
          yield* handle.open("me", { username: "me" }, { everyMs: 5 * MINUTE })
          const paced = yield* until(
            "forge.mine:me",
            (status) =>
              status.nextAt !== null &&
              status.readAt !== null &&
              status.nextAt - status.readAt < 11 * MINUTE,
          )
          assert.strictEqual(paced.state, "ok")
          assert.strictEqual((yield* recorded).reads.length, 1)

          const other: Params = { username: "someone-else" }
          yield* handle.open("me", other, EVERY)
          yield* until("forge.mine:me", (status) => status.state === "ok" && status.rows === 1)
          const { reads, applied } = yield* recorded
          assert.deepStrictEqual(reads[1], { params: other, first: true, asked: false, known: [] })
          assert.deepStrictEqual(changedOf(applied[1]), {
            first: true,
            added: ["z"],
            changed: [],
            gone: [],
          })
          assert.deepStrictEqual(
            (yield* store.rows({ kind: "merge_request" })).map((row) => row.id),
            ["z"],
          )
        }),
      ),
  )

  it.live("closes an instance: its rows go, its status too, and nobody waits for it", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const store = yield* sources.facetOf("forge")
        const latch = yield* Deferred.make<void>()
        const { reader, recorded } = yield* recording((read) =>
          read === 1
            ? Effect.succeed(rowsOf(["a", "opened"]))
            : Effect.as(Deferred.await(latch), rowsOf(["b", "opened"])),
        )
        const handle = yield* store.source("mine", reader)
        yield* handle.open("me", ME, EVERY)
        yield* until("forge.mine:me", (status) => status.state === "ok")

        // A read under way when it closes is not written, and whoever asked for it is answered.
        const asking = yield* Effect.forkChild(handle.refresh("me"))
        yield* until("forge.mine:me", (status) => status.state === "reading")
        yield* handle.close("me")
        yield* Deferred.succeed(latch, undefined)
        yield* Fiber.join(asking)
        assert.isUndefined(yield* statusOf("forge.mine:me"))
        assert.deepStrictEqual(yield* store.rows({ kind: "merge_request" }), [])
        assert.isNull(yield* (yield* Stores).instance("forge", "mine", "me"))
        assert.strictEqual((yield* recorded).applied.length, 1)
        // Closing what is not open is nothing.
        yield* handle.close("me")
      }),
    ),
  )

  it.live("stops reading when the plugin's scope closes, and keeps what its instances hold", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const store = yield* sources.facetOf("forge")
        const { reader } = yield* recording(() => Effect.succeed(rowsOf(["a", "opened"])))
        const scope = yield* Scope.make()
        const handle = yield* store.source("mine", reader).pipe(Scope.provide(scope))
        yield* handle.open("me", ME, EVERY)
        yield* until("forge.mine:me", (status) => status.state === "ok")
        yield* Scope.close(scope, Exit.void)
        assert.isUndefined(yield* statusOf("forge.mine:me"))
        assert.strictEqual(yield* store.count({ kind: "merge_request" }), 1)
        // The source may be given a reader again, as after a restart.
        const again = yield* store.source("mine", reader)
        yield* again.open("me", ME, EVERY)
        const status = yield* until("forge.mine:me", (one) => one.state === "ok")
        assert.strictEqual(status.rows, 1)
      }),
    ),
  )

  it.live("closes the instances an earlier run left that nobody opens again", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const opening = (keys: ReadonlyArray<string>, after: Effect.Effect<void>) =>
        runAt(
          directory,
          Effect.gen(function* () {
            const sources = yield* DataSources
            const store = yield* sources.facetOf("forge")
            const reader: DataSourceReader<Params> = {
              read: (_, context) => Effect.succeed(rowsOf([context.key, "opened"])),
            }
            const handle = yield* store.source("view", reader)
            for (const key of keys) {
              yield* handle.open(key, ME, EVERY)
              yield* until(`forge.view:${key}`, (status) => status.state === "ok")
            }
            yield* after
            const stores = yield* Stores
            return {
              kept: [...(yield* stores.instances("forge", "view"))].sort(),
              rows: (yield* store.rows({ kind: "merge_request" })).map((row) => row.id).sort(),
            }
          }),
          { unopenedGraceMs: 150 },
        )

      assert.deepStrictEqual(yield* opening(["v1", "v2"], Effect.void), {
        kept: ["v1", "v2"],
        rows: ["v1", "v2"],
      })
      // The next run opens one of them only: the other one, and the row it alone held, go.
      assert.deepStrictEqual(yield* opening(["v1"], Effect.sleep(500)), {
        kept: ["v1"],
        rows: ["v1"],
      })
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live(
    "rebuilds a store: every instance reads again as its first, a read under way is dropped",
    () =>
      run(
        Effect.gen(function* () {
          const sources = yield* DataSources
          const store = yield* sources.facetOf("forge")
          const latch = yield* Deferred.make<void>()
          const { reader, recorded } = yield* recording((read) =>
            read === 2
              ? Effect.as(Deferred.await(latch), rowsOf(["stale", "opened"]))
              : Effect.succeed(rowsOf(["a", "opened"])),
          )
          const handle = yield* store.source("mine", reader)
          yield* handle.open("me", ME, EVERY)
          yield* until("forge.mine:me", (status) => status.state === "ok")

          const asking = yield* Effect.forkChild(handle.refresh("me"))
          yield* until("forge.mine:me", (status) => status.state === "reading")
          yield* sources.rebuild("forge")
          assert.deepStrictEqual(yield* store.rows({ kind: "merge_request" }), [])
          yield* Deferred.succeed(latch, undefined)
          yield* Fiber.join(asking)
          yield* until("forge.mine:me", (status) => status.state === "ok" && status.rows === 1)

          const { reads, applied } = yield* recorded
          assert.deepStrictEqual(
            reads.map((read) => [read.first, read.asked]),
            [
              [true, false],
              [false, true],
              [true, false],
            ],
          )
          // What the read under way gave was not written, and nobody was told of it.
          assert.deepStrictEqual(applied.map(changedOf), [
            { first: true, added: ["a"], changed: [], gone: [] },
            { first: true, added: ["a"], changed: [], gone: [] },
          ])
          assert.deepStrictEqual(
            (yield* store.rows({ kind: "merge_request" })).map((row) => row.id),
            ["a"],
          )
          assert.strictEqual(
            keyOf((yield* Effect.flip(sources.rebuild("nobody"))).message),
            "core.store.unknownStore",
          )
        }),
      ),
  )

  it.live("rebuilds once for a plugin that asks again and again", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const store = yield* sources.facetOf("forge")
        const { reader, recorded } = yield* recording(() => Effect.succeed(rowsOf(["a", "opened"])))
        const handle = yield* store.source("mine", reader)
        yield* handle.open("me", ME, EVERY)
        yield* until("forge.mine:me", (status) => status.state === "ok")

        yield* store.rebuild
        yield* until("forge.mine:me", (status) => status.state === "ok" && status.rows === 1)
        assert.deepStrictEqual(
          (yield* recorded).reads.map((read) => read.first),
          [true, true],
        )
        // Its rows still do not read back, it thinks: asked again at once, nothing is emptied.
        yield* store.rebuild
        yield* store.rebuild
        yield* Effect.sleep(200)
        assert.strictEqual((yield* recorded).reads.length, 2)
        assert.strictEqual(yield* store.count({ kind: "merge_request" }), 1)
        // The person's own rebuild is never held back.
        yield* sources.rebuild("forge")
        yield* until("forge.mine:me", (status) => status.state === "ok" && status.rows === 1)
        assert.strictEqual((yield* recorded).reads.length, 3)
        // A plugin without a store has nothing to rebuild, and nothing to say about it.
        yield* (yield* sources.facetOf("no-store")).rebuild
      }),
    ),
  )

  it.live(
    "reads at the pace of the pages: on its interval while one is shown, slower otherwise",
    () =>
      run(
        Effect.gen(function* () {
          const sources = yield* DataSources
          const store = yield* sources.facetOf("forge")
          const { reader, recorded } = yield* recording(() =>
            Effect.succeed(rowsOf(["a", "opened"])),
          )
          const handle = yield* store.source("mine", reader)
          yield* handle.open("me", ME, { everyMs: 40 })
          yield* until("forge.mine:me", (status) => status.state === "ok")
          yield* Effect.sleep(250)
          // No page: the idle pace, whatever the instance asks.
          assert.strictEqual((yield* recorded).reads.length, 1)

          yield* sources.setPresence("page-1", "visible")
          yield* Effect.sleep(400)
          const shown = (yield* recorded).reads.length
          assert.isAtLeast(shown, 3)
          assert.isTrue((yield* recorded).reads.every((read) => !read.asked))

          yield* sources.setPresence("page-1", "away")
          yield* Effect.sleep(100)
          const left = (yield* recorded).reads.length
          yield* Effect.sleep(300)
          assert.strictEqual((yield* recorded).reads.length, left)
        }),
      ),
  )

  it.live("tells what a write changed in the order of the writes, whatever the telling does", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const store = yield* sources.facetOf("forge")
        const told = yield* Ref.make<ReadonlyArray<string>>([])
        const reader: DataSourceReader<Params> = {
          read: (_, context) => Effect.succeed(rowsOf([context.key, "opened"])),
          applied: (applied) =>
            Effect.gen(function* () {
              yield* Ref.update(told, (all) => [...all, `start ${applied.key}`])
              yield* Effect.sleep(50)
              yield* Ref.update(told, (all) => [...all, `end ${applied.key}`])
              if (applied.key === "v1") return yield* Effect.die(new Error("a bug of the plugin"))
            }),
        }
        const handle = yield* store.source("view", reader)
        yield* Effect.all([handle.open("v1", ME, EVERY), handle.open("v2", ME, EVERY)], {
          concurrency: "unbounded",
        })
        yield* until("forge.view:v1", (status) => status.state === "ok")
        yield* until("forge.view:v2", (status) => status.state === "ok")
        // One at a time; a telling that dies undoes nothing and stops nothing.
        const order = yield* Ref.get(told)
        assert.strictEqual(order.length, 4)
        assert.deepStrictEqual(
          [order[0]?.replace("start", "end"), order[2]?.replace("start", "end")],
          [order[1], order[3]],
        )
        assert.strictEqual(yield* store.count({ kind: "merge_request" }), 2)
      }),
    ),
  )

  it.live("lets the telling close its own instance, or have the store rebuilt", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const store = yield* sources.facetOf("forge")
        const closing = yield* Deferred.make<DataSourceHandle<Params>>()
        const told = yield* Ref.make(0)
        const reader: DataSourceReader<Params> = {
          read: (_, context) => Effect.succeed(rowsOf([context.key, "opened"])),
          applied: (applied) =>
            Effect.gen(function* () {
              const count = yield* Ref.updateAndGet(told, (n) => n + 1)
              if (applied.key === "v1") yield* (yield* Deferred.await(closing)).close("v1")
              else if (count < 4) yield* store.rebuild
            }),
        }
        const handle = yield* store.source("view", reader)
        yield* Deferred.succeed(closing, handle)
        yield* handle.open("v1", ME, EVERY)
        yield* handle.open("v2", ME, EVERY)
        yield* until("forge.view:v2", (status) => status.state === "ok" && status.rows === 1)
        yield* Effect.sleep(200)
        assert.isUndefined(yield* statusOf("forge.view:v1"))
        assert.deepStrictEqual(
          (yield* store.rows({ kind: "merge_request" })).map((row) => row.id),
          ["v2"],
        )
        // `v1` once, `v2` once, then once more after the one rebuild it was granted.
        assert.strictEqual(yield* Ref.get(told), 3)
      }),
    ),
  )

  it.live("tells a write that lands in a store emptied while it read as a first read", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const stores = yield* Stores
        const store = yield* sources.facetOf("forge")
        const latch = yield* Deferred.make<void>()
        const { reader, recorded } = yield* recording((read) =>
          read === 2
            ? Effect.as(Deferred.await(latch), rowsOf(["a", "merged"]))
            : Effect.succeed(rowsOf(["a", "opened"])),
        )
        const handle = yield* store.source("mine", reader)
        yield* handle.open("me", ME, EVERY)
        yield* until("forge.mine:me", (status) => status.state === "ok")

        // The store is emptied once the read began, and its epoch did not move: it is written.
        const asking = yield* Effect.forkChild(handle.refresh("me"))
        yield* until("forge.mine:me", (status) => status.state === "reading")
        yield* stores.empty("forge")
        yield* Deferred.succeed(latch, undefined)
        yield* Fiber.join(asking)

        const { reads, applied } = yield* recorded
        assert.deepStrictEqual(
          reads.map((read) => read.first),
          [true, false],
        )
        // What it found is where things stand, not news.
        assert.deepStrictEqual(applied.map(changedOf), [
          { first: true, added: ["a"], changed: [], gone: [] },
          { first: true, added: ["a"], changed: [], gone: [] },
        ])
      }),
    ),
  )

  it.live("says a read that died outside its reader failing, and leaves nobody waiting", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      let breaks = false
      const Breaking = Layer.effect(
        Stores,
        Effect.gen(function* () {
          const real = yield* Stores
          return Stores.of({
            ...real,
            instance: (owner, source, key) =>
              breaks ? Effect.die(new Error("the store broke")) : real.instance(owner, source, key),
          })
        }),
      ).pipe(Layer.provide(Stores.layer))
      const layer = DataSources.layerWith().pipe(
        Layer.provideMerge(Breaking),
        Layer.provideMerge(NodeSqlite),
        Layer.provideMerge(Redactor.layer),
        Layer.provideMerge(Home.layerAt(directory)),
      )
      yield* Effect.gen(function* () {
        yield* (yield* Stores).declare("forge", FORGE)
        const sources = yield* DataSources
        const store = yield* sources.facetOf("forge")
        const { reader } = yield* recording(() => Effect.succeed(rowsOf(["a", "opened"])))
        const handle = yield* store.source("mine", reader)
        yield* handle.open("me", ME, EVERY)
        yield* until("forge.mine:me", (status) => status.state === "ok")

        breaks = true
        yield* handle.refresh("me").pipe(Effect.timeout(5_000))
        const failing = yield* until("forge.mine:me", (status) => status.state === "failing")
        assert.strictEqual(keyOf(failing.message), "core.platform.unexpected")
        // Its loop goes on: asked again, it answers.
        yield* handle.refresh("me").pipe(Effect.timeout(5_000))

        breaks = false
        yield* handle.refresh("me").pipe(Effect.timeout(5_000))
        yield* until("forge.mine:me", (status) => status.state === "ok")
      }).pipe(Effect.provide(layer), Effect.scoped)
    }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
  )

  it.live(
    "dies with a sentence for a source the plugin did not declare, or gave a reader already",
    () =>
      run(
        Effect.gen(function* () {
          const sources = yield* DataSources
          const store = yield* sources.facetOf("forge")
          const { reader } = yield* recording(() => Effect.succeed(rowsOf()))
          const died = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
            Effect.map(Effect.exit(effect), (exit) => {
              if (Exit.isSuccess(exit)) return null
              const defect = Cause.squash(exit.cause)
              return Schema.is(Refused)(defect) ? keyOf(defect.message) : String(defect)
            })
          assert.strictEqual(
            yield* died(store.source("nope", reader)),
            "core.store.undeclaredSource",
          )
          yield* store.source("mine", reader)
          assert.match((yield* died(store.source("mine", reader))) ?? "", /two readers/)
          // Another plugin's store is out of reach: its kinds and sources are not this one's.
          const other = yield* sources.facetOf("other")
          assert.strictEqual(
            yield* died(other.source("mine", reader)),
            "core.store.undeclaredSource",
          )
          assert.strictEqual(
            yield* died(other.rows({ kind: "merge_request" })),
            "core.store.undeclaredKind",
          )
        }),
      ),
  )
})

describe("DataSources, the plugin's own writes", () => {
  const A: EntityRef = { kind: "forge.merge_request", id: "a" }

  /** What one told read said: what changed, whether `a` was the plugin's own, and its event. */
  interface Told {
    readonly changed: ReadonlyArray<Row["id"]>
    readonly mine: boolean
    readonly byDaive: boolean
  }

  /**
   * A reader of what `world` holds, that runs `hold` before each read (counted from 1) and
   * records what each told read said of the merge request `a`.
   */
  const ownReader = (
    world: Ref.Ref<Batch>,
    hold: (read: number) => Effect.Effect<void> = () => Effect.void,
  ) =>
    Effect.gen(function* () {
      const told = yield* Ref.make<ReadonlyArray<Told>>([])
      let reads = 0
      const reader: DataSourceReader<Params> = {
        read: () =>
          Effect.gen(function* () {
            reads += 1
            yield* hold(reads)
            return yield* Ref.get(world)
          }),
        applied: (applied) =>
          Effect.gen(function* () {
            // As the core's journal asks it of an event recorded now about `a`.
            const byDaive = yield* isOwnWrite("forge", A)
            yield* Ref.update(told, (all) => [
              ...all,
              {
                changed: applied.kinds.merge_request?.changed.map((pair) => pair.after.id) ?? [],
                mine: applied.mine("merge_request", "a"),
                byDaive,
              },
            ])
          }),
      }
      return { reader, told: Ref.get(told) }
    })

  it.live(
    "marks what the plugin wrote as its own until a read after the write saw it; then news again",
    () =>
      run(
        Effect.gen(function* () {
          const store = yield* (yield* DataSources).facetOf("forge")
          const world = yield* Ref.make(rowsOf(["a", "opened"], ["b", "opened"]))
          const { reader, told } = yield* ownReader(world)
          const handle = yield* store.source("mine", reader)
          yield* handle.open("me", ME, EVERY)
          yield* until("forge.mine:me", (status) => status.state === "ok")

          // The plugin posts on `a`: the service changes it, and the write gives its answer.
          const answer = yield* handle.writing(
            "merge_request",
            "a",
            Effect.as(Ref.set(world, rowsOf(["a", "reviewed"], ["b", "opened"])), "posted"),
          )
          assert.strictEqual(answer, "posted")
          // Outside a read being told, nothing is Daive's own.
          assert.isFalse(yield* isOwnWrite("forge", A))
          yield* handle.refresh("me")
          // Someone else changes it afterwards: that is news.
          yield* Ref.set(world, rowsOf(["a", "merged"], ["b", "opened"]))
          yield* handle.refresh("me")
          assert.deepStrictEqual(yield* told, [
            { changed: [], mine: false, byDaive: false },
            { changed: ["a"], mine: true, byDaive: true },
            { changed: ["a"], mine: false, byDaive: false },
          ])
        }),
      ),
  )

  it.live("keeps the mark through a read that was in flight while the plugin wrote", () =>
    run(
      Effect.gen(function* () {
        const store = yield* (yield* DataSources).facetOf("forge")
        const world = yield* Ref.make(rowsOf(["a", "opened"]))
        const started = yield* Deferred.make<void>()
        const release = yield* Deferred.make<void>()
        const { reader, told } = yield* ownReader(world, (read) =>
          read === 2
            ? Effect.andThen(Deferred.succeed(started, undefined), Deferred.await(release))
            : Effect.void,
        )
        const handle = yield* store.source("mine", reader)
        yield* handle.open("me", ME, EVERY)
        yield* until("forge.mine:me", (status) => status.state === "ok")

        const inFlight = yield* Effect.forkChild(handle.refresh("me"))
        yield* Deferred.await(started)
        yield* handle.writing("merge_request", "a", Ref.set(world, rowsOf(["a", "reviewed"])))
        yield* Deferred.succeed(release, undefined)
        yield* Fiber.join(inFlight)
        // It may have read before the write: only a read that started after it clears the mark.
        yield* handle.refresh("me")
        yield* Ref.set(world, rowsOf(["a", "merged"]))
        yield* handle.refresh("me")
        assert.deepStrictEqual(yield* told, [
          { changed: [], mine: false, byDaive: false },
          { changed: ["a"], mine: true, byDaive: true },
          { changed: [], mine: true, byDaive: true },
          { changed: ["a"], mine: false, byDaive: false },
        ])
      }),
    ),
  )

  it.live(
    "keeps the mark through a failed write, until a read of an instance that holds the row",
    () =>
      run(
        Effect.gen(function* () {
          const store = yield* (yield* DataSources).facetOf("forge")
          const mineWorld = yield* Ref.make(rowsOf(["a", "opened"]))
          const viewWorld = yield* Ref.make(rowsOf(["b", "opened"]))
          const mine = yield* ownReader(mineWorld)
          const view = yield* ownReader(viewWorld)
          const handle = yield* store.source("mine", mine.reader)
          const other = yield* store.source("view", view.reader)
          yield* handle.open("me", ME, EVERY)
          yield* other.open("all", ME, EVERY)
          yield* until("forge.mine:me", (status) => status.state === "ok")
          yield* until("forge.view:all", (status) => status.state === "ok")

          // Unanswered: it may have reached the service all the same.
          const failure = yield* Effect.flip(
            handle.writing("merge_request", "a", Effect.fail("unanswered" as const)),
          )
          assert.strictEqual(failure, "unanswered")
          // An instance that does not hold `a` hears it as Daive's own, and leaves the mark.
          yield* other.refresh("all")
          yield* Ref.set(mineWorld, rowsOf(["a", "reviewed"]))
          yield* handle.refresh("me")
          yield* Ref.set(mineWorld, rowsOf(["a", "merged"]))
          yield* handle.refresh("me")
          assert.deepStrictEqual(
            (yield* view.told).map((one) => one.mine),
            [false, true],
          )
          assert.deepStrictEqual(yield* mine.told, [
            { changed: [], mine: false, byDaive: false },
            { changed: ["a"], mine: true, byDaive: true },
            { changed: ["a"], mine: false, byDaive: false },
          ])
        }),
      ),
  )

  it.live("dies for a kind the plugin did not declare, before its write runs", () =>
    run(
      Effect.gen(function* () {
        const store = yield* (yield* DataSources).facetOf("forge")
        const { reader } = yield* recording(() => Effect.succeed(rowsOf()))
        const handle = yield* store.source("mine", reader)
        let ran = false
        const exit = yield* Effect.exit(
          handle.writing(
            "nope",
            "a",
            Effect.sync(() => {
              ran = true
            }),
          ),
        )
        assert.isTrue(Exit.isFailure(exit))
        if (Exit.isFailure(exit)) {
          const defect = Cause.squash(exit.cause)
          assert.strictEqual(
            Schema.is(Refused)(defect) ? keyOf(defect.message) : String(defect),
            "core.store.undeclaredKind",
          )
        }
        assert.isFalse(ran)
      }),
    ),
  )

  it.effect(
    "says an entity is the plugin's own only for its own kinds, as the read told says",
    () =>
      Effect.gen(function* () {
        const told: AppliedOwnWrites = {
          owner: "forge",
          mine: (kind, id) => kind === "merge_request" && String(id) === "a",
        }
        const inRead = (owner: string, entity: EntityRef | undefined) =>
          isOwnWrite(owner, entity).pipe(Effect.provideService(AppliedOwnWrites, told))
        assert.isTrue(yield* inRead("forge", A))
        assert.isFalse(yield* inRead("forge", { kind: "forge.merge_request", id: "b" }))
        assert.isFalse(yield* inRead("forge", { kind: "forge.pipeline", id: "a" }))
        assert.isFalse(yield* inRead("forge", { kind: "other.merge_request", id: "a" }))
        assert.isFalse(yield* inRead("other", { kind: "other.merge_request", id: "a" }))
        assert.isFalse(yield* inRead("forge", undefined))
        assert.isFalse(yield* isOwnWrite("forge", A))
      }),
  )
})
