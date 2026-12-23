import type { RunSummary } from "@daive/sdk/contracts"
import { PluginFiles, type Row, Runs, Store } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer, Option, Stream, SubscriptionRef } from "effect"
import { TestClock } from "effect/testing"
import type { Follows } from "../src/server/application/follows.ts"
import { makeShown, OPENED_FILE } from "../src/server/application/shown.ts"
import type { Work } from "../src/server/application/work.ts"
import type { PageRow } from "../src/server/domain/rows.ts"
import { SHOWN_FOR_MS } from "../src/server/domain/shown.ts"
import { addressOf, type Follow, type FollowedDatabase, PAGE_KIND } from "../src/shared/index.ts"
import { idOfNumber, memoryFiles } from "./fixtures/memoryFiles.ts"

const NOW = 1_800_000_000_000
const [TASK, OTHER, RULES, SALARIES] = [1, 2, 3, 4].map(idOfNumber) as [
  string,
  string,
  string,
  string,
]

const board: Follow & { readonly what: FollowedDatabase } = {
  id: "board",
  name: "Sprint board",
  what: {
    _tag: "Database",
    source: "tasks",
    view: "sprint",
    use: { status: null, person: null, due: null, key: "id" },
    show: [],
    notes: false,
  },
  workspace: null,
  outside: false,
}

const rowOf = (id: string, key: string, source = "tasks"): PageRow => ({
  id,
  title: "A page",
  url: addressOf(id),
  icon: null,
  source,
  editedAt: "2026-12-23T14:02:00.000Z",
  locked: false,
  properties: { id: { _tag: "Text", text: key } },
})

/** The parts what is shown is built from, each moved by the test. */
const world = Effect.gen(function* () {
  yield* TestClock.setTime(NOW)
  const files = memoryFiles()
  const follows = yield* SubscriptionRef.make<ReadonlyArray<Follow>>([])
  /** What each instance of the store holds, by its key; `""`: a row of another source. */
  const copy = yield* SubscriptionRef.make<Readonly<Record<string, ReadonlyArray<PageRow>>>>({})
  const working = yield* SubscriptionRef.make<ReadonlySet<string>>(new Set())
  const runs = yield* SubscriptionRef.make<ReadonlyArray<RunSummary>>([])
  const asRow = (row: PageRow): Row => ({ id: row.id, data: { ...row }, fetchedAt: NOW })
  const env = Layer.mergeAll(
    Layer.succeed(PluginFiles, files.service),
    Layer.mock(Runs, { changes: SubscriptionRef.changes(runs) }),
    Layer.mock(Store, {
      rows: ({ source, where }) =>
        Effect.map(SubscriptionRef.get(copy), (held) =>
          (held[source?.key ?? ""] ?? []).filter((row) => row.source === where?.source).map(asRow),
        ),
      get: (_kind, id) =>
        Effect.map(SubscriptionRef.get(copy), (held) => {
          const found = Object.values(held)
            .flat()
            .find((row) => row.id === id)
          return found === undefined ? Option.none() : Option.some(asRow(found))
        }),
      watch: () => Stream.map(SubscriptionRef.changes(copy), () => []),
    }),
  )
  const start = makeShown({
    follows: {
      all: () => SubscriptionRef.getUnsafe(follows),
      changes: Stream.map(SubscriptionRef.changes(follows), () => undefined),
    } as unknown as Follows,
    work: {
      working: () => SubscriptionRef.getUnsafe(working),
      changes: Stream.map(SubscriptionRef.changes(working), () => undefined),
    } as unknown as Work,
  }).pipe(Effect.provide(env))
  return { files, follows, copy, working, runs, start }
})

/** Lets the streams tell: a debounce starts to count once the change before it reached it. */
const settled = Effect.repeat(TestClock.adjust("60 millis"), { times: 2 })

describe("shown to Claude", () => {
  it.effect("shows the rows the view gives, and those that leave it no more", () =>
    Effect.gen(function* () {
      const { start, follows, copy } = yield* world
      yield* SubscriptionRef.set(copy, { board: [rowOf(TASK, "TASK-1"), rowOf(OTHER, "TASK-2")] })
      const shown = yield* start
      assert.isFalse(shown.has(TASK))

      yield* SubscriptionRef.set(follows, [board])
      yield* settled
      assert.deepStrictEqual(shown.why(TASK), { _tag: "Followed", follow: "board" })
      assert.deepStrictEqual([...shown.ids()], [TASK, OTHER])

      yield* SubscriptionRef.set(copy, { board: [rowOf(TASK, "TASK-1")] })
      yield* settled
      assert.isFalse(shown.has(OTHER))
    }),
  )

  it.effect("takes back what I stop following at once, before anything is told", () =>
    Effect.gen(function* () {
      const { start, follows, copy } = yield* world
      yield* SubscriptionRef.set(follows, [board])
      yield* SubscriptionRef.set(copy, { board: [rowOf(TASK, "TASK-1")] })
      const shown = yield* start
      assert.isTrue(shown.has(TASK))

      // Another view: its rows are not those read until now.
      yield* SubscriptionRef.set(follows, [{ ...board, what: { ...board.what, view: "mine" } }])
      assert.isFalse(shown.has(TASK))
      yield* SubscriptionRef.set(follows, [board])
      assert.isTrue(shown.has(TASK))
      yield* SubscriptionRef.set(follows, [])
      assert.isFalse(shown.has(TASK))
    }),
  )

  it.effect("never shows the rows of another database an instance still holds", () =>
    Effect.gen(function* () {
      const { start, follows, copy } = yield* world
      yield* SubscriptionRef.set(follows, [board])
      yield* SubscriptionRef.set(copy, { board: [rowOf(SALARIES, "PAY-1", "pay")] })
      assert.isFalse((yield* start).has(SALARIES))
    }),
  )

  it.effect("shows a page I opened for a day after I last did, on the very clock", () =>
    Effect.gen(function* () {
      const { start, files } = yield* world
      const shown = yield* start
      yield* shown.open(RULES)
      assert.deepStrictEqual(shown.why(RULES), { _tag: "Opened", until: NOW + SHOWN_FOR_MS })

      yield* TestClock.adjust("23 hours")
      yield* shown.open(RULES)
      yield* TestClock.adjust("23 hours")
      assert.isTrue(shown.has(RULES))
      assert.deepStrictEqual(
        shown.opened().map(({ page }) => page),
        [RULES],
      )

      yield* TestClock.adjust("1 hour")
      assert.isFalse(shown.has(RULES))
      assert.deepStrictEqual(shown.opened(), [])
      assert.deepStrictEqual(files.held.get(OPENED_FILE), { version: 1, items: [] })
    }),
  )

  it.effect("keeps it shown while something works on it, then no more", () =>
    Effect.gen(function* () {
      const { start, working } = yield* world
      const shown = yield* start
      yield* shown.open(RULES)
      yield* SubscriptionRef.set(working, new Set([RULES, SALARIES]))
      yield* TestClock.adjust("3 days")
      assert.deepStrictEqual(shown.why(RULES), { _tag: "Opened", until: null })
      assert.isFalse(shown.has(SALARIES))

      yield* SubscriptionRef.set(working, new Set())
      assert.isFalse(shown.has(RULES))
      yield* settled
      // Its day is over: a session that starts on it later does not bring it back.
      yield* SubscriptionRef.set(working, new Set([RULES]))
      assert.isFalse(shown.has(RULES))
    }),
  )

  it.effect("takes it back at once when I close it, even while something works on it", () =>
    Effect.gen(function* () {
      const { start, working, follows } = yield* world
      const shown = yield* start
      yield* shown.open(RULES)
      yield* SubscriptionRef.set(working, new Set([RULES]))
      yield* shown.close(RULES)
      assert.isFalse(shown.has(RULES))

      yield* SubscriptionRef.set(follows, [
        { ...board, id: "rules", what: { _tag: "Page", page: RULES } },
      ])
      yield* shown.open(RULES)
      yield* shown.close(RULES)
      assert.deepStrictEqual(shown.why(RULES), { _tag: "Followed", follow: "rules" })
    }),
  )

  it.effect("shows the same after a restart, but nothing opened in a time to come", () =>
    Effect.gen(function* () {
      const { start, files } = yield* world
      yield* Effect.scoped(Effect.flatMap(start, (shown) => shown.open(RULES)))
      yield* TestClock.adjust("2 hours")
      const again = yield* Effect.scoped(Effect.map(start, (shown) => shown.why(RULES)))
      assert.deepStrictEqual(again, { _tag: "Opened", until: NOW + SHOWN_FOR_MS })

      const now = NOW + 2 * 60 * 60_000
      files.held.set(OPENED_FILE, { version: 1, items: [{ page: RULES, at: now * 2 }] })
      assert.deepStrictEqual((yield* start).why(RULES), {
        _tag: "Opened",
        until: now + SHOWN_FOR_MS,
      })
    }),
  )

  it.effect("counts my launch on a page as an opening, never Claude's nor a rule's", () =>
    Effect.gen(function* () {
      const { start, runs } = yield* world
      const shown = yield* start
      const run = (id: string, page: string, launchedBy: RunSummary["launchedBy"]) =>
        ({
          id,
          launchedBy,
          targets: { page: [{ kind: PAGE_KIND, id: page, label: "A page" }] },
          createdAt: NOW + 50,
        }) as unknown as RunSummary
      yield* TestClock.adjust("50 millis")
      yield* SubscriptionRef.set(runs, [
        run("1", RULES, { _tag: "Me" }),
        run("2", SALARIES, { _tag: "Session", session: "s", toolUse: "t", by: "claude" }),
        run("3", SALARIES, { _tag: "Rule", rule: "me/x", event: "e", depth: 0 }),
      ])
      yield* settled
      assert.isTrue(shown.has(RULES))
      assert.isFalse(shown.has(SALARIES))

      // Closed since: the run, still listed, does not open it again.
      yield* shown.close(RULES)
      yield* SubscriptionRef.update(runs, (all) => [...all])
      yield* settled
      assert.isFalse(shown.has(RULES))
    }),
  )

  it.effect("finds a page by its id, its address or its key, and shows none by that", () =>
    Effect.gen(function* () {
      const { start, follows, copy } = yield* world
      yield* SubscriptionRef.set(follows, [board])
      yield* SubscriptionRef.set(copy, {
        board: [rowOf(TASK, "TASK-1")],
        opened: [rowOf(OTHER, "TASK-2")],
      })
      const shown = yield* start
      assert.strictEqual(shown.find(" task-1 "), TASK)
      assert.strictEqual(shown.find(SALARIES), SALARIES)
      assert.strictEqual(shown.find(addressOf(SALARIES)), SALARIES)
      assert.isFalse(shown.has(SALARIES))

      // Out of the view: its key names it only once I opened it.
      assert.isNull(shown.find("TASK-2"))
      yield* shown.open(OTHER)
      yield* settled
      assert.strictEqual(shown.find("TASK-2"), OTHER)

      // A key two pages have names none.
      yield* SubscriptionRef.set(copy, { board: [rowOf(TASK, "TASK-1"), rowOf(RULES, "TASK-1")] })
      yield* settled
      assert.isNull(shown.find("TASK-1"))
    }),
  )

  it.effect("tells each change once, and nothing when the copy is read again as it was", () =>
    Effect.gen(function* () {
      const { start, follows, copy } = yield* world
      yield* SubscriptionRef.set(follows, [board])
      const rows = { board: [rowOf(TASK, "TASK-1")] }
      yield* SubscriptionRef.set(copy, rows)
      const shown = yield* start
      let told = 0
      yield* shown.changes.pipe(
        Stream.runForEach(() => Effect.sync(() => void told++)),
        Effect.forkScoped,
      )
      yield* settled
      assert.strictEqual(told, 1)
      yield* SubscriptionRef.set(copy, { ...rows })
      yield* settled
      assert.strictEqual(told, 1)
      yield* shown.open(RULES)
      yield* settled
      assert.strictEqual(told, 2)
      yield* TestClock.adjust("24 hours")
      assert.strictEqual(told, 3)
    }),
  )
})
