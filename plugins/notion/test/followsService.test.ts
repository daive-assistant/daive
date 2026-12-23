import { literal, type Refused, RemoteFailed, type Text } from "@daive/sdk/contracts"
import { type Connection, PluginFiles, RemoteError, remoteErrorOfStatus } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { NotionMessages as M } from "../src/messages.ts"
import type { NotionApi, NotionConnection } from "../src/server/adapters/rest.ts"
import { FOLLOWS_FILE, itemsWith, makeFollows } from "../src/server/application/follows.ts"
import { guessShow, guessUse } from "../src/server/domain/guess.ts"
import {
  addressOf,
  compactId,
  type DatabaseInfo,
  type Follow,
  type FollowInput,
  OPENED_AT_MOST,
} from "../src/shared/index.ts"
import { idOfNumber, memoryFiles } from "./fixtures/memoryFiles.ts"

const [DATABASE, TASKS, IDEAS, SPRINT, PAY_VIEW, LOGIN] = [1, 2, 3, 4, 5, 6].map(idOfNumber) as [
  string,
  string,
  string,
  string,
  string,
  string,
]
const PAY = idOfNumber(9)

const sourceOf = (id: string, title: string): DatabaseInfo => ({
  id,
  database: DATABASE,
  title,
  url: addressOf(DATABASE),
  properties: [
    { id: "st", name: "Status", type: "status", options: [] },
    { id: "who", name: "Assignee", type: "people", options: [] },
    { id: "prio", name: "Priority", type: "select", options: [] },
  ],
})
const viewOf = (id: string, database: string, source: string) => ({
  id,
  name: "Sprint board",
  database,
  source,
  filter: null,
  quickFilters: {},
})

/** A Notion that holds one database of two sources, one page, and counts what it is asked. */
const world = (change: Partial<NotionApi> = {}) =>
  Effect.gen(function* () {
    const asked: Array<string> = []
    const given =
      <A>(name: string, all: Readonly<Record<string, A>>, otherwise = 404) =>
      (_connection: NotionConnection, id: string): Effect.Effect<A, RemoteError> =>
        Effect.suspend(() => {
          asked.push(name)
          const found = all[id]
          return found === undefined
            ? Effect.fail(remoteErrorOfStatus(otherwise))
            : Effect.succeed(found)
        })
    const pages = Object.fromEntries(
      [LOGIN, ...Array.from({ length: 60 }, (_, n) => idOfNumber(100 + n))].map((id) => [
        id,
        {
          id,
          title: "Login need",
          url: addressOf(id),
          icon: null,
          source: null,
          editedAt: "",
          locked: false,
          properties: {},
        },
      ]),
    )
    const api = {
      database: given("database", {
        [DATABASE]: {
          id: DATABASE,
          title: "Tasks",
          url: addressOf(DATABASE),
          sources: [
            { id: TASKS, title: "Tasks" },
            { id: IDEAS, title: "Ideas" },
          ],
        },
      }),
      source: given("source", {
        [TASKS]: sourceOf(TASKS, "Tasks"),
        [IDEAS]: sourceOf(IDEAS, "Ideas"),
      }),
      view: given("view", {
        [SPRINT]: viewOf(SPRINT, DATABASE, TASKS),
        [PAY_VIEW]: viewOf(PAY_VIEW, PAY, PAY),
      }),
      views: () => Effect.succeed([{ id: SPRINT, name: "Sprint board" }]),
      rows: () => Effect.succeed({ rows: [pages[LOGIN], pages[LOGIN]], next: "more" }),
      page: given("page", pages, 400),
      ...change,
    } as unknown as NotionApi
    const connection = {
      current: Effect.succeed({ url: "http://127.0.0.1:9", token: { name: "token" } }),
      failedOf: (error: RemoteError, missing?: Text) =>
        new RemoteFailed({
          message: error.reason === "missing" && missing ? missing : literal(error.reason),
          reason: "failed",
        }),
    } as unknown as Connection<NotionConnection>
    const files = memoryFiles()
    const start = makeFollows({ api, connection }).pipe(
      Effect.provideService(PluginFiles, files.service),
      Effect.provide(FileSystem.layerNoop({})),
    )
    return { asked, files, start, follows: yield* start }
  })

const refusalOf = <A>(effect: Effect.Effect<A, Refused>) =>
  Effect.map(Effect.flip(effect), ({ message }) => message)

const database = (change: Partial<FollowInput> = {}, notes = false): FollowInput => ({
  id: null,
  name: "Sprint board",
  what: {
    _tag: "Database",
    source: TASKS,
    view: SPRINT,
    use: { status: "st", person: "who", due: null, key: null },
    show: ["prio"],
    notes,
  },
  workspace: null,
  outside: false,
  ...change,
})
const page = (id: string): FollowInput => ({
  id: null,
  name: "Login need",
  what: { _tag: "Page", page: id },
  workspace: null,
  outside: false,
})
/** A database of the same Notion, through another of its sources. */
const ideas = (notes = false): FollowInput => {
  const input = database({ name: "Ideas" }, notes)
  return { ...input, what: { ...input.what, source: IDEAS, view: null } as FollowInput["what"] }
}

const VIEW_ADDRESS = `${addressOf(DATABASE)}?v=${compactId(SPRINT)}`

describe("looking at an address", () => {
  it.effect("gives the database through the view it names, and follows nothing", () =>
    Effect.gen(function* () {
      const { follows } = yield* world()
      const source = sourceOf(TASKS, "Tasks")
      const use = guessUse(source.properties)
      assert.deepStrictEqual(yield* follows.look({ address: VIEW_ADDRESS }), {
        _tag: "Database",
        title: "Tasks",
        sources: [
          { id: TASKS, title: "Tasks" },
          { id: IDEAS, title: "Ideas" },
        ],
        source,
        views: [{ id: SPRINT, name: "Sprint board" }],
        view: SPRINT,
        filter: "none",
        rows: { count: 2, more: true },
        use,
        show: guessShow(source.properties, use),
      })
      assert.deepStrictEqual(follows.all(), [])
    }),
  )

  it.effect("looks at the source or the view I pick instead", () =>
    Effect.gen(function* () {
      const { follows } = yield* world()
      const lookedAt = (input: { source?: string; view?: string | null }) =>
        Effect.map(follows.look({ address: VIEW_ADDRESS, ...input }), (looked) =>
          looked._tag === "Database" ? [looked.source.id, looked.view] : [],
        )
      assert.deepStrictEqual(yield* lookedAt({ source: IDEAS }), [IDEAS, null])
      assert.deepStrictEqual(yield* lookedAt({ source: TASKS }), [TASKS, SPRINT])
      assert.deepStrictEqual(yield* lookedAt({ view: null }), [TASKS, null])
    }),
  )

  it.effect("gives a page when it is no database", () =>
    Effect.gen(function* () {
      const { follows } = yield* world()
      assert.deepStrictEqual(yield* follows.look({ address: addressOf(LOGIN) }), {
        _tag: "Page",
        page: LOGIN,
        title: "Login need",
        icon: null,
      })
    }),
  )

  it.effect("says why it cannot", () =>
    Effect.gen(function* () {
      const { follows, asked } = yield* world()
      const address = yield* refusalOf(follows.look({ address: "https://example.com/x" }))
      assert.deepStrictEqual(address, M.text("follow.refused.address"))
      assert.deepStrictEqual(asked, [])

      const nothing = yield* refusalOf(follows.look({ address: addressOf(PAY) }))
      assert.deepStrictEqual(nothing, M.text("follow.refused.notFound"))

      // The view of a database the address does not show: I would follow what I did not see.
      const mixed = `${addressOf(DATABASE)}?v=${compactId(PAY_VIEW)}`
      assert.deepStrictEqual(
        yield* refusalOf(follows.look({ address: mixed })),
        M.text("follow.refused.notFound"),
      )
    }),
  )

  it.effect("does not take a Notion that is away for a page that does not exist", () =>
    Effect.gen(function* () {
      const { follows, asked } = yield* world({
        database: () =>
          Effect.fail(new RemoteError({ reason: "unreachable", status: null, code: null })),
      })
      assert.deepStrictEqual(
        yield* refusalOf(follows.look({ address: addressOf(LOGIN) })),
        literal("unreachable"),
      )
      assert.deepStrictEqual(asked, [])
    }),
  )
})

describe("what I follow", () => {
  it.effect("is kept, and found again after a restart", () =>
    Effect.gen(function* () {
      const { follows, start } = yield* world()
      const board = yield* follows.save(database({ name: " Sprint board " }))
      const login = yield* follows.save(page(LOGIN))
      assert.strictEqual(board.name, "Sprint board")
      assert.deepStrictEqual(follows.all(), [board, login])
      yield* follows.setAccount("w/u")

      const again = yield* start
      assert.deepStrictEqual(again.all(), [board, login])
      assert.strictEqual(again.account(), "w/u")

      yield* again.remove(board.id)
      assert.deepStrictEqual(again.all(), [login])
      assert.deepStrictEqual(
        yield* refusalOf(again.remove(board.id)),
        M.text("follow.refused.missing"),
      )
    }),
  )

  it.effect("has my notes in one database at most, the last I gave them to", () =>
    Effect.gen(function* () {
      const { follows } = yield* world()
      const board = yield* follows.save(database({}, true))
      assert.strictEqual(follows.notes()?.id, board.id)
      const other = yield* follows.save(ideas(true))
      assert.strictEqual(follows.notes()?.id, other.id)
      assert.deepStrictEqual(
        follows.all().map(({ what }) => what._tag === "Database" && what.notes),
        [false, true],
      )
    }),
  )

  it.effect("changes without asking Notion when what is read stays the same", () =>
    Effect.gen(function* () {
      const { follows, asked } = yield* world()
      const board = yield* follows.save(database())
      const before = asked.length
      const renamed = yield* follows.save({ ...board, name: "Board", outside: true })
      assert.strictEqual(asked.length, before)
      assert.deepStrictEqual(follows.all(), [renamed])
      assert.strictEqual(renamed.id, board.id)
    }),
  )

  it.effect("says that a part only of its view's filter is carried, as I was told, no more", () =>
    Effect.gen(function* () {
      const and = [{ property: "prio", select: { is_empty: true } }]
      const deep = { or: [{ or: [{ and }] }, ...and] }
      const views = { filter: null as unknown }
      const { follows } = yield* world({
        view: () => Effect.sync(() => ({ ...viewOf(SPRINT, DATABASE, TASKS), ...views })),
      })
      const partly = ({ what }: Follow) => what._tag === "Database" && what.partly === true
      const input = database()
      // The web may not say it for me.
      const forged = { ...input, what: { ...input.what, partly: true } as Follow["what"] }
      const board = yield* follows.save(forged)
      assert.isFalse(partly(board))

      views.filter = deep
      assert.isFalse(partly(yield* follows.save({ ...board, name: "Board" })))
      yield* follows.look({ address: VIEW_ADDRESS })
      const told = yield* follows.save(board)
      assert.isTrue(partly(told))
      assert.isTrue(partly(yield* follows.save({ ...told, name: "Board" })))
      yield* follows.remove(told.id)
      assert.isTrue(partly(yield* follows.save(input)))
    }),
  )

  it.effect("is only what Notion has: its properties, its view, its page", () =>
    Effect.gen(function* () {
      const { follows, files } = yield* world()
      const input = database()
      const changed = (what: object) =>
        refusalOf(follows.save({ ...input, what: { ...input.what, ...what } as Follow["what"] }))
      const property = M.text("follow.refused.property")
      const notFound = M.text("follow.refused.notFound")
      assert.deepStrictEqual(yield* changed({ show: ["gone"] }), property)
      assert.deepStrictEqual(
        yield* changed({ use: { status: "gone", person: null, due: null, key: null } }),
        property,
      )
      assert.deepStrictEqual(yield* changed({ view: PAY_VIEW }), notFound)
      assert.deepStrictEqual(yield* changed({ source: "../users" }), notFound)
      assert.deepStrictEqual(yield* refusalOf(follows.save(page(PAY))), notFound)
      assert.isFalse(files.held.has(FOLLOWS_FILE))
    }),
  )

  it.effect("has a name, is there once, and is known when I change it", () =>
    Effect.gen(function* () {
      const { follows, asked } = yield* world()
      yield* follows.save(database())
      const before = asked.length
      assert.deepStrictEqual(
        yield* refusalOf(follows.save(page(LOGIN)).pipe(Effect.andThen(follows.save(database())))),
        M.text("follow.refused.twice", { name: "Sprint board" }),
      )
      assert.deepStrictEqual(
        yield* refusalOf(follows.save(database({ name: "  " }))),
        M.text("follow.refused.name"),
      )
      assert.deepStrictEqual(
        yield* refusalOf(follows.save(database({ id: "gone" }))),
        M.text("follow.refused.missing"),
      )
      // Only the page was asked for: the rest is refused before Notion is.
      assert.strictEqual(asked.length, before + 1)
    }),
  )

  it.effect("is at most as many pages alone as Daive reads one by one", () =>
    Effect.gen(function* () {
      const { follows } = yield* world()
      for (let n = 0; n < OPENED_AT_MOST; n++) yield* follows.save(page(idOfNumber(100 + n)))
      assert.deepStrictEqual(
        yield* refusalOf(follows.save(page(LOGIN))),
        M.text("follow.refused.tooMany", { max: OPENED_AT_MOST }),
      )
      yield* follows.save(database())
    }),
  )

  it("keeps its place when it changes", () => {
    const [a, b] = ["a", "b"].map((id): Follow => ({ ...page(LOGIN), id })) as [Follow, Follow]
    assert.deepStrictEqual(itemsWith([a, b], { ...a, name: "A" }), [{ ...a, name: "A" }, b])
  })
})
