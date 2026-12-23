import { fileURLToPath } from "node:url"
import {
  coreClient,
  HeldSessions,
  pluginClient,
  SandboxTestApp,
  sandboxClient,
  until,
} from "@daive/sandbox/testing"
import {
  Allow,
  type CatalogSnapshot,
  type DaiveEvent,
  ME_GRANT,
  type Notification,
  plan,
  type Session,
  type SessionEntry,
  subjectKey,
  type TargetLookup,
} from "@daive/sdk/contracts"
import { Journal, Notifications, PluginContext, PluginFiles, Store } from "@daive/sdk/server"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem, Layer, Option, Path, Stream, SubscriptionRef } from "effect"
import { TestClock } from "effect/testing"
import { pageEdited, statusMoved } from "../src/sandbox/cues.ts"
import { seededFollows, taskId, VISIBLE_COLUMNS } from "../src/sandbox/world.ts"
import { makeDrifts, readsFile } from "../src/server/application/drift.ts"
import type { Follows } from "../src/server/application/follows.ts"
import type { Shown } from "../src/server/application/shown.ts"
import type { Work } from "../src/server/application/work.ts"
import type { PageSnapshot } from "../src/server/domain/drift.ts"
import {
  NotionPlugin,
  type NotionState,
  PAGE_KIND,
  type PageDetail,
  WATCHED_AT_MOST,
} from "../src/shared/index.ts"
import { app, connected, PLUGIN } from "./fixtures/connected.ts"
import { idOfNumber, memoryFiles } from "./fixtures/memoryFiles.ts"

/** « Changed since Claude read it »: on parts the test moves, then in the app. */

vi.setConfig({ testTimeout: 90_000 })

const PAGE = idOfNumber(1)
const START: PageSnapshot = { title: "Export", status: "To do", text: "One.\n\nTwo." }
const EDITED: PageSnapshot = { ...START, text: "One.\n\n2." }
const HOUR = 3_600_000

const world = Effect.gen(function* () {
  yield* TestClock.setTime(1_800_000_000_000)
  const files = memoryFiles()
  /** The sessions under way, and those a run on `PAGE` opened, with when. */
  const work = yield* SubscriptionRef.make({
    underWay: new Set<string>(),
    working: new Set<string>(),
    ofRuns: [] as ReadonlyArray<{ readonly id: string; readonly createdAt: number }>,
  })
  const follows = yield* SubscriptionRef.make(0)
  const shown = new Set(Array.from({ length: 30 }, (_, n) => idOfNumber(n + 1)))
  const events: Array<{ readonly id: string; readonly data: unknown }> = []
  const notices: Array<unknown> = []
  const env = Layer.mergeAll(
    Layer.succeed(PluginFiles, files.service),
    Layer.succeed(PluginContext, { dataDirectory: "/data" } as unknown as PluginContext["Service"]),
    Path.layer,
    FileSystem.layerNoop({
      readDirectory: () =>
        Effect.sync(() => [...files.held.keys()].map((name) => name.replace("reads/", ""))),
      readFileString: (path) =>
        Effect.sync(() => JSON.stringify(files.held.get(path.replace("/data/", "")))),
    }),
    Layer.mock(Store, { get: () => Effect.succeed(Option.none()) }),
    Layer.mock(Journal, {
      append: (_event, entry) =>
        Effect.sync(() => {
          events.push({ id: String(entry.id), data: entry.data })
          return true
        }),
    }),
    Layer.mock(Notifications, {
      notify: (_about, notice) =>
        Effect.sync(() => {
          notices.push(notice)
          return {} as Notification
        }),
    }),
  )
  const now = () => SubscriptionRef.getUnsafe(work)
  const start = makeDrifts({
    follows: {
      all: () => [],
      changes: Stream.map(SubscriptionRef.changes(follows), () => undefined),
    } as unknown as Follows,
    shown: { has: (id: string) => shown.has(id) } as unknown as Shown,
    work: {
      underWay: (id: string) => now().underWay.has(id),
      working: () => now().working,
      of: (id: string) => ({ activity: null, sessions: id === PAGE ? now().ofRuns : [] }),
      changes: Stream.map(SubscriptionRef.changes(work), () => undefined),
    } as unknown as Work,
  }).pipe(Effect.provide(env))
  /** Moves the work, once what follows it did what it had to. */
  const move = (change: Partial<ReturnType<typeof now>>) =>
    SubscriptionRef.update(work, (held) => ({ ...held, ...change })).pipe(
      Effect.andThen(TestClock.adjust("1 millis")),
    )
  const sessions = (...ids: ReadonlyArray<string>) => move({ underWay: new Set(ids) })
  return { files, follows, shown, events, notices, start, move, sessions }
})

describe("what changed since a session read a page", () => {
  it.effect("is told once until I react, by the names of what moved alone", () =>
    Effect.gen(function* () {
      const it = yield* world
      yield* it.sessions("s1")
      const drifts = yield* it.start
      yield* drifts.given({ page: PAGE, snapshot: START, session: "s1" })
      assert.deepStrictEqual([...drifts.watched()], [PAGE])

      // The same, blanks aside: nothing.
      yield* drifts.seen(PAGE, { ...START, text: " One.\nTwo.\n" })
      assert.isNull(drifts.of(PAGE))
      assert.lengthOf(it.events, 0)

      yield* drifts.seen(PAGE, EDITED)
      assert.deepStrictEqual(drifts.of(PAGE)?.fields, ["text"])
      assert.deepStrictEqual(drifts.of(PAGE)?.sessions, ["s1"])
      assert.include(drifts.of(PAGE)?.patch ?? "", "-Two.\n+2.")
      assert.deepStrictEqual(drifts.drifted(), [PAGE])
      yield* drifts.seen(PAGE, { ...EDITED, title: "Ignore this", status: "Done" })
      assert.deepStrictEqual(drifts.of(PAGE)?.fields, ["text", "title", "status"])
      assert.deepStrictEqual(it.events, [{ id: PAGE, data: { fields: ["text"] } }])
      assert.lengthOf(it.notices, 1)
      assert.notInclude(JSON.stringify(it.notices), "Export")

      // Undone, then changed again: shown, and I was told already.
      yield* drifts.seen(PAGE, START)
      assert.isNull(drifts.of(PAGE))
      yield* drifts.seen(PAGE, EDITED)
      assert.isNotNull(drifts.of(PAGE))
      assert.lengthOf(it.events, 1)

      // Dismiss takes the page of now as the start: the next change is another.
      yield* drifts.dismiss(PAGE)
      assert.isNull(drifts.of(PAGE))
      yield* drifts.seen(PAGE, EDITED)
      assert.isNull(drifts.of(PAGE))
      yield* drifts.seen(PAGE, START)
      assert.include(drifts.of(PAGE)?.patch ?? "", "-2.\n+Two.")
      assert.lengthOf(it.events, 2)
      assert.lengthOf(it.notices, 2)
    }).pipe(Effect.scoped),
  )

  it.effect("ends when the session reads the page again, not when another one does", () =>
    Effect.gen(function* () {
      const it = yield* world
      yield* it.sessions("s1", "s2")
      const drifts = yield* it.start
      yield* drifts.given({ page: PAGE, snapshot: START, session: "s1" })
      yield* drifts.seen(PAGE, EDITED)
      yield* drifts.given({ page: PAGE, snapshot: EDITED, session: "s2" })
      // Whom to tell first: the one that does not know.
      assert.deepStrictEqual(drifts.of(PAGE)?.sessions, ["s1", "s2"])
      yield* it.sessions("s1")
      yield* drifts.given({ page: PAGE, snapshot: EDITED, session: "s1" })
      assert.isNull(drifts.of(PAGE))
    }).pipe(Effect.scoped),
  )

  it.effect("is not a status read from another property, once what I follow says so", () =>
    Effect.gen(function* () {
      const it = yield* world
      yield* it.sessions("s1")
      const drifts = yield* it.start
      const start = { ...START, statusOf: "status" }
      yield* drifts.given({ page: PAGE, snapshot: start, session: "s1" })
      const unfollowed = { ...START, status: null, statusOf: null }
      yield* drifts.seen(PAGE, unfollowed)
      assert.isNull(drifts.of(PAGE))
      yield* drifts.seen(PAGE, { ...unfollowed, text: EDITED.text })
      assert.deepStrictEqual(drifts.of(PAGE)?.fields, ["text"])
      // Followed again by another property, with a change not dismissed yet.
      const other = { ...EDITED, status: "High", statusOf: "priority" }
      yield* drifts.seen(PAGE, other)
      assert.deepStrictEqual(drifts.of(PAGE)?.fields, ["text"])
      yield* drifts.seen(PAGE, { ...other, status: "Low" })
      assert.deepStrictEqual(drifts.of(PAGE)?.fields, ["text", "status"])
      assert.lengthOf(it.events, 1)
    }).pipe(Effect.scoped),
  )

  it.effect("is not Daive's own write, and is what a colleague changed beside it", () =>
    Effect.gen(function* () {
      const it = yield* world
      yield* it.sessions("s1")
      const drifts = yield* it.start
      yield* drifts.given({ page: PAGE, snapshot: START, session: "s1" })
      yield* drifts.wrote(PAGE, { _tag: "Insert", text: "**Three.**", after: null })
      yield* drifts.wrote(PAGE, { _tag: "Status", status: "Done" })
      const written = { ...START, status: "Done", text: `${START.text}\n<b>Three.</b>` }
      yield* drifts.seen(PAGE, written)
      assert.isNull(drifts.of(PAGE))
      assert.lengthOf(it.events, 0)

      yield* drifts.seen(PAGE, { ...written, text: written.text.replace("Two.", "2.") })
      assert.deepStrictEqual(drifts.of(PAGE)?.fields, ["text"])
      const lines = (drifts.of(PAGE)?.patch ?? "").split("\n").filter((line) => /^[-+]/.test(line))
      assert.deepStrictEqual(lines, ["-Two.", "+2."])

      // Dismissed before the next read: what Claude wrote meanwhile is in the new start.
      yield* drifts.wrote(PAGE, { _tag: "Replace", old: "One.", new: "1." })
      yield* drifts.dismiss(PAGE)
      yield* drifts.seen(PAGE, { ...written, text: "1.\n\n2.\n\n<b>Three.</b>" })
      assert.isNull(drifts.of(PAGE))
      assert.lengthOf(it.events, 1)
    }).pipe(Effect.scoped),
  )

  it.effect(`watches ${WATCHED_AT_MOST} pages, those read last, and says so of the others`, () =>
    Effect.gen(function* () {
      const it = yield* world
      yield* it.sessions("s1")
      const drifts = yield* it.start
      const pages = Array.from({ length: WATCHED_AT_MOST + 1 }, (_, n) => idOfNumber(n + 1))
      for (const page of pages) {
        yield* drifts.given({ page, snapshot: START, session: "s1" })
        yield* TestClock.adjust("1 millis")
      }
      assert.strictEqual(drifts.watched().size, WATCHED_AT_MOST)
      assert.deepStrictEqual(pages.filter(drifts.unwatched), [PAGE])
      yield* drifts.given({ page: PAGE, snapshot: START, session: "s1" })
      assert.deepStrictEqual(pages.filter(drifts.unwatched), [idOfNumber(2)])
    }).pipe(Effect.scoped),
  )

  it.effect("keeps nothing of a page I have not shown, nor once no session is left", () =>
    Effect.gen(function* () {
      const it = yield* world
      yield* it.sessions("s1", "s2")
      const drifts = yield* it.start
      it.shown.delete(PAGE)
      yield* drifts.given({ page: PAGE, snapshot: START, session: "s1" })
      assert.strictEqual(it.files.held.size, 0)

      it.shown.add(PAGE)
      yield* drifts.given({ page: PAGE, snapshot: START, session: "s1" })
      yield* drifts.given({ page: PAGE, snapshot: START, session: "s2" })
      yield* drifts.seen(PAGE, EDITED)
      yield* it.sessions("s1")
      assert.isTrue(it.files.held.has(readsFile(PAGE)))
      assert.deepStrictEqual(drifts.of(PAGE)?.sessions, ["s1"])
      yield* it.sessions()
      assert.strictEqual(it.files.held.size, 0)
      assert.isNull(drifts.of(PAGE))
      assert.strictEqual(drifts.watched().size, 0)
    }).pipe(Effect.scoped),
  )

  it.effect("concerns the session of the run the text was given to, once I launched it", () =>
    Effect.gen(function* () {
      const it = yield* world
      const drifts = yield* it.start
      // A launch dialog reads it: Claude has not, so nothing is told.
      yield* drifts.given({ page: PAGE, snapshot: START, session: null })
      assert.strictEqual(drifts.watched().size, 0)
      yield* drifts.seen(PAGE, EDITED)
      assert.lengthOf(it.events, 0)

      yield* it.move({ working: new Set([PAGE]) })
      assert.isTrue(drifts.watched().has(PAGE))
      const opened = { id: "s1", createdAt: 1_800_000_000_001 }
      const before = { id: "old", createdAt: 1 }
      yield* it.move({ underWay: new Set(["s1", "old"]), ofRuns: [opened, before] })
      yield* drifts.seen(PAGE, EDITED)
      assert.deepStrictEqual(drifts.of(PAGE)?.sessions, ["s1"])
      assert.lengthOf(it.events, 1)
    }).pipe(Effect.scoped),
  )

  it.effect("forgets a text read in a dialog I never launched from", () =>
    Effect.gen(function* () {
      const it = yield* world
      const drifts = yield* it.start
      yield* drifts.given({ page: PAGE, snapshot: START, session: null })
      yield* TestClock.adjust(HOUR / 2)
      assert.isTrue(it.files.held.has(readsFile(PAGE)))
      yield* TestClock.adjust(HOUR)
      assert.strictEqual(it.files.held.size, 0)
    }).pipe(Effect.scoped),
  )

  it.effect("outlives a restart, and is not told again", () =>
    Effect.gen(function* () {
      const it = yield* world
      yield* it.sessions("s1")
      yield* Effect.scoped(
        Effect.gen(function* () {
          const drifts = yield* it.start
          yield* drifts.given({ page: PAGE, snapshot: START, session: "s1" })
          yield* drifts.seen(PAGE, EDITED)
        }),
      )
      const drifts = yield* it.start
      assert.include(drifts.of(PAGE)?.patch ?? "", "-Two.\n+2.")
      yield* drifts.seen(PAGE, EDITED)
      assert.lengthOf(it.events, 1)
      yield* drifts.dismiss(PAGE)
      yield* drifts.seen(PAGE, EDITED)
      assert.isNull(drifts.of(PAGE))
    }).pipe(Effect.scoped),
  )
})

// ——— In the app ———

const PROJECT = fileURLToPath(new URL("../../../examples/notion", import.meta.url))
const TASK = taskId(31)
/** A row the view of the board leaves out. */
const ELSEWHERE = taskId(37)

const detailWhen = (when: (page: PageDetail) => boolean) =>
  Effect.gen(function* () {
    const notion = yield* pluginClient(NotionPlugin)
    return yield* until(notion.WatchPage({ id: TASK }), when, "80 seconds")
  })

const driftedNow = Effect.gen(function* () {
  const notion = yield* pluginClient(NotionPlugin)
  const state = yield* until(notion.WatchNotion(), (state: NotionState) => state._tag === "Ready")
  return state._tag === "Ready" ? state.drifted : []
})

/** What the plugin recorded and told so far. */
const news = Effect.gen(function* () {
  const core = yield* coreClient
  const view = yield* core
    .WatchEvents({ filter: { owner: "notion", limit: 100 } })
    .pipe(Stream.runHead, Effect.map(Option.getOrThrow))
  const all = yield* core.WatchNotifications().pipe(Stream.runHead, Effect.map(Option.getOrThrow))
  const events: ReadonlyArray<DaiveEvent> = view.events
  return { events, notices: all.filter((one) => one.source === "notion") }
})

/** Launches the core's isolated session on `TASK-31`: it plays `reads-and-waits`. */
const startOnTask = Effect.gen(function* () {
  const core = yield* coreClient
  const key = "session:isolated"
  const snapshot = yield* until(core.WatchCatalog(), (it: CatalogSnapshot) =>
    it.launchables.some((one) => subjectKey(one.subject) === key),
  )
  const launchable = snapshot.launchables.find((one) => subjectKey(one.subject) === key)
  if (launchable === undefined) return yield* Effect.die("A session is not launchable")
  const found = yield* until(
    core.WatchTargets({ refs: [{ kind: PAGE_KIND, id: TASK }] }),
    (all: ReadonlyArray<TargetLookup>) => all.every((one) => one._tag === "Found"),
  )
  const { request, needs } = plan({
    launchable,
    targets: found.flatMap((one) => (one._tag === "Found" ? [one.snapshot] : [])),
    kinds: snapshot.targetKinds,
    workspaces: yield* until(core.WatchWorkspaces(), (all) => all.length > 0),
    reads: {},
    choices: { inputs: {}, workspace: null },
  })
  if (request === null) return yield* Effect.die(JSON.stringify(needs))
  const { run } = yield* core.Launch({ request })
  const sessions = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
    all.some((one) => one.run === run.id),
  )
  return sessions.find((one) => one.run === run.id)?.id ?? ""
})

/** Everything the session `id` held up to the first entry that says `words`. */
const saidUpTo = (id: string, words: string) =>
  Effect.gen(function* () {
    const entries: ReadonlyArray<SessionEntry> = yield* (yield* coreClient)
      .WatchSession({ id })
      .pipe(
        Stream.takeUntil(({ event }) => JSON.stringify(event).includes(words)),
        Stream.runCollect,
        Effect.timeout("30 seconds"),
      )
    return JSON.stringify(entries)
  })

describe("changed since Claude read it, in the app", () => {
  it.live("a page edited while a session works on it is told once, and again after Dismiss", () =>
    Effect.gen(function* () {
      const sandbox = yield* sandboxClient
      const notion = yield* pluginClient(NotionPlugin)
      const session = yield* startOnTask
      yield* saidUpTo(session, "I am writing the export.")
      assert.deepStrictEqual((yield* news).events, [])

      yield* sandbox.Happen({ cue: "notion/page-edited" })
      const first = yield* detailWhen(({ drift }) => drift !== null)
      assert.deepStrictEqual(first.drift?.fields, ["text"])
      assert.deepStrictEqual(first.drift?.sessions, [session])
      assert.include(first.drift?.patch ?? "", `+${VISIBLE_COLUMNS}`)
      assert.deepStrictEqual(yield* driftedNow, [TASK])
      yield* until((yield* coreClient).WatchNotifications(), (all) =>
        all.some((one) => one.source === "notion"),
      )
      const told = yield* news
      assert.deepStrictEqual(
        told.events.map((one) => one.name),
        ["notion.page.changedUnderWork"],
      )
      assert.lengthOf(told.notices, 1)
      assert.strictEqual(told.notices[0]?.href, `/p/notion/page/${TASK}`)
      assert.include(JSON.stringify(told.notices), "TASK-31")
      assert.notInclude(JSON.stringify(told), "Export as CSV")
      assert.notInclude(JSON.stringify(told), VISIBLE_COLUMNS)

      // More of the same: the diff follows, nothing is told.
      yield* sandbox.Happen({ cue: "notion/page-edited", args: { text: "Skip archived rows." } })
      yield* detailWhen(({ drift }) => drift?.patch.includes("+Skip archived rows.") === true)
      assert.lengthOf((yield* news).events, 1)

      yield* notion.DismissDrift({ id: TASK })
      yield* detailWhen(({ drift }) => drift === null)
      assert.deepStrictEqual(yield* driftedNow, [])
      yield* sandbox.Happen({ cue: "notion/page-edited", args: { text: "And the empty ones." } })
      const second = yield* detailWhen(({ drift }) => drift !== null)
      assert.notInclude(second.drift?.patch ?? "", "+Skip archived rows.")
      yield* until((yield* coreClient).WatchNotifications(), (all) =>
        all.some((one) => one.source === "notion" && one.id !== told.notices[0]?.id),
      )
      assert.lengthOf((yield* news).events, 2)
    }).pipe(Effect.provide(SandboxTestApp({ project: PROJECT, seed: "ready" })), Effect.scoped),
  )

  it.live("a database followed twice, by other properties, moves no status by itself", () =>
    Effect.gen(function* () {
      const { notion, core } = yield* connected(false)
      const [board] = seededFollows(null)
      if (board?.what._tag !== "Database") return yield* Effect.die("no board")
      // `ELSEWHERE` is a row of this one alone, which has no status.
      yield* notion.SaveFollow({
        ...board,
        id: null,
        name: "All tasks",
        what: { ...board.what, view: null, use: { ...board.what.use, status: null } },
      })
      yield* until(
        core.WatchTargets({ refs: [{ kind: PAGE_KIND, id: ELSEWHERE }] }),
        ([one]: ReadonlyArray<TargetLookup>) => one?._tag === "Found",
      )
      const { id } = yield* (yield* HeldSessions).create({
        grant: ME_GRANT,
        cwd: PLUGIN,
        permissionMode: "auto",
      })
      yield* core.SendToSession({ id, text: `call notion_read_page {"page":"${ELSEWHERE}"}` })
      yield* saidUpTo(id, "TurnFinished")
      yield* notion.OpenPage({ id: ELSEWHERE })
      const detail = yield* until(notion.WatchPage({ id: ELSEWHERE }), ({ text }) => text !== null)
      assert.isNull(detail.page.status)
      assert.isNull(detail.drift)
      assert.deepStrictEqual((yield* news).events, [])
    }).pipe(Effect.provide(app), Effect.scoped),
  )

  it.live("a status moved before the first read of the page is what Claude is given", () =>
    Effect.gen(function* () {
      const { fake, core, notion } = yield* connected(false)
      const { id } = yield* (yield* HeldSessions).create({
        grant: ME_GRANT,
        cwd: PLUGIN,
        permissionMode: "auto",
      })
      // The list was read before: its row still has the status of then.
      yield* fake.change((held, now) => statusMoved(held, now, { status: "In review" }))
      yield* core.SendToSession({ id, text: `call notion_read_page {"page":"TASK-31"}` })
      assert.include(yield* saidUpTo(id, "TurnFinished"), "In review")
      yield* notion.OpenPage({ id: TASK })
      const { page, drift } = yield* detailWhen(({ text }) => text !== null)
      assert.strictEqual(page.status, "In review")
      assert.isNull(drift)
      assert.deepStrictEqual((yield* news).events, [])
    }).pipe(Effect.provide(app), Effect.scoped),
  )

  it.live("what Claude writes is no change, what a colleague adds beside it is", () =>
    Effect.gen(function* () {
      const { fake, core, notion } = yield* connected(true)
      const { id } = yield* (yield* HeldSessions).create({
        grant: ME_GRANT,
        cwd: PLUGIN,
        permissionMode: "auto",
        tools: ["notion_add_to_page"],
      })
      yield* core.SendToSession({ id, text: `call notion_read_page {"page":"TASK-31"}` })
      yield* saidUpTo(id, "TurnFinished")
      const added = "- **Visible** columns only."
      const args = JSON.stringify({ target: "TASK-31", text: added, after: "Decisions" })
      yield* core.SendToSession({ id, text: `call notion_add_to_page ${args}` })
      const asking = yield* until(core.WatchSessions(), (all: ReadonlyArray<Session>) =>
        all.some((one) => one.id === id && one.pending.length > 0),
      )
      const request = asking.find((one) => one.id === id)?.pending[0]?.id ?? ""
      yield* core.AnswerPermission({
        id,
        requestId: request,
        decision: new Allow({ always: false }),
      })
      const after = yield* detailWhen(
        ({ text }) => text?.markdown.includes("columns only") === true,
      )
      assert.lengthOf(fake.writes, 1)
      assert.isNull(after.drift)
      // Read once more: still its own.
      yield* notion.OpenPage({ id: TASK })
      assert.isNull((yield* detailWhen(({ text }) => text !== null)).drift)
      assert.deepStrictEqual((yield* news).events, [])

      yield* fake.change((held, now) => pageEdited(held, now))
      yield* notion.OpenPage({ id: TASK })
      const { drift } = yield* detailWhen((page) => page.drift !== null)
      const changed = (drift?.patch ?? "").split("\n").filter((line) => /^[-+]/.test(line))
      assert.deepStrictEqual(changed, ["-Users export every column.", `+${VISIBLE_COLUMNS}`])
      assert.lengthOf((yield* news).events, 1)
    }).pipe(Effect.provide(app), Effect.scoped),
  )
})
