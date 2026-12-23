import { fileURLToPath } from "node:url"
import {
  coreClient,
  pluginClient,
  saveSecret,
  TestApp,
  textKeyOf,
  until,
} from "@daive/sandbox/testing"
import { type DataSourceStatus, dataSourceId } from "@daive/sdk/contracts"
import { NodeServices } from "@effect/platform-node"
import { assert, describe, it, vi } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import {
  limited,
  many,
  propertyRemoved,
  propertyRenamed,
  rowTrashed,
  statusMoved,
  TRASHED_PAGE,
  unshared,
} from "../src/sandbox/cues.ts"
import {
  ANA,
  BOARD_ADDRESS,
  BOARD_ROWS,
  FAKE_CONNECTION_TOKEN,
  FAKE_TOKEN,
  seededFollows,
  TASKS,
  taskId,
} from "../src/sandbox/world.ts"
import {
  type FollowState,
  NotionPlugin,
  type NotionReady,
  type NotionState,
  PAGES_AT_MOST,
  type PagesPage,
  ROWS_AT_MOST,
} from "../src/shared/index.ts"
import { fakeNotion } from "./fakeNotion.ts"

/** What I follow, read for real from the fake Notion and kept in the store. */

// The real app, reading its fake Notion: slower than the default under load.
vi.setConfig({ testTimeout: 90_000 })

const PLUGIN = fileURLToPath(new URL("..", import.meta.url))

const QUERY = "POST /v1/data_sources/{id}/query"
const SHAPE = "GET /v1/data_sources/{id}"

type Fake = Effect.Success<typeof fakeNotion>

/** The plugin pointed at `url`, its token in the vault (in memory: set again on each start). */
const connect = (url: string, token = FAKE_TOKEN) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* core.SetPluginSettings({ plugin: "notion", values: { url } })
    yield* saveSecret({ owner: "notion", name: "token", value: token })
  })

const readyWhen = (when: (state: NotionReady) => boolean) =>
  Effect.gen(function* () {
    const notion = yield* pluginClient(NotionPlugin)
    const state = yield* until(
      notion.WatchNotion(),
      (state: NotionState) => state._tag === "Ready" && when(state),
    )
    return state as NotionReady
  })

/** The first thing I follow, once `when` accepts it. */
const followedWhen = (when: (state: FollowState) => boolean) =>
  Effect.map(
    readyWhen(({ followed }) => followed[0] !== undefined && when(followed[0])),
    ({ followed }) => followed[0] as FollowState,
  )

const followBoard = Effect.gen(function* () {
  const notion = yield* pluginClient(NotionPlugin)
  const board = seededFollows(null)[0]
  if (board === undefined) return yield* Effect.die("The seed follows nothing.")
  return yield* notion.SaveFollow({ ...board, id: null })
})

const pagesWhen = (follow: string, when: (page: PagesPage) => boolean, filter = "") =>
  Effect.gen(function* () {
    const notion = yield* pluginClient(NotionPlugin)
    return yield* until(notion.WatchPages({ follow, filter }), when)
  })

/** What « Read now » does, for the followed database `follow`: answers once it is read. */
const readNow = (follow: string) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    yield* core.RefreshDataSource({ id: dataSourceId("notion", "followed", follow) })
  })

/** Reads what is due, as after the vault opened: « Test connection ». */
const readChanges = (fake: Fake) =>
  Effect.gen(function* () {
    const core = yield* coreClient
    const before = yield* fake.askedOf(QUERY)
    yield* core.CheckPluginSettings({ plugin: "notion" })
    yield* Effect.gen(function* () {
      while ((yield* fake.askedOf(QUERY)) === before) yield* Effect.sleep("20 millis")
    }).pipe(Effect.timeout("20 seconds"))
  })

/** A home kept across the two apps of a test: a restart. */
const home = FileSystem.FileSystem.pipe(
  Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "daive-notion-test-" })),
  Effect.provide(NodeServices.layer),
  Effect.orDie,
)

const app = TestApp({ plugins: [PLUGIN] })

/** « Sprint board » followed and read. */
const onBoard = Effect.gen(function* () {
  const fake = yield* fakeNotion
  yield* connect(fake.url)
  const follow = yield* followBoard
  yield* followedWhen(({ rows, reading }) => !reading && rows === BOARD_ROWS)
  return { fake, follow: follow.id }
})

describe("a followed database", () => {
  it.live("is the view I pasted: its rows, latest edit first, those over last", () =>
    Effect.gen(function* () {
      const fake = yield* fakeNotion
      yield* connect(fake.url)
      const notion = yield* pluginClient(NotionPlugin)
      const looked = yield* notion.LookAtAddress({ address: BOARD_ADDRESS })
      assert.strictEqual(looked._tag, "Database")
      if (looked._tag !== "Database") return
      const { id } = yield* notion.SaveFollow({
        id: null,
        name: "Sprint board",
        what: {
          _tag: "Database",
          source: looked.source.id,
          view: looked.view,
          use: looked.use,
          show: looked.show,
          notes: false,
        },
        workspace: null,
        outside: false,
      })
      const state = yield* followedWhen(({ rows }) => rows === BOARD_ROWS)
      assert.deepStrictEqual(
        { reading: state.reading, cut: state.cut, failure: state.failure, gone: state.gone },
        { reading: false, cut: false, failure: null, gone: [] },
      )
      assert.isNotNull(state.readAt)

      const list = yield* pagesWhen(id, ({ total }) => total === BOARD_ROWS)
      assert.deepStrictEqual(
        list.items.slice(0, 4).map(({ page }) => page.key),
        ["TASK-31", "TASK-33", "TASK-34", "TASK-40"],
      )
      assert.deepStrictEqual(
        list.items.map(({ page }) => page.group === "done"),
        [...Array(7).fill(false), ...Array(5).fill(true)],
      )
      assert.deepStrictEqual(list.counts, { todo: 3, doing: 4, done: 5, none: 0 })
      const [first] = list.items
      assert.deepStrictEqual(
        [first?.page.title, first?.page.status, first?.page.group, first?.page.person],
        ["Export as CSV", "In progress", "doing", "Ana"],
      )
      // The row the view leaves out is nowhere.
      assert.notInclude(
        list.items.map(({ page }) => page.id),
        taskId(37),
      )
    }).pipe(Effect.provide(app)),
  )

  it.live("is filtered by what I type, refused when that does not read", () =>
    Effect.gen(function* () {
      const { follow } = yield* onBoard
      const keys = ({ items }: PagesPage) => items.map(({ page }) => page.key)
      const others = yield* pagesWhen(
        follow,
        ({ total }) => total > 0,
        "status:doing AND NOT person:me",
      )
      assert.deepStrictEqual(keys(others), ["TASK-31", "TASK-33", "TASK-36"])
      assert.deepStrictEqual(others.counts, { todo: 0, doing: 3, done: 0, none: 0 })
      const all = yield* pagesWhen(follow, () => true, "csv")
      assert.deepStrictEqual(keys(all), ["TASK-31"])
      const unread = yield* Effect.flip(pagesWhen(follow, () => true, "status:("))
      assert.strictEqual(unread._tag, "Refused")
      const missing = yield* Effect.flip(pagesWhen("nothing", () => true))
      assert.strictEqual(textKeyOf(missing), "notion.list.missing")
    }).pipe(Effect.provide(app)),
  )

  it.live("asks Notion only what changed after a restart", () =>
    Effect.gen(function* () {
      const fake = yield* fakeNotion
      const folder = yield* home
      yield* Effect.gen(function* () {
        yield* connect(fake.url)
        yield* followBoard
        yield* followedWhen(({ rows }) => rows === BOARD_ROWS)
      }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN], home: folder })))

      const shapes = yield* fake.askedOf(SHAPE)
      const queries = yield* fake.askedOf(QUERY)
      yield* fake.change((world, now) => statusMoved(world, now, { page: "TASK-41" }))
      yield* Effect.gen(function* () {
        yield* connect(fake.url)
        const state = yield* readyWhen(({ me }) => me !== null)
        const follow = state.followed[0]?.follow.id ?? ""
        const list = yield* pagesWhen(follow, ({ items }) =>
          items.some(({ page }) => page.key === "TASK-41" && page.status === "Ready"),
        )
        assert.strictEqual(list.total, BOARD_ROWS)
      }).pipe(Effect.scoped, Effect.provide(TestApp({ plugins: [PLUGIN], home: folder })))
      assert.strictEqual(yield* fake.askedOf(SHAPE), shapes, "its shape is not read again")
      assert.isAtLeast(yield* fake.askedOf(QUERY), queries + 1)
    }),
  )

  it.live("loses a row thrown away at the next whole read, not before", () =>
    Effect.gen(function* () {
      const { fake, follow } = yield* onBoard
      yield* fake.change((world, now) => rowTrashed(world, now))
      yield* fake.change((world, now) => statusMoved(world, now, { page: "TASK-41" }))
      yield* readChanges(fake)
      const between = yield* pagesWhen(follow, ({ items }) =>
        items.some(({ page }) => page.key === "TASK-41" && page.status === "Ready"),
      )
      assert.include(
        between.items.map(({ page }) => page.key),
        TRASHED_PAGE,
      )
      yield* readNow(follow)
      const after = yield* pagesWhen(follow, ({ total }) => total === BOARD_ROWS - 1)
      assert.notInclude(
        after.items.map(({ page }) => page.key),
        TRASHED_PAGE,
      )
    }).pipe(Effect.provide(app)),
  )

  it.live("follows a property that is renamed, and says one that is gone", () =>
    Effect.gen(function* () {
      const { fake, follow } = yield* onBoard
      yield* fake.change(propertyRenamed)
      yield* readNow(follow)
      const renamed = yield* followedWhen(
        ({ database }) =>
          database?.properties.find(({ id }) => id === TASKS.status)?.name === "Progress",
      )
      assert.deepStrictEqual([renamed.gone, renamed.failure], [[], null])
      const list = yield* pagesWhen(follow, () => true)
      assert.strictEqual(list.items[0]?.page.status, "In progress")

      yield* fake.change(propertyRemoved)
      yield* readNow(follow)
      const gone = yield* followedWhen((one) => one.gone.length > 0)
      assert.deepStrictEqual(gone.gone, ["status"])
      assert.isNull(gone.failure)
      const without = yield* pagesWhen(follow, ({ counts }) => counts.none === BOARD_ROWS)
      assert.isNull(without.items[0]?.page.status)
    }).pipe(Effect.provide(app)),
  )

  it.live("takes a row that enters its view as it is now, though it was opened before", () =>
    Effect.gen(function* () {
      const { fake, follow } = yield* onBoard
      const notion = yield* pluginClient(NotionPlugin)
      yield* notion.OpenPage({ id: taskId(37) })
      yield* fake.change((world, now) => ({
        ...world,
        pages: world.pages.map((page) =>
          page.id === taskId(37)
            ? {
                ...page,
                title: "Queue, renamed",
                editedAt: now,
                properties: { ...page.properties, [TASKS.team]: ["Web"] },
              }
            : page,
        ),
      }))
      // The list alone: the page itself is not due.
      yield* readNow(follow)
      const list = yield* pagesWhen(follow, ({ items }) =>
        items.some(({ page }) => page.title === "Queue, renamed"),
      )
      assert.strictEqual(list.total, BOARD_ROWS + 1)
    }).pipe(Effect.provide(app)),
  )

  it.live("has the properties of now, though a page of its database was opened before", () =>
    Effect.gen(function* () {
      const fake = yield* fakeNotion
      yield* connect(fake.url)
      yield* readyWhen(({ me }) => me !== null)
      const notion = yield* pluginClient(NotionPlugin)
      // A row its view leaves out: only the shape of the database is held twice.
      yield* notion.OpenPage({ id: taskId(37) })
      yield* fake.change(propertyRenamed)
      yield* followBoard
      yield* followedWhen(
        ({ database }) =>
          database?.properties.find(({ id }) => id === TASKS.status)?.name === "Progress",
      )
    }).pipe(Effect.provide(app)),
  )

  it.live("stops when its view grows past what Daive carries, until I accept it", () =>
    Effect.gen(function* () {
      const { fake, follow } = yield* onBoard
      const notion = yield* pluginClient(NotionPlugin)
      const deep = {
        or: [
          { and: [{ property: "title", title: { contains: "x" } }] },
          { property: "title", title: { contains: "y" } },
        ],
      }
      yield* fake.change((world) => ({
        ...world,
        databases: world.databases.map((database) => ({
          ...database,
          views: database.views.map((view) =>
            view.id === TASKS.board
              ? { ...view, filter: { or: [deep, { property: "title", title: { contains: "z" } }] } }
              : view,
          ),
        })),
      }))
      yield* readNow(follow)
      const stopped = yield* followedWhen(({ failure }) => failure !== null)
      assert.strictEqual(textKeyOf(stopped.failure?.message), "notion.state.filterGrew")
      assert.strictEqual(stopped.rows, BOARD_ROWS)

      // What the dialog does: it looks at the view, says so, and I save.
      const looked = yield* notion.LookAtAddress({ address: BOARD_ADDRESS })
      assert.strictEqual(looked._tag === "Database" && looked.filter, "part")
      const { reading: _, ...state } = yield* followedWhen(() => true)
      yield* notion.SaveFollow(state.follow)
      const taken = yield* followedWhen(({ failure, reading }) => failure === null && !reading)
      assert.strictEqual(taken.follow.what._tag === "Database" && taken.follow.what.partly, true)
      yield* readNow(follow)
      yield* followedWhen(({ failure }) => failure === null)
    }).pipe(Effect.provide(app)),
  )

  it.live("keeps the 2,000 rows edited last, and says that there are more", () =>
    Effect.gen(function* () {
      const fake = yield* fakeNotion
      yield* fake.change((world, now) => many(world, now))
      yield* connect(fake.url)
      const { id } = yield* followBoard
      const state = yield* followedWhen(({ reading }) => !reading)
      assert.deepStrictEqual([state.rows, state.cut], [ROWS_AT_MOST, true])
      const list = yield* pagesWhen(id, ({ total }) => total === ROWS_AT_MOST)
      assert.strictEqual(list.items.length, PAGES_AT_MOST)
    }).pipe(Effect.provide(app)),
  )
})

describe("whose Notion it is", () => {
  it.live("reads everything again for another account, what I follow kept", () =>
    Effect.gen(function* () {
      const { fake, follow } = yield* onBoard
      const core = yield* coreClient
      const before = yield* readyWhen(({ me }) => me !== null)
      const readAt = before.followed[0]?.readAt ?? 0
      // Ana's token sees one row less.
      yield* fake.change((world, now) =>
        rowTrashed({ ...world, me: ANA.id }, now, { page: "TASK-41" }),
      )
      yield* core.CheckPluginSettings({ plugin: "notion" })
      const after = yield* readyWhen(
        ({ me, followed }) =>
          me?.id === ANA.id &&
          followed[0]?.rows === BOARD_ROWS - 1 &&
          (followed[0]?.readAt ?? 0) > readAt,
      )
      assert.strictEqual(after.followed[0]?.follow.id, follow)
      yield* pagesWhen(follow, ({ total }) => total === BOARD_ROWS - 1)
    }).pipe(Effect.provide(app)),
  )

  it.live("refuses the token of an internal connection, and one Notion refuses", () =>
    Effect.gen(function* () {
      const fake = yield* fakeNotion
      yield* connect(fake.url, FAKE_CONNECTION_TOKEN)
      yield* followBoard
      const connection = yield* readyWhen(({ failure }) => failure?.kind === "connection")
      assert.strictEqual(textKeyOf(connection.failure?.message), "notion.state.connectionToken")
      assert.isNull(connection.me)
      assert.strictEqual(yield* fake.askedOf(QUERY), 0, "nothing is read with it")

      yield* saveSecret({ owner: "notion", name: "token", value: "ntn_of_nobody" })
      const refused = yield* readyWhen(({ failure }) => failure?.kind === "refused")
      assert.strictEqual(textKeyOf(refused.failure?.message), "notion.state.refused")

      yield* saveSecret({ owner: "notion", name: "token", value: FAKE_TOKEN })
      const ready = yield* readyWhen(
        ({ failure, followed }) => failure === null && followed[0]?.rows === BOARD_ROWS,
      )
      assert.isNull(ready.followed[0]?.failure)
    }).pipe(Effect.provide(app)),
  )
})

describe("when Notion does not give it", () => {
  /** The status of the followed database, as the core says it. */
  const statusWhen = (follow: string, when: (status: DataSourceStatus) => boolean) =>
    Effect.gen(function* () {
      const core = yield* coreClient
      const id = dataSourceId("notion", "followed", follow)
      const all = yield* until(core.WatchDataSources(), (all) =>
        all.some((one) => one.id === id && when(one)),
      )
      return all.find((one) => one.id === id)
    })

  it.live("waits as long as Notion asks, the rows kept", () =>
    Effect.gen(function* () {
      const { fake, follow } = yield* onBoard
      const from = Date.now()
      yield* fake.change((world, now) => limited(world, now, { seconds: 2 }))
      yield* readNow(follow)
      yield* statusWhen(follow, ({ state }) => state === "limited")
      const { followed, failure } = yield* readyWhen(
        ({ followed }) =>
          followed[0]?.failure?.kind === "limited" && followed[0].failure.nextAt !== null,
      )
      assert.strictEqual(textKeyOf(followed[0]?.failure?.message), "notion.state.limited")
      assert.isAbove(followed[0]?.failure?.nextAt ?? 0, from)
      assert.strictEqual(followed[0]?.rows, BOARD_ROWS)
      assert.strictEqual(failure?.kind, "limited")

      yield* Effect.sleep("2 seconds")
      yield* readNow(follow)
      yield* readyWhen(({ followed, failure }) => failure === null && followed[0]?.failure === null)
    }).pipe(Effect.provide(app)),
  )

  it.live("shows the copy offline", () =>
    Effect.gen(function* () {
      const { fake, follow } = yield* onBoard
      yield* fake.change((world) => ({ ...world, down: true }))
      yield* readNow(follow)
      const { followed, failure } = yield* readyWhen(({ failure }) => failure !== null)
      assert.strictEqual(failure?.kind, "unreachable")
      assert.isNotNull(followed[0]?.readAt)
      const list = yield* pagesWhen(follow, () => true)
      assert.strictEqual(list.total, BOARD_ROWS)
    }).pipe(Effect.provide(app)),
  )

  it.live("says that one I can no longer see is gone, by its name, alone", () =>
    Effect.gen(function* () {
      const { fake, follow } = yield* onBoard
      yield* fake.change((world) => unshared(world))
      yield* readNow(follow)
      const state = yield* readyWhen(({ followed }) => followed[0]?.failure?.kind === "missing")
      assert.strictEqual(textKeyOf(state.followed[0]?.failure?.message), "notion.state.gone")
      assert.isNull(state.failure, "Notion answers for all the rest")
    }).pipe(Effect.provide(app)),
  )
})
