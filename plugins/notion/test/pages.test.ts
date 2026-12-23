import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  saveSecret,
  TestApp,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import { dataSourceId, type TargetLookup } from "@daive/sdk/contracts"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { pageEdited, unshared } from "../src/sandbox/cues.ts"
import { fakeId } from "../src/sandbox/state.ts"
import {
  BOARD_ROWS,
  EXPORT_RULES,
  FAKE_TOKEN,
  LOGIN_NEED,
  PASSKEY,
  plainPage,
  seededFollows,
  TASKS,
  taskId,
  VISIBLE_COLUMNS,
} from "../src/sandbox/world.ts"
import {
  NotionPlugin,
  type NotionReady,
  type NotionState,
  OPENED_AT_MOST,
  PAGE_KIND,
  type PageDetail,
} from "../src/shared/index.ts"
import { fakeNotion } from "./fakeNotion.ts"

/** The pages I open, read for real from the fake Notion: their text, their comments, when. */

// The real app, reading its fake Notion: slower than the default under load.
vi.setConfig({ testTimeout: 90_000 })

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))
const app = TestApp({ plugins: [PLUGIN] })

const TEXT = "GET /v1/pages/{id}/markdown"
const TASK = taskId(31)
/** Not in the view « Sprint board ». */
const QUEUE = taskId(37)

const readyWhen = (when: (state: NotionReady) => boolean) =>
  Effect.gen(function* () {
    const notion = yield* pluginClient(NotionPlugin)
    const state = yield* until(
      notion.WatchNotion(),
      (state: NotionState) => state._tag === "Ready" && when(state),
    )
    return state as NotionReady
  })

/** The plugin on the fake, nothing followed. */
const connected = Effect.gen(function* () {
  const fake = yield* fakeNotion
  const core = yield* coreClient
  yield* core.SetPluginSettings({ plugin: "notion", values: { url: fake.url } })
  yield* saveSecret({ owner: "notion", name: "token", value: FAKE_TOKEN })
  const notion = yield* pluginClient(NotionPlugin)
  yield* readyWhen(({ me }) => me !== null)
  return { fake, core, notion }
})

/** And « Sprint board » followed, once read. */
const onBoard = Effect.gen(function* () {
  const all = yield* connected
  const board = seededFollows(null)[0]
  if (board === undefined) return yield* Effect.die("The seed follows nothing.")
  const { id } = yield* all.notion.SaveFollow({ ...board, id: null })
  yield* readyWhen(({ followed }) => followed[0]?.rows === BOARD_ROWS && !followed[0].reading)
  return { ...all, follow: id }
})

const pageWhen = (id: string, when: (page: PageDetail) => boolean) =>
  Effect.gen(function* () {
    const notion = yield* pluginClient(NotionPlugin)
    return yield* until(notion.WatchPage({ id }), when)
  })

const isPublished = (id: string, published: boolean) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* until(
      core.WatchTargets({ refs: [{ kind: PAGE_KIND, id }] }),
      ([one]: ReadonlyArray<TargetLookup>) => one?._tag === (published ? "Found" : "Gone"),
    )
  })

describe("a page I open", () => {
  it.live("is read whole: what it says, its text, its open comments", () =>
    Effect.gen(function* () {
      const { notion } = yield* connected
      yield* notion.OpenPage({ id: TASK })
      const page = yield* pageWhen(TASK, ({ text }) => text !== null)
      assert.deepStrictEqual(
        [page.page.title, page.page.key, page.page.status, page.page.group],
        ["Export as CSV", null, null, null],
        "which property is its key or its status, only a follow says",
      )
      assert.strictEqual(page.database?.title, "Tasks")
      assert.include(page.text?.markdown ?? "", "Users export every column.")
      assert.deepStrictEqual(
        page.text?.comments.map(({ author, text }) => [author, text]),
        [
          ["Bob", "Does it include the archived rows?"],
          ["Ana", "No, only what the list shows."],
        ],
      )
      assert.strictEqual(page.shown?._tag, "Opened")
      assert.isNull(page.failure)
    }).pipe(Effect.provide(app)),
  )

  it.live("shows neither its sub-pages nor those it names", () =>
    Effect.gen(function* () {
      const { fake, notion } = yield* connected
      yield* notion.OpenPage({ id: LOGIN_NEED.id })
      yield* isPublished(LOGIN_NEED.id, true)
      yield* isPublished(PASSKEY.id, false)
      const missing = yield* Effect.flip(notion.WatchPage({ id: PASSKEY.id }).pipe(Stream.runHead))
      assert.strictEqual(textKeyOf(missing), "notion.state.notFound")
      assert.strictEqual(yield* fake.askedOf(TEXT), 1, "nothing else was read")
    }).pipe(Effect.provide(app)),
  )

  it.live("is refused, and not shown, when Notion has none I can see", () =>
    Effect.gen(function* () {
      const { fake, notion } = yield* connected
      yield* fake.change((world) => unshared(world, { page: EXPORT_RULES.id }))
      for (const id of [EXPORT_RULES.id, fakeId("page", 9_999)]) {
        const refused = yield* Effect.flip(notion.OpenPage({ id }))
        assert.strictEqual(textKeyOf(refused), "notion.state.notFound")
      }
      const { opened, failure } = yield* readyWhen(() => true)
      assert.deepStrictEqual(opened, [])
      assert.isNull(failure, "Notion answers for all the rest")
    }).pipe(Effect.provide(app)),
  )

  it.live("leaves the copy when I close it, one I follow stays", () =>
    Effect.gen(function* () {
      const { notion } = yield* onBoard
      for (const id of [TASK, QUEUE]) yield* notion.OpenPage({ id })
      yield* isPublished(QUEUE, true)
      for (const id of [TASK, QUEUE]) yield* notion.ClosePage({ id })
      yield* isPublished(QUEUE, false)
      yield* isPublished(TASK, true)
      const { shown } = yield* pageWhen(TASK, ({ shown }) => shown?._tag === "Followed")
      assert.strictEqual(shown?._tag, "Followed")
    }).pipe(Effect.provide(app)),
  )

  it.live("is listed as opened only while nothing I follow shows it", () =>
    Effect.gen(function* () {
      const { notion, follow } = yield* onBoard
      const ids = ({ opened }: NotionReady) => opened.map(({ id }) => id)
      for (const id of [TASK, QUEUE]) yield* notion.OpenPage({ id })
      assert.deepStrictEqual(ids(yield* readyWhen(({ opened }) => opened.length > 0)), [QUEUE])
      yield* notion.RemoveFollow({ id: follow })
      const after = yield* readyWhen(({ opened }) => opened.length === 2)
      assert.deepStrictEqual(ids(after).toSorted(), [TASK, QUEUE].toSorted())
    }).pipe(Effect.provide(app)),
  )

  it.live("is read no more for a space once it is shown no more", () =>
    Effect.gen(function* () {
      const { fake, core, notion } = yield* onBoard
      const [board] = seededFollows(null)
      if (board?.what._tag !== "Database") return yield* Effect.die("no board")
      const all = yield* notion.SaveFollow({
        ...board,
        id: null,
        name: "All tasks",
        what: { ...board.what, view: null },
      })
      yield* isPublished(QUEUE, true)
      yield* core.CreateSpace({
        draft: {
          name: "Queue",
          note: "",
          follows: [{ _tag: "Target", ref: { kind: PAGE_KIND, id: QUEUE }, label: "TASK-37" }],
        },
        alone: [],
        message: "",
        from: null,
      })
      yield* notion.RemoveFollow({ id: all.id })
      yield* isPublished(QUEUE, false)
      yield* Effect.sleep("300 millis")
      const read = yield* until(core.WatchDataSources(), (sources) => sources.length > 0)
      assert.notInclude(
        read.map(({ id }) => id),
        dataSourceId("notion", "opened", QUEUE),
      )
      assert.strictEqual(yield* fake.askedOf(TEXT), 0)
    }).pipe(Effect.provide(app)),
  )

  it.live("shows its status and its properties as what I follow of its database", () =>
    Effect.gen(function* () {
      const { notion } = yield* onBoard
      yield* notion.OpenPage({ id: QUEUE })
      const { page } = yield* pageWhen(QUEUE, ({ text }) => text !== null)
      assert.deepStrictEqual(
        [page.status, page.group, page.person],
        ["In progress", "doing", "Bob"],
      )
      assert.notProperty(page.properties, TASKS.estimate, "only what the follow reads")
    }).pipe(Effect.provide(app)),
  )

  it.live("is read again when I open it, and when I ask", () =>
    Effect.gen(function* () {
      const { fake, core, notion } = yield* connected
      yield* notion.OpenPage({ id: TASK })
      yield* fake.change((world, now) => pageEdited(world, now))
      yield* notion.OpenPage({ id: TASK })
      yield* pageWhen(TASK, ({ text }) => text?.markdown.includes(VISIBLE_COLUMNS) === true)
      yield* fake.change((world, now) => pageEdited(world, now, { text: "One more line." }))
      yield* core.RefreshDataSource({ id: dataSourceId("notion", "opened", TASK) })
      yield* pageWhen(TASK, ({ text }) => text?.markdown.includes("One more line.") === true)
    }).pipe(Effect.provide(app)),
  )

  it.live("opens from the copy offline, and is refused when it was never read", () =>
    Effect.gen(function* () {
      const { fake, notion } = yield* onBoard
      yield* fake.change((world) => ({ ...world, down: true }))
      // Its row was read with the board, its text never was.
      yield* notion.OpenPage({ id: TASK })
      const page = yield* pageWhen(TASK, ({ failure }) => failure !== null)
      assert.deepStrictEqual(
        [page.page.title, page.text, page.failure?.kind],
        ["Export as CSV", null, "unreachable"],
      )
      const refused = yield* Effect.flip(notion.OpenPage({ id: LOGIN_NEED.id }))
      assert.strictEqual(textKeyOf(refused), "notion.state.offlineNever")
      const { opened } = yield* readyWhen(() => true)
      assert.deepStrictEqual(opened, [], "the first is shown by the board, the second not at all")
    }).pipe(Effect.provide(app)),
  )

  it.live("keeps its last copy once I can no longer see it, and says so", () =>
    Effect.gen(function* () {
      const { fake, core, notion } = yield* connected
      yield* notion.OpenPage({ id: EXPORT_RULES.id })
      yield* fake.change((world) => unshared(world, { page: EXPORT_RULES.id }))
      yield* core.RefreshDataSource({ id: dataSourceId("notion", "opened", EXPORT_RULES.id) })
      const page = yield* pageWhen(EXPORT_RULES.id, ({ failure }) => failure !== null)
      assert.strictEqual(page.failure?.kind, "missing")
      assert.strictEqual(textKeyOf(page.failure?.message), "notion.state.notFound")
      assert.include(page.text?.markdown ?? "", "A comma between two values.")
    }).pipe(Effect.provide(app)),
  )
})

describe("the pages read one by one", () => {
  it.live(`are the ${OPENED_AT_MOST} opened last, no more`, () =>
    Effect.gen(function* () {
      const { fake, core, notion } = yield* connected
      const ids = Array.from({ length: OPENED_AT_MOST + 2 }, (_, n) => fakeId("page", 5_000 + n))
      yield* fake.change((world, now) => ({
        ...world,
        pages: [
          ...world.pages,
          ...ids.map((id, n) =>
            plainPage({ id, title: `Page ${n}`, markdown: "", editedAt: now - n * 1000 }),
          ),
        ],
      }))
      for (const id of ids) yield* notion.OpenPage({ id })
      const last = dataSourceId("notion", "opened", ids.at(-1) ?? "")
      const all = yield* until(core.WatchDataSources(), (all) => all.some(({ id }) => id === last))
      const read = all.map(({ id }) => id)
      assert.strictEqual(read.length, OPENED_AT_MOST)
      for (const id of ids.slice(0, 2)) {
        assert.notInclude(read, dataSourceId("notion", "opened", id))
      }
      const { opened } = yield* readyWhen(({ opened }) => opened.length === ids.length)
      assert.strictEqual(opened[0]?.id, ids.at(-1))
    }).pipe(Effect.provide(app)),
  )
})
