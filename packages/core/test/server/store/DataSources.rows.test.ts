import { type EntityRef, literal } from "@daive/sdk/contracts"
import { defineStore, ref } from "@daive/sdk/plugin"
import {
  type Applied,
  type Batch,
  type DataSourceReader,
  type Row,
  type RowRef,
  SourceFailed,
} from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Deferred, Effect, Exit, Fiber, FileSystem, Layer, Option, Scope, Stream } from "effect"
import { TestClock } from "effect/testing"
import { Home, Redactor } from "../../../src/server/platform/index.ts"
import {
  DataSources,
  isOwnWrite,
  NodeSqlite,
  StoreDatabase,
  Stores,
} from "../../../src/server/store/index.ts"

/**
 * Some rows of an instance read again alone (`DataSourceReader.readRows`): when someone asks for
 * one (`refreshRowOf`) and when their service says they moved (`ring`), on a test clock.
 */

const MINUTE = 60_000
/** No page of Daive is open: every instance reads at the idle pace. */
const IDLE = 10 * MINUTE

const FORGE = defineStore({
  kinds: {
    merge_request: { id: "string", fields: { state: "string" } },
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

const run = <A, E>(body: Effect.Effect<A, E, DataSources | Stores | StoreDatabase | Scope.Scope>) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "daive-rows-" })
    return yield* Effect.gen(function* () {
      yield* (yield* Stores).declare("forge", FORGE)
      return yield* body
    }).pipe(
      Effect.provide(
        DataSources.layer.pipe(
          Layer.provideMerge(Stores.layer),
          Layer.provideMerge(NodeSqlite),
          Layer.provideMerge(Redactor.layer),
          Layer.provideMerge(Home.layerAt(directory)),
        ),
      ),
    )
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer))

/** The service: its merge requests by id, with their state, and what it does of a request. */
interface World {
  states: Record<string, string>
  /** What a read of the instance, or of rows, fails with; `null` when it answers. */
  fails: SourceFailed | null
  /** Waited for before a whole read answers. */
  hold: Deferred.Deferred<void> | null
}

const rowOf = (id: string, state: string) => ({
  id,
  data: { state },
  children: { pipeline: [{ id: id.charCodeAt(0), data: { status: state } }] },
})

/** A reader of `world`, that records its reads (`whole`, or the ids it was asked) and its tellings. */
const readerOf = (
  world: World,
  options: {
    readonly readRows?: "none" | "null" | "full"
    readonly only?: (id: string) => boolean
  } = {},
) => {
  const reads: Array<string> = []
  const told: Array<Applied<null>> = []
  const refs: Array<RowRef> = []
  const asked: Array<boolean> = []
  const has = (id: string) => id in world.states && options.only?.(id) !== false
  const reader: DataSourceReader<null> = {
    read: (_, context) =>
      Effect.gen(function* () {
        reads.push("whole")
        asked.push(context.asked)
        const { states } = world
        if (world.hold !== null) yield* Deferred.await(world.hold)
        if (world.fails !== null) return yield* Effect.fail(world.fails)
        const ids = Object.keys(states).filter(has)
        return {
          full: true,
          rows: { merge_request: ids.map((id) => rowOf(id, states[id] ?? "")) },
        } satisfies Batch
      }),
    applied: (applied) => Effect.sync(() => told.push(applied)),
    ...(options.readRows === "none"
      ? {}
      : {
          readRows: (_: null, rows: ReadonlyArray<RowRef>, context) =>
            Effect.gen(function* () {
              reads.push(rows.map((row) => row.id).join("+"))
              refs.push(...rows)
              asked.push(context.asked)
              if (options.readRows === "null") return null
              if (world.fails !== null) return yield* Effect.fail(world.fails)
              const ids = rows.map((row) => String(row.id))
              return {
                full: options.readRows === "full",
                rows: {
                  merge_request: ids.filter(has).map((id) => rowOf(id, world.states[id] ?? "")),
                },
                gone: { merge_request: ids.filter((id) => !has(id)) },
              } satisfies Batch
            }),
        }),
  }
  return { reader, reads, told, refs, asked }
}

const worldOf = (states: Record<string, string>): World => ({ states, fails: null, hold: null })

const limited = (retryAfterMs: number) =>
  new SourceFailed({ message: literal("Limited"), transport: true, retryAfterMs })

/** Lets what is ready run, the clock standing still. */
const settle = TestClock.adjust(0)

const statusOf = (id: string) =>
  Effect.gen(function* () {
    const all = Option.getOrThrow(yield* Stream.runHead((yield* DataSources).statuses))
    const found = all.find((status) => status.id === id)
    if (found === undefined) return yield* Effect.die(new Error(`no instance ${id}`))
    return found
  })

const stateOf = (id: string) =>
  Effect.gen(function* () {
    const store = yield* (yield* DataSources).facetOf("forge")
    return Option.match(yield* store.get("merge_request", id), {
      onNone: () => null,
      onSome: (row: Row) => row.data.state,
    })
  })

/** Opens the instance `me` of `mine` on `reader`, read once. */
const opened = (reader: DataSourceReader<null>, source = "mine") =>
  Effect.gen(function* () {
    const store = yield* (yield* DataSources).facetOf("forge")
    const handle = yield* store.source(source, reader)
    yield* handle.open("me", null)
    yield* settle
    return handle
  })

const changedIn = (applied: Applied<null> | undefined) =>
  applied?.kinds.merge_request?.changed.map((pair) => pair.after.id)

const MR = "merge_request"
const ringOf = (...ids: ReadonlyArray<string>) => ({
  key: "me",
  rows: ids.map((id) => ({ kind: MR, id })),
})

describe("DataSources, a row someone asks for", () => {
  it.effect("reads that row alone, and moves nothing of the instance's own reads", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const { database } = yield* StoreDatabase
        const world = worldOf({ a: "opened", b: "opened" })
        const { reader, reads, told, asked } = readerOf(world)
        yield* opened(reader)
        const before = yield* statusOf("forge.mine:me")
        const kept = () => database.all("SELECT * FROM sources")
        const keptBefore = kept()

        yield* TestClock.adjust(3 * MINUTE)
        world.states = { a: "merged", b: "merged" }
        assert.isTrue(yield* sources.refreshRowOf("forge", MR, "a"))
        assert.deepStrictEqual(reads, ["whole", "a"])
        assert.deepStrictEqual(asked, [false, true])
        assert.deepStrictEqual([yield* stateOf("a"), yield* stateOf("b")], ["merged", "opened"])
        assert.deepStrictEqual(
          told.map((one) => [one.first, one.full, changedIn(one)]),
          [
            [true, true, []],
            [false, false, ["a"]],
          ],
        )
        // Neither when it was read, nor when it reads next, on the screen as in the file.
        assert.deepStrictEqual(yield* statusOf("forge.mine:me"), before)
        assert.deepStrictEqual(kept(), keptBefore)

        // The whole read comes at its hour, and tells what it alone found.
        yield* TestClock.adjust(IDLE - 3 * MINUTE - 1)
        assert.strictEqual(reads.length, 2)
        yield* TestClock.adjust(1)
        assert.deepStrictEqual(reads, ["whole", "a", "whole"])
        assert.deepStrictEqual(changedIn(told[2]), ["b"])
      }),
    ),
  )

  it.effect("asks for an owned row by the row that owns it, with its id as declared", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const { reader, reads, refs } = readerOf(worldOf({ a: "opened" }))
        yield* opened(reader)
        assert.isTrue(yield* sources.refreshRowOf("forge", "pipeline", 97))
        assert.deepStrictEqual(reads, ["whole", "a"])
        assert.deepStrictEqual(refs, [{ kind: MR, id: "a" }])
        assert.isFalse(yield* sources.refreshRowOf("forge", "pipeline", 98))
        assert.isFalse(yield* sources.refreshRowOf("forge", MR, "z"))
        assert.strictEqual(reads.length, 2)
      }),
    ),
  )

  it.effect("lets a row the service no longer has go, and counts the rows left", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const world = worldOf({ a: "opened", b: "opened" })
        const { reader, told } = readerOf(world)
        yield* opened(reader)
        world.states = { b: "opened" }
        assert.isTrue(yield* sources.refreshRowOf("forge", MR, "a"))
        assert.isNull(yield* stateOf("a"))
        assert.deepStrictEqual(
          told[1]?.kinds.merge_request?.gone.map((gone) => [gone.row.id, gone.deleted]),
          [["a", true]],
        )
        assert.strictEqual((yield* statusOf("forge.mine:me")).rows, 1)
      }),
    ),
  )

  it.effect("reads the whole instance when its reader cannot say without it", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const world = worldOf({ a: "opened" })
        const { reader, reads, asked } = readerOf(world, { readRows: "null" })
        yield* opened(reader)
        world.states = { a: "merged" }
        assert.isTrue(yield* sources.refreshRowOf("forge", MR, "a"))
        assert.deepStrictEqual(reads, ["whole", "a", "whole"])
        assert.isTrue(asked[2])
        assert.strictEqual(yield* stateOf("a"), "merged")
      }),
    ),
  )

  it.effect("writes nothing of a batch that says it is full, and answers all the same", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const world = worldOf({ a: "opened", b: "opened" })
        const { reader, told } = readerOf(world, { readRows: "full" })
        yield* opened(reader)
        world.states = { a: "merged", b: "opened" }
        assert.isTrue(yield* sources.refreshRowOf("forge", MR, "a"))
        assert.deepStrictEqual([yield* stateOf("a"), yield* stateOf("b")], ["opened", "opened"])
        assert.strictEqual(told.length, 1)
      }),
    ),
  )

  it.effect("leaves the row and the instance as they were when the read fails or dies", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const world = worldOf({ a: "opened" })
        const { reader } = readerOf(world)
        yield* opened({
          ...reader,
          readRows: (params, rows, context) =>
            world.states.a === "bug"
              ? Effect.die(new Error("a bug of the reader"))
              : (reader.readRows?.(params, rows, context) ?? Effect.succeed(null)),
        })
        const before = yield* statusOf("forge.mine:me")
        world.fails = new SourceFailed({ message: literal("No answer"), transport: true })
        assert.isTrue(yield* sources.refreshRowOf("forge", MR, "a"))
        world.states = { a: "bug" }
        assert.isTrue(yield* sources.refreshRowOf("forge", MR, "a"))
        assert.strictEqual(yield* stateOf("a"), "opened")
        assert.deepStrictEqual(yield* statusOf("forge.mine:me"), before)
      }),
    ),
  )

  it.effect(
    "has one of the instances that hold it read it, the next should it leave that one",
    () =>
      run(
        Effect.gen(function* () {
          const sources = yield* DataSources
          const world = worldOf({ a: "opened" })
          let mineHolds = true
          const mine = readerOf(world, { only: () => mineHolds })
          const view = readerOf(world)
          yield* opened(mine.reader)
          yield* opened(view.reader, "view")

          world.states = { a: "ready" }
          assert.isTrue(yield* sources.refreshRowOf("forge", MR, "a"))
          assert.deepStrictEqual([mine.reads, view.reads], [["whole", "a"], ["whole"]])
          assert.strictEqual(yield* stateOf("a"), "ready")

          // It leaves `mine`: what `view` still holds would otherwise stay as it was.
          mineHolds = false
          world.states = { a: "merged" }
          assert.isTrue(yield* sources.refreshRowOf("forge", MR, "a"))
          assert.deepStrictEqual(view.reads, ["whole", "a"])
          assert.strictEqual(yield* stateOf("a"), "merged")
        }),
      ),
  )

  it.effect("clears the mark of a row the plugin wrote only once a read gave that row", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const world = worldOf({ a: "opened", b: "opened" })
        const { reader } = readerOf(world)
        const A: EntityRef = { kind: "forge.merge_request", id: "a" }
        const mine: Array<boolean> = []
        const handle = yield* opened({
          ...reader,
          applied: () => Effect.map(isOwnWrite("forge", A), (own) => void mine.push(own)),
        })
        yield* handle.writing(MR, "a", Effect.void)
        // Another row read alone says nothing of `a`; `a` read alone does; then it is news again.
        yield* sources.refreshRowOf("forge", MR, "b")
        yield* sources.refreshRowOf("forge", MR, "a")
        yield* sources.refreshRowOf("forge", MR, "a")
        assert.deepStrictEqual(mine, [false, true, true, false])
      }),
    ),
  )
})

describe("DataSources, what a service rings", () => {
  it.effect("reads a burst of signals twice: at once gathered, then once more", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const world = worldOf({ a: "opened", b: "opened" })
        const { reader, reads, told, asked } = readerOf(world)
        yield* opened(reader)
        const before = yield* statusOf("forge.mine:me")
        // 50 signals in 5 s, a change with each.
        for (let signal = 0; signal < 50; signal++) {
          world.states = { a: `change ${signal}`, b: "opened" }
          yield* sources.ring("forge", "mine", ringOf("a"))
          yield* TestClock.adjust(100)
        }
        yield* TestClock.adjust(MINUTE)
        assert.deepStrictEqual(reads, ["whole", "a", "a"])
        assert.deepStrictEqual(asked, [false, false, false])
        assert.strictEqual(yield* stateOf("a"), "change 49")
        assert.deepStrictEqual(yield* statusOf("forge.mine:me"), before)

        // What a read of rows told, the whole read does not tell again.
        yield* TestClock.adjust(IDLE)
        assert.strictEqual(reads.at(-1), "whole")
        assert.deepStrictEqual(told.map(changedIn), [[], ["a"], ["a"], []])
      }),
    ),
  )

  it.effect("reads the whole instance for no row, one it does not hold, or too many", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const ids = "abcdefghijk".split("")
        const world = worldOf(Object.fromEntries(ids.map((id) => [id, "opened"])))
        const { reader, reads } = readerOf(world)
        yield* opened(reader)
        const wholeReads = () => reads.filter((read) => read === "whole").length

        yield* TestClock.adjust(MINUTE)
        yield* sources.ring("forge", "mine")
        yield* TestClock.adjust(999)
        assert.strictEqual(reads.length, 1)
        yield* TestClock.adjust(1)
        assert.strictEqual(wholeReads(), 2)

        // 10 s at least from one whole read to the next.
        world.states = { ...world.states, new: "opened" }
        yield* sources.ring("forge", "mine", ringOf("new"))
        yield* TestClock.adjust(9_999)
        assert.strictEqual(wholeReads(), 2)
        yield* TestClock.adjust(1)
        assert.strictEqual(wholeReads(), 3)
        assert.strictEqual(yield* stateOf("new"), "opened")

        yield* TestClock.adjust(MINUTE)
        yield* sources.ring("forge", "mine", ringOf(...ids))
        yield* TestClock.adjust(MINUTE)
        assert.strictEqual(wholeReads(), 4)
        // A kind the plugin did not declare says nothing but that something moved.
        yield* sources.ring("forge", "mine", { rows: [{ kind: "nope", id: "a" }] })
        yield* TestClock.adjust(MINUTE)
        assert.strictEqual(wholeReads(), 5)
        assert.strictEqual(reads.length, 5)

        // What nobody reads is told nothing.
        yield* sources.ring("forge", "view")
        yield* sources.ring("forge", "mine", { key: "nobody" })
        yield* sources.ring("nobody", "mine")
        yield* TestClock.adjust(MINUTE)
        assert.strictEqual(reads.length, 5)
      }),
    ),
  )

  it.effect("reads once more after a read under way, never twice", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const world = worldOf({ a: "opened" })
        const { reader, reads } = readerOf(world)
        const handle = yield* opened(reader)
        yield* TestClock.adjust(MINUTE)
        const hold = yield* Deferred.make<void>()
        world.hold = hold
        const asking = yield* Effect.forkChild(handle.refresh("me"))
        yield* settle
        world.states = { a: "merged" }
        for (let signal = 0; signal < 5; signal++) yield* sources.ring("forge", "mine", ringOf("a"))
        yield* TestClock.adjust(3_000)
        assert.deepStrictEqual(reads, ["whole", "whole"])
        world.hold = null
        yield* Deferred.succeed(hold, undefined)
        yield* Fiber.join(asking)
        yield* TestClock.adjust(MINUTE)
        assert.deepStrictEqual(reads, ["whole", "whole", "a"])
        assert.strictEqual(yield* stateOf("a"), "merged")
      }),
    ),
  )

  it.effect("sends nothing while the service asks to wait, then reads in whole, once", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const world = worldOf({ a: "opened" })
        const { reader, reads } = readerOf(world)
        const handle = yield* opened(reader)
        world.fails = limited(2 * MINUTE)
        yield* handle.refresh("me")
        yield* sources.ring("forge", "mine", ringOf("a"))
        yield* sources.ring("forge", "mine")
        yield* TestClock.adjust(2 * MINUTE - 1)
        assert.strictEqual(reads.length, 2)
        // Still limited: what rang is not lost, and waits again.
        yield* TestClock.adjust(1)
        assert.deepStrictEqual(reads, ["whole", "whole", "whole"])
        world.fails = null
        yield* TestClock.adjust(2 * MINUTE)
        assert.strictEqual(reads.length, 4)
        assert.strictEqual((yield* statusOf("forge.mine:me")).state, "ok")
        yield* TestClock.adjust(MINUTE)
        assert.strictEqual(reads.length, 4)
      }),
    ),
  )

  it.effect("waits too when it is a read of rows the service limits", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const world = worldOf({ a: "opened" })
        const { reader, reads } = readerOf(world)
        yield* opened(reader)
        world.fails = limited(MINUTE)
        yield* sources.ring("forge", "mine", ringOf("a"))
        yield* TestClock.adjust(1_000)
        assert.deepStrictEqual(reads, ["whole", "a"])
        world.fails = null
        world.states = { a: "merged" }
        yield* sources.ring("forge", "mine", ringOf("a"))
        yield* TestClock.adjust(MINUTE - 1)
        assert.strictEqual(reads.length, 2)
        yield* TestClock.adjust(1)
        assert.deepStrictEqual(reads, ["whole", "a", "a"])
        assert.strictEqual(yield* stateOf("a"), "merged")
        assert.strictEqual((yield* statusOf("forge.mine:me")).state, "ok")
      }),
    ),
  )

  it.effect("reads in whole, once, when the read of the rows that rang gave nothing", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const failing = worldOf({ a: "opened" })
        const mine = readerOf(failing)
        const full = worldOf({ b: "opened" })
        const view = readerOf(full, { readRows: "full" })
        yield* opened({
          ...mine.reader,
          // Once: the whole read that follows is answered.
          readRows: (params, rows, context) =>
            (mine.reader.readRows?.(params, rows, context) ?? Effect.succeed(null)).pipe(
              Effect.ensuring(
                Effect.sync(() => {
                  failing.fails = null
                }),
              ),
            ),
        })
        yield* opened(view.reader, "view")
        failing.fails = new SourceFailed({ message: literal("No answer"), transport: true })
        failing.states = { a: "merged" }
        full.states = { b: "merged" }
        yield* sources.ring("forge", "mine", ringOf("a"))
        yield* sources.ring("forge", "view", ringOf("b"))
        yield* TestClock.adjust(9_999)
        assert.deepStrictEqual(
          [mine.reads, view.reads],
          [
            ["whole", "a"],
            ["whole", "b"],
          ],
        )
        yield* TestClock.adjust(1)
        assert.deepStrictEqual(
          [mine.reads, view.reads],
          [
            ["whole", "a", "whole"],
            ["whole", "b", "whole"],
          ],
        )
        assert.deepStrictEqual([yield* stateOf("a"), yield* stateOf("b")], ["merged", "merged"])
        yield* TestClock.adjust(MINUTE)
        assert.deepStrictEqual([mine.reads.length, view.reads.length], [3, 3])
      }),
    ),
  )

  it.effect("leaves an instance that fails to its own backoff", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const world = worldOf({ a: "opened" })
        const { reader, reads } = readerOf(world)
        const handle = yield* opened(reader)
        world.fails = new SourceFailed({ message: literal("No answer"), transport: true })
        yield* handle.refresh("me")
        yield* sources.ring("forge", "mine", ringOf("a"))
        yield* sources.ring("forge", "mine")
        yield* TestClock.adjust(2 * IDLE - 1)
        assert.strictEqual(reads.length, 2)
        yield* TestClock.adjust(1)
        assert.strictEqual(reads.length, 3)
      }),
    ),
  )

  it.effect("has a row several instances hold read by one, and an unknown one by each", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const world = worldOf({ a: "opened" })
        const { reader, reads } = readerOf(world)
        const handle = yield* opened(reader)
        yield* handle.open("team", null)
        yield* TestClock.adjust(MINUTE)
        assert.strictEqual(reads.length, 2)
        yield* sources.ring("forge", "mine", { rows: [{ kind: MR, id: "a" }] })
        yield* TestClock.adjust(MINUTE)
        assert.deepStrictEqual(reads, ["whole", "whole", "a"])
        yield* sources.ring("forge", "mine", { rows: [{ kind: MR, id: "z" }] })
        yield* TestClock.adjust(MINUTE)
        assert.deepStrictEqual(reads.slice(3), ["whole", "whole"])
      }),
    ),
  )

  it.effect("reads in whole, on the signals' terms, for a reader that cannot read a row", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const without = readerOf(worldOf({ a: "opened" }), { readRows: "none" })
        const cannot = readerOf(worldOf({ b: "opened" }), { readRows: "null" })
        yield* opened(without.reader)
        yield* opened(cannot.reader, "view")
        yield* TestClock.adjust(MINUTE)
        yield* sources.ring("forge", "mine", ringOf("a"))
        yield* sources.ring("forge", "view", ringOf("b"))
        yield* TestClock.adjust(MINUTE)
        assert.deepStrictEqual(without.reads, ["whole", "whole"])
        assert.deepStrictEqual(cannot.reads, ["whole", "b", "whole"])
      }),
    ),
  )
})

describe("DataSources, a reader that interrupts itself", () => {
  const unexpected = { key: "core.platform.unexpected" }

  it.effect("counts its read as a failed one, answers who waits, and reads again", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const { reader, reads } = readerOf(worldOf({ a: "opened" }))
        let interrupts = false
        yield* opened({
          ...reader,
          read: (params, context) =>
            Effect.tap(reader.read(params, context), () =>
              interrupts ? Effect.interrupt : Effect.void,
            ),
        })
        interrupts = true
        const waiting = yield* Effect.forkChild(sources.refreshOf("forge"))
        yield* settle
        assert.isDefined(waiting.pollUnsafe())
        const failing = yield* statusOf("forge.mine:me")
        assert.deepStrictEqual([failing.state, failing.message], ["failing", unexpected])
        assert.isNotNull(failing.failingSince)
        assert.isNotNull(failing.nextAt)
        assert.strictEqual(yield* stateOf("a"), "opened")

        // By itself, when its backoff says.
        interrupts = false
        assert.deepStrictEqual(reads, ["whole", "whole"])
        yield* TestClock.adjust(2 * IDLE)
        assert.isAbove(reads.length, 2)
        const again = yield* statusOf("forge.mine:me")
        assert.deepStrictEqual([again.state, again.failingSince], ["ok", null])
      }),
    ),
  )

  it.effect("answers who asked for a row, and reads in whole what its service rang", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const world = worldOf({ a: "opened" })
        const { reader, reads } = readerOf(world)
        let tries = 0
        yield* opened({
          ...reader,
          readRows: () =>
            Effect.suspend(() => {
              tries += 1
              return Effect.interrupt
            }),
        })
        const before = yield* statusOf("forge.mine:me")
        const waiting = yield* Effect.forkChild(sources.refreshRowOf("forge", MR, "a"))
        yield* settle
        assert.strictEqual(tries, 1)
        assert.deepStrictEqual(waiting.pollUnsafe(), Exit.succeed(true))
        // As any read of rows that fails: the instance stays as it was.
        assert.deepStrictEqual(yield* statusOf("forge.mine:me"), before)
        assert.deepStrictEqual(reads, ["whole"])

        world.states = { a: "merged" }
        yield* sources.ring("forge", "mine", ringOf("a"))
        yield* TestClock.adjust(MINUTE)
        assert.strictEqual(tries, 2)
        assert.deepStrictEqual(reads, ["whole", "whole"])
        assert.strictEqual(yield* stateOf("a"), "merged")
      }),
    ),
  )

  it.effect("still stops with its plugin, in the middle of a read or of a read of rows", () =>
    run(
      Effect.gen(function* () {
        const sources = yield* DataSources
        const store = yield* sources.facetOf("forge")
        for (const during of ["read", "readRows"] as const) {
          const { reader, reads } = readerOf(worldOf({ a: "opened" }))
          let holds = false
          let stopped = 0
          const held = Effect.onInterrupt(Effect.never, () =>
            Effect.sync(() => {
              stopped += 1
            }),
          )
          const scope = yield* Scope.make()
          const handle = yield* Scope.provide(
            store.source("mine", {
              ...reader,
              read: (params, context) => (holds ? held : reader.read(params, context)),
              readRows: () => held,
            }),
            scope,
          )
          yield* handle.open("me", null)
          yield* settle
          holds = true
          const waiting = yield* Effect.forkChild(
            during === "read" ? sources.refreshOf("forge") : sources.refreshRowOf("forge", MR, "a"),
          )
          yield* settle
          assert.isUndefined(waiting.pollUnsafe())
          yield* Scope.close(scope, Exit.void)
          yield* settle
          assert.isDefined(waiting.pollUnsafe())
          assert.strictEqual(stopped, 1)
          holds = false
          yield* TestClock.adjust(6 * IDLE)
          assert.deepStrictEqual(reads, ["whole"])
          assert.deepStrictEqual(Option.getOrThrow(yield* Stream.runHead(sources.statuses)), [])
          // Not a failure of the service: an instance opened again starts without one.
          const { database } = yield* StoreDatabase
          assert.isFalse(
            JSON.stringify(database.all("SELECT * FROM sources")).includes("unexpected"),
          )
        }
      }),
    ),
  )
})
