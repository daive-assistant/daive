import { RemoteFailed } from "@daive/sdk/contracts"
import {
  type Connection,
  PluginFiles,
  type RemoteError,
  type SecretHandle,
} from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, FileSystem } from "effect"
import { FetchHttpClient } from "effect/http"
import { NotionMessages as M } from "../src/messages.ts"
import { unansweredNext } from "../src/sandbox/cues.ts"
import {
  ANA,
  BOARD_ADDRESS,
  BOARD_ROWS,
  EVERY_COLUMN,
  FAKE_CONNECTION_TOKEN,
  FAKE_TOKEN,
  LOGIN_NEED,
  ME,
  NOTES,
  OTHER_ROWS,
  REQUESTS,
  TASKS,
  taskId,
  VISIBLE_COLUMNS,
} from "../src/sandbox/world.ts"
import { makeNotionApi, type NotionConnection } from "../src/server/adapters/rest.ts"
import { makeFollows } from "../src/server/application/follows.ts"
import { pageOf } from "../src/server/domain/rows.ts"
import { filterOfView } from "../src/server/domain/viewFilter.ts"
import { type NotionWrite, requestOf } from "../src/server/domain/writes.ts"
import { addressOf } from "../src/shared/index.ts"
import { fakeNotion } from "./fakeNotion.ts"
import { memoryFiles } from "./fixtures/memoryFiles.ts"

/** The adapter and the fake, one against the other, over HTTP: they agree on Notion's shapes. */

const tokenOf = (placeholder: string): SecretHandle => ({
  _tag: "SecretHandle",
  name: "token",
  placeholder,
})

const start = Effect.gen(function* () {
  const fake = yield* fakeNotion
  const api = yield* makeNotionApi
  const notion: NotionConnection = { url: fake.url, token: tokenOf(FAKE_TOKEN) }
  const send = (write: NotionWrite) => {
    const request = requestOf(write)
    assert.isNotNull(request)
    return api.write(notion, request)
  }
  return { fake, api, notion, send }
}).pipe(Effect.provide(FetchHttpClient.layer))

const TASK = taskId(31)

describe("the adapter on the fake Notion", () => {
  it.live("knows my token from a connection's", () =>
    Effect.gen(function* () {
      const { api, notion } = yield* start
      const mine = yield* api.me(notion)
      assert.deepStrictEqual(mine._tag === "Me" ? mine.account.user : null, ME)
      const other = yield* api.me({ ...notion, token: tokenOf(FAKE_CONNECTION_TOKEN) })
      assert.strictEqual(other._tag, "Connection")
    }),
  )

  it.live("reads the rows of a view with its own filter, and their meaning", () =>
    Effect.gen(function* () {
      const { api, notion } = yield* start
      const source = yield* api.source(notion, TASKS.source)
      const view = yield* api.view(notion, TASKS.board)
      const { filter, carried } = filterOfView(view)
      assert.strictEqual(carried, "whole")
      const board = yield* api.rows(notion, { source, filter, cursor: null })
      assert.deepStrictEqual([board.rows.length, board.next], [BOARD_ROWS, null])
      const all = yield* api.rows(notion, { source, filter: null, cursor: null })
      assert.strictEqual(all.rows.length, BOARD_ROWS + OTHER_ROWS)

      const row = board.rows.find((one) => one.id === TASK)
      assert.isDefined(row)
      const page = pageOf(row, {
        status: TASKS.status,
        person: TASKS.person,
        due: TASKS.due,
        key: TASKS.key,
      })
      assert.deepStrictEqual([page.key, page.group, page.person], ["TASK-31", "doing", ANA.name])
      assert.deepStrictEqual((yield* api.page(notion, TASK, source)).properties[TASKS.status], {
        _tag: "Status",
        name: page.status,
        group: "doing",
      })
    }),
  )

  it.live("reads a text, and who wrote its comments", () =>
    Effect.gen(function* () {
      const { api, notion } = yield* start
      assert.include((yield* api.markdown(notion, TASK)).markdown, EVERY_COLUMN)
      const comments = yield* api.comments(notion, TASK)
      assert.isNotEmpty(comments)
      for (const { author, authorId } of comments) {
        assert.isNotEmpty(author)
        assert.isNotNull(authorId)
      }
    }),
  )

  it.live("sends a write that Notion takes, and knows one saved behind a 503", () =>
    Effect.gen(function* () {
      const { api, fake, notion, send } = yield* start
      yield* send({ _tag: "Replace", page: TASK, old: EVERY_COLUMN, new: VISIBLE_COLUMNS })
      yield* send({ _tag: "Insert", page: TASK, text: "- Kept.", after: null })
      const { markdown } = yield* api.markdown(notion, TASK)
      assert.include(markdown, VISIBLE_COLUMNS)
      assert.include(markdown, "- Kept.")
      yield* send({ _tag: "Comment", page: TASK, text: "Done.", discussion: null })
      assert.include(
        (yield* api.comments(notion, TASK)).map(({ text }) => text),
        "Done.",
      )

      const note: NotionWrite = {
        _tag: "Create",
        parent: { _tag: "Source", source: NOTES.source },
        title: "A note",
        properties: {},
        text: "Its text.",
        quiet: true,
      }
      yield* fake.change((held) => unansweredNext(held, "saved"))
      const made = yield* send(note)
      assert.isNotNull(made.id)
      assert.strictEqual((yield* api.page(notion, made.id)).title, "A note")

      yield* fake.change((held) => unansweredNext(held, "lost"))
      const before = yield* fake.askedOf("POST /v1/pages")
      yield* Effect.flip(send(note))
      assert.strictEqual(yield* fake.askedOf("POST /v1/pages"), before + 1)
    }),
  )
})

describe("what an address names, on the fake Notion", () => {
  const looking = Effect.gen(function* () {
    const { api, notion } = yield* start
    const connection = {
      current: Effect.succeed(notion),
      failedOf: (error: RemoteError) =>
        new RemoteFailed({ message: { literal: error.reason }, reason: "failed" }),
    } as unknown as Connection<NotionConnection>
    return yield* makeFollows({ api, connection }).pipe(
      Effect.provideService(PluginFiles, memoryFiles().service),
      Effect.provide(FileSystem.layerNoop({})),
    )
  })

  it.live("finds a view with its rows, a page, and says what a filter loses", () =>
    Effect.gen(function* () {
      const follows = yield* looking
      const board = yield* follows.look({ address: BOARD_ADDRESS })
      assert(board._tag === "Database")
      assert.deepStrictEqual(
        [board.view, board.filter, board.rows.count, board.use.status, board.use.key],
        [TASKS.board, "whole", BOARD_ROWS, TASKS.status, TASKS.key],
      )
      // The id of a page asked as a database is another sort of id, not a failure.
      const page = yield* follows.look({ address: addressOf(LOGIN_NEED.id) })
      assert.deepStrictEqual(page._tag === "Page" ? page.title : null, LOGIN_NEED.title)
      const requests = yield* follows.look({
        address: addressOf(REQUESTS.database),
        view: REQUESTS.view,
      })
      assert.strictEqual(requests._tag === "Database" ? requests.filter : null, "part")
      const none = yield* Effect.flip(follows.look({ address: addressOf(taskId(999)) }))
      assert.deepStrictEqual(none.message, M.text("follow.refused.notFound"))
    }),
  )
})
