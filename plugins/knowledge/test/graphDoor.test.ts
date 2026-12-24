import { PluginSettings } from "@daive/sdk/server"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem, Option, Stream } from "effect"
import { KnowledgeMessages as M } from "../src/messages.ts"
import { makeHandlers } from "../src/server/application/graph/handlers.ts"
import { BATCHES_KEPT } from "../src/server/application/graph/journal.ts"
import { changes, claude, graphWorld, ME, newThing } from "./fixtures/graphWorld.ts"
import { memoryNeo4j } from "./fixtures/memoryNeo4j.ts"

/** What only a base that misbehaves shows: answers that never come, plans that are not one. */

const start = Effect.gen(function* () {
  const memory = memoryNeo4j()
  const world = yield* graphWorld("shop-1", memory.neo4j)
  return { memory, ...world }
})
const service = changes({ things: [newThing("Service", "Payment")] })
const countOf = (sent: ReadonlyArray<string>, name: string) =>
  sent.filter((one) => one === name).length

describe("the one door of the writes", () => {
  it.live("sends a write once, says it may have been made, and can undo it", () =>
    Effect.gen(function* () {
      const { base, memory } = yield* start
      memory.next.set("write", "lost")
      const lost = yield* Effect.flip(base.write(claude("s1"), service))
      assert.deepStrictEqual(lost.refused.message, M.text("refused.maybeWritten"))
      assert.strictEqual(countOf(memory.sent, "write"), 1)
      const { batches } = yield* base.home
      assert.strictEqual(batches.length, 1)
      assert.strictEqual((yield* base.undo({ batch: batches[0]?.id ?? "" })).restored, 1)
      assert.deepStrictEqual((yield* base.counts).types, {})
    }),
  )

  it.live("keeps nothing of a write that was refused, nor of one that changes nothing", () =>
    Effect.gen(function* () {
      const { base, memory } = yield* start
      memory.next.set("write", "refused")
      yield* Effect.flip(base.write(ME, service))
      yield* base.write(ME, changes({}))
      assert.deepStrictEqual((yield* base.home).batches, [])
    }),
  )

  it.live("finishes a write whose page was closed", () =>
    Effect.gen(function* () {
      const { base } = yield* start
      yield* Effect.timeoutOption(base.write(ME, service), "0 millis")
      yield* Effect.sleep("50 millis")
      const home = yield* base.home
      assert.strictEqual(home.batches.length, home.counts.Service ?? 0)
    }),
  )

  it.live("keeps the latest writes only, for nobody but me to read", () =>
    Effect.gen(function* () {
      const { base, directory } = yield* start
      const first = yield* base.write(ME, service)
      for (let i = 0; i < BATCHES_KEPT; i++) {
        yield* base.write(ME, changes({ things: [newThing("Service", `Service ${i}`)] }))
      }
      const fs = yield* FileSystem.FileSystem
      const files = yield* fs.readDirectory(`${directory}/batches`)
      assert.strictEqual(files.length, BATCHES_KEPT)
      const { mode } = yield* fs.stat(`${directory}/batches/${files[0]}`)
      assert.strictEqual(mode & 0o777, 0o600)
      const gone = yield* Effect.flip(base.undo({ batch: first.batch.id }))
      assert.deepStrictEqual(gone.message, M.text("refused.noBatch"))
    }).pipe(Effect.provide(NodeServices.layer)),
  )

  it.live("says nothing is there without a password, and refuses to write", () =>
    Effect.gen(function* () {
      const { base, memory, world } = yield* start
      world.password = false
      assert.deepStrictEqual((yield* base.home).state, { _tag: "NotConnected" })
      memory.sent.length = 0
      yield* Effect.flip(base.write(ME, service))
      assert.deepStrictEqual(memory.sent, [])
    }),
  )
})

describe("a query of Claude's", () => {
  const READS = {
    queryPlan: { operatorType: "ProduceResults@neo4j", arguments: { Details: "n" } },
    queryType: "r",
  }
  const ROWS = { data: { fields: ["n"], values: [["a"]] } }

  it.live("is planned, then run", () =>
    Effect.gen(function* () {
      const { base, memory } = yield* start
      memory.answer(READS, ROWS)
      assert.deepStrictEqual((yield* base.query("RETURN 1")).rows, [["a"]])
      assert.deepStrictEqual(memory.sent.slice(-3), ["probe", "EXPLAIN RETURN 1", "RETURN 1"])
      memory.answer(READS, ROWS)
      yield* base.query("RETURN 2")
      assert.strictEqual(countOf(memory.sent, "probe"), 1)
    }),
  )

  it.live("is never run when its plan does more than read", () =>
    Effect.gen(function* () {
      const { base, memory } = yield* start
      for (const plan of [
        { queryPlan: { operatorType: "LoadCSV@neo4j", arguments: { Details: "line" } } },
        {},
      ]) {
        memory.answer(plan, ROWS)
        yield* Effect.flip(base.query("RETURN 1"))
      }
      assert.strictEqual(countOf(memory.sent, "RETURN 1"), 0)
    }),
  )

  it.live("is never run on a Neo4j that lets a read write", () =>
    Effect.gen(function* () {
      const { base, memory } = yield* start
      memory.next.set("probe", "refused")
      memory.answer(READS, ROWS)
      const { reason } = yield* Effect.flip(base.query("RETURN 1"))
      assert.include(reason, "does not refuse a write")
      assert.strictEqual(countOf(memory.sent, "EXPLAIN RETURN 1"), 0)
    }),
  )
})

describe("what the pages ask", () => {
  const pages = Effect.gen(function* () {
    const { file, ...world } = yield* start
    const saved: Array<string | null> = []
    const none = { now: Effect.succeed([]), changes: Stream.empty }
    const handlers = yield* makeHandlers({
      file,
      base: world.base,
      agent: {
        suggestions: none,
        inbox: none,
        feeding: { now: Effect.succeed(null), changes: Stream.empty },
        afterSave: (draft) => Effect.sync(() => void saved.push(draft)),
      },
    }).pipe(
      Effect.provideService(PluginSettings, {
        read: () => Effect.succeed({ writesAlone: ["http://127.0.0.1:1"] }),
        changes: Stream.never,
      } as never),
    )
    return { ...world, file, handlers, saved }
  })
  const input = (title: string, fields: Record<string, string> = {}) => ({
    id: null,
    thing: { type: "Pitfall", title, text: null, fields },
  })

  it.live("tells what is wrong with a thing at the places of its form", () =>
    Effect.gen(function* () {
      const { handlers } = yield* pages
      const { issues } = yield* Effect.flip(handlers.SaveThing(input("", { cost: "huge" })))
      const places = (issues ?? []).map(({ at }) => at)
      assert.include(places, "title")
      assert.isTrue(places.every((at) => at !== undefined && !at.startsWith("things")))
    }),
  )

  it.live("saves the names of an ontology with its things, or neither", () =>
    Effect.gen(function* () {
      const { handlers, base, memory, ontology, saved } = yield* pages
      yield* handlers.SaveThing(input("Slow"))
      const document = {
        ...ontology,
        types: ontology.types.map((one) =>
          one.name === "Pitfall" ? { ...one, name: "Trap" } : one,
        ),
        relations: [],
      }
      const save = (renames: ReadonlyArray<{ what: "type"; from: string; to: string }>) =>
        handlers.SaveOntology({ document, base: "d", renames, draft: "a" })
      yield* Effect.flip(save([{ what: "type", from: "Nothing", to: "Trap" }]))
      memory.next.set("rename", "refused")
      yield* Effect.flip(save([{ what: "type", from: "Pitfall", to: "Trap" }]))
      assert.deepStrictEqual([(yield* base.counts).types, saved], [{ Pitfall: 1 }, []])
      yield* save([{ what: "type", from: "Pitfall", to: "Trap" }])
      assert.deepStrictEqual([(yield* base.counts).types, saved], [{ Trap: 1 }, ["a"]])
    }),
  )

  it.live("shows the home page again once something is written", () =>
    Effect.gen(function* () {
      const { handlers } = yield* pages
      const home = yield* handlers.WatchHome().pipe(
        Stream.tap(({ counts }) =>
          counts.Pitfall === undefined
            ? Effect.ignore(handlers.SaveThing(input("Slow")))
            : Effect.void,
        ),
        Stream.filter(({ counts }) => counts.Pitfall !== undefined),
        Stream.runHead,
        Effect.map(Option.getOrNull),
      )
      assert.strictEqual(home?.latest[0]?.title, "Slow")
      assert.isTrue(home?.writesAlone)
    }),
  )
})
