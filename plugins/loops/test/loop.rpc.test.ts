import { join } from "node:path"
import { coreClient, pluginClient, sandboxClient, textKeyOf, until } from "@daive/sandbox/testing"
import {
  type CatalogSnapshot,
  isEnded,
  literal,
  Refused,
  type Run,
  type Session,
  subjectKey,
} from "@daive/sdk/contracts"
import { type FileSpec, type JsonFile, PluginFiles, Runs } from "@daive/sdk/server"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Layer, Option, Queue, Ref, Stream } from "effect"
import { FAILING } from "../src/sandbox/index.ts"
import {
  type LiveLoop,
  LoopRuns,
  NOT_CURRENT,
  type Order,
  type Waiting,
} from "../src/server/application/LoopRuns.ts"
import { LOOP_KIND } from "../src/server/index.ts"
import { activeMs, LoopsPlugin } from "../src/shared/index.ts"
import {
  held,
  launch,
  loopUntil,
  OUTSIDE_PROJECT,
  onReady,
  roundsOf,
  runUntil,
  SUBJECT,
  shop,
  TESTS_PASS,
  valuesOf,
} from "./fixtures/app.ts"

// The real app, real git and real commands: slower than the default under load.
vi.setConfig({ testTimeout: 90_000 })

describe("a loop's run", () => {
  it.live("ends at once when the check already passes, without a session", () =>
    onReady(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem
        const workspace = yield* shop
        yield* fs.writeFileString(join(workspace.path, FAILING), "")
        const id = yield* launch(TESTS_PASS)
        const done = yield* runUntil(id, (run) => isEnded(run.status))
        assert.strictEqual(done.status, "succeeded")
        assert.deepStrictEqual(done.sessions, [])
        assert.deepStrictEqual(done.outputs.rounds ?? null, 0)
        const loop = yield* loopUntil(id, () => true)
        assert.deepStrictEqual(valuesOf(loop), [0])
        // The page gets neither the outputs nor my words; it reads a round's output on opening.
        assert.isFalse("tails" in loop)
        assert.isFalse("words" in loop)
        const loops = yield* pluginClient(LoopsPlugin)
        const output = yield* loops.ReadRoundOutput({ run: id, n: 0 })
        assert.include(output ?? "", "0 failed")
        assert.isNull(yield* loops.ReadRoundOutput({ run: id, n: 3 }))
        assert.isNull(yield* loops.ReadRoundOutput({ run: "no-such-run", n: 0 }))
      }),
    ),
  )

  it.live("Round now, twice, makes one round", () =>
    onReady(
      Effect.gen(function* () {
        const loops = yield* pluginClient(LoopsPlugin)
        const id = yield* launch({ ...TESTS_PASS, every: 60 })
        const resting = yield* loopUntil(id, (loop) => loop.resting !== null)
        assert.strictEqual(resting.resting?.why, "every")
        assert.deepStrictEqual(valuesOf(resting), [14, 11])
        yield* loops.OrderLoop({ run: id, order: "now" })
        const twice = yield* Effect.flip(loops.OrderLoop({ run: id, order: "now" }))
        assert.strictEqual(textKeyOf(twice), "loops.order.notWaiting")
        const again = yield* loopUntil(
          id,
          (loop) => loop.resting !== null && roundsOf(loop).length === 3,
        )
        assert.deepStrictEqual(valuesOf(again), [14, 11, 11])
        // Planned rests count toward its hours, cut short at my order.
        assert.isAtLeast(again.restedMs, 0)
        yield* (yield* coreClient).StopRun({ id })
      }),
    ),
  )

  it.live("a message of mine during a round is my words: measured after my answer", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        const sandbox = yield* sandboxClient
        yield* sandbox.PlayConversation({ conversation: "loop-held", action: "loop:new" })
        const id = yield* launch(TESTS_PASS)
        const working = yield* runUntil(id, (run) => run.sessions.length > 0)
        const session = working.sessions[0] ?? ""
        yield* held
        yield* core.SendToSession({ id: session, text: "The flaky one is redirect.test.ts." })
        // The round ends, then my answer's turn, which holds too.
        yield* sandbox.Happen({ cue: "loops/round-ends" })
        yield* held
        yield* sandbox.Happen({ cue: "loops/round-ends" })
        // It waits two minutes after my message, then measures.
        const resting = yield* runUntil(id, (run) => run.status === "waiting")
        assert.isTrue(resting.waits.some((wait) => wait._tag === "Kind" && wait.id === "hands-1"))
        const before = yield* loopUntil(id, () => true)
        assert.isNull(roundsOf(before)[1]?.endedAt ?? null)
        yield* sandbox.Happen({ cue: "core/clock", args: { by: "3 minutes" } })
        const measured = yield* loopUntil(
          id,
          (loop) => (roundsOf(loop)[1]?.endedAt ?? null) !== null,
        )
        assert.deepStrictEqual(valuesOf(measured).slice(0, 2), [14, 14])
        // The hands' rest after my message waited for me: its hours do not count it.
        const round = roundsOf(measured)[1]
        assert.isAtLeast(round?.waitedMs ?? 0, 2 * 60_000)
        const span = (round?.endedAt ?? 0) - (round?.startedAt ?? 0)
        assert.isAtLeast(span, 3 * 60_000)
        assert.isBelow(activeMs(measured, round?.endedAt ?? 0), 60_000)
        // My words reset the stall; they are not shown to the web.
        assert.strictEqual(measured.since, 1)
        assert.isFalse("words" in measured)
        yield* core.StopRun({ id })
      }),
    ),
  )

  it.live("a session that read text from outside: each measure waits for my card", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        const sandbox = yield* sandboxClient
        yield* sandbox.PlayConversation({ conversation: "loop-reads-outside", action: "loop:new" })
        const id = yield* launch(TESTS_PASS)
        // Round 1 read outside: the run is marked, and its measure waits for my yes.
        const asking = yield* runUntil(id, (run) => confirmOf(run) !== undefined)
        const card = confirmOf(asking)
        assert.isTrue(asking.readOutside)
        assert.strictEqual(asking.status, "waiting")
        assert.strictEqual(
          card?._tag === "Confirm" ? textKeyOf(card.preview.label) : null,
          "core.checks.card.outside",
        )
        const before = yield* loopUntil(id, () => true)
        assert.isNull(roundsOf(before)[1]?.measure ?? null)
        yield* core.AnswerWait({
          run: id,
          wait: card?.id ?? "",
          answer: { _tag: "Confirm", allow: true },
        })
        const measured = yield* loopUntil(id, (loop) => roundsOf(loop)[1]?.measure != null)
        assert.deepStrictEqual(valuesOf(measured).slice(0, 2), [14, 11])
        assert.isTrue(roundsOf(measured)[1]?.outside)
        // Never a measure that starts again alone: round 2's asks again, and my no stops the loop.
        const again = yield* runUntil(id, (run) => {
          const wait = confirmOf(run)
          return wait !== undefined && wait.id !== card?.id
        })
        yield* core.AnswerWait({
          run: id,
          wait: confirmOf(again)?.id ?? "",
          answer: { _tag: "Confirm", allow: false },
        })
        const refused = yield* loopUntil(id, (loop) => loop.ask !== null)
        assert.strictEqual(roundsOf(refused)[2]?.measure?.why, "refused")
        assert.deepStrictEqual([refused.ask?.why, refused.ask?.detail], ["measure", "refused"])
        yield* core.StopRun({ id })
      }),
      OUTSIDE_PROJECT,
    ),
  )

  it.live("a dry run is refused", () =>
    onReady(
      Effect.gen(function* () {
        const core = yield* coreClient
        const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
          it.launchables.some((one) => subjectKey(one.subject) === subjectKey(SUBJECT)),
        )
        const kind = snapshot.actionKinds.find((one) => one.kind === LOOP_KIND)
        assert.isDefined(kind)
        assert.notStrictEqual(kind?.dryRuns, true)
      }),
    ),
  )
})

/** The card of 22 a run's measure waits on, if any. */
const confirmOf = (run: Run) => run.waits.find((wait) => wait._tag === "Confirm")

/** The kept files, in memory: what `PluginFiles` gives, and what `FileSystem.exists` sees of them. */
const memoryFiles = () => {
  const kept = new Map<string, unknown>()
  const opened = new Map<string, JsonFile<unknown>>()
  const files = PluginFiles.of({
    file: <A, I>(name: string, spec: FileSpec<A, I>) =>
      Effect.sync(() => {
        const path = `/data/${name}`
        const found = opened.get(path)
        if (found !== undefined) return found as JsonFile<A>
        const read = Effect.sync(() => (kept.has(path) ? (kept.get(path) as A) : spec.empty))
        const write = (value: A) => Effect.sync(() => void kept.set(path, value))
        const file: JsonFile<A> = {
          path,
          read,
          write,
          update: (f) => Effect.map(read, f).pipe(Effect.tap(write)),
        }
        opened.set(path, file as JsonFile<unknown>)
        return file
      }),
    remove: (name) => Effect.sync(() => void kept.delete(`/data/${name}`)),
  })
  const fs = FileSystem.layerNoop({ exists: (path) => Effect.succeed(kept.has(path)) })
  return Layer.mergeAll(Layer.succeed(PluginFiles, files), fs)
}

/** Runs as `Runs.get` reads them: `done` ended, `queued` not yet; any other is unknown. */
const someRuns = Layer.succeed(
  Runs,
  Runs.of({
    get: (id) =>
      id === "done" || id === "queued"
        ? Effect.succeed({ status: id === "done" ? "succeeded" : "queued" } as Run)
        : Effect.fail(new Refused({ message: literal(`unknown run ${id}`) })),
    list: () => Effect.succeed([]),
    changes: Stream.empty,
    log: () => Effect.succeed(""),
    resume: () => Effect.die(new Error("unused")),
  }),
)

const loopRuns = LoopRuns.layer.pipe(Layer.provide(Layer.mergeAll(memoryFiles(), someRuns)))

/** A session as `loops_check` sees its caller: its id and its run (the rest is not read). */
const sessionOf = (id: string, run: string | null) => ({ id, run }) as unknown as Session

/** A live loop of `run`, working in `session`. */
const liveIn = (run: string, session: string | null, waiting: Waiting = null) =>
  Effect.gen(function* () {
    const loops = yield* LoopRuns
    const live: LiveLoop = {
      waiting: yield* Ref.make<Waiting>(waiting),
      orders: yield* Queue.unbounded<Order>(),
      session: yield* Ref.make(session),
      measure: Effect.succeed({ exit: 1, value: 3, goal: "# failed = 0", output: "3 failed" }),
    }
    yield* loops.live(run, live)
    return live
  })

describe("LoopRuns", () => {
  it.effect("gives loops_check to the working session of a live loop alone", () =>
    Effect.gen(function* () {
      const loops = yield* LoopRuns
      yield* liveIn("run-1", "working")
      assert.isNull(yield* loops.refusalFor(sessionOf("working", "run-1")))
      assert.strictEqual(yield* loops.refusalFor(sessionOf("other", "run-1")), NOT_CURRENT)
      assert.strictEqual(yield* loops.refusalFor(sessionOf("working", null)), NOT_CURRENT)
      assert.strictEqual(yield* loops.refusalFor(sessionOf("working", "run-2")), NOT_CURRENT)
      assert.strictEqual((yield* loops.measureFor("run-1")).value, 3)
      const refused = yield* Effect.flip(loops.measureFor("run-2"))
      assert.strictEqual(refused.message, NOT_CURRENT)
    }).pipe(Effect.scoped, Effect.provide(loopRuns)),
  )

  it.effect("takes one order per wait, and says why it refuses one", () =>
    Effect.gen(function* () {
      const loops = yield* LoopRuns
      const resting = yield* liveIn("resting", "s", "rest")
      const notForMe = yield* Effect.flip(loops.order("resting", "goOn"))
      assert.strictEqual(textKeyOf(notForMe), "loops.order.notForMe")
      yield* loops.order("resting", "now")
      assert.strictEqual(yield* Queue.take(resting.orders), "now")
      const twice = yield* Effect.flip(loops.order("resting", "now"))
      assert.strictEqual(textKeyOf(twice), "loops.order.notWaiting")

      const asking = yield* liveIn("asking", "s", "ask")
      yield* loops.order("asking", "goOn")
      assert.strictEqual(yield* Queue.take(asking.orders), "goOn")

      const ended = yield* Effect.flip(loops.order("done", "now"))
      assert.strictEqual(textKeyOf(ended), "loops.order.ended")
      const queued = yield* Effect.flip(loops.order("queued", "now"))
      assert.strictEqual(textKeyOf(queued), "loops.order.notWaiting")
    }).pipe(Effect.scoped, Effect.provide(loopRuns)),
  )

  it.effect("forgets a run: its file goes, and its watchers read that it is no longer kept", () =>
    Effect.gen(function* () {
      const loops = yield* LoopRuns
      yield* loops.open("old", 1_000)
      yield* loops.update("old", (loop) => ({ ...loop, since: 4 }))
      const kept = yield* loops.watch("old").pipe(Stream.runHead)
      assert.strictEqual(Option.getOrNull(kept)?.since, 4)
      yield* loops.forget("old")
      const gone = yield* loops.watch("old").pipe(Stream.runHead)
      assert.isNull(Option.getOrNull(gone))
    }).pipe(Effect.provide(loopRuns)),
  )
})
