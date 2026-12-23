import { RemoteError, type SecretHandle } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { TestClock } from "effect/testing"
import type { WriteRequest } from "../domain/writes.ts"
import { makeNotionApi, NOTION_VERSION, type NotionApi, type NotionConnection } from "./rest.ts"

const TOKEN: SecretHandle = { _tag: "SecretHandle", name: "token", placeholder: "{{token}}" }
const AT: NotionConnection = { url: "https://api.notion.example/", token: TOKEN }
const PAGE = "00000000-0000-4000-8000-000000000031"
const DB = "00000000-0000-4000-8000-0000000000d1"
/** What a page says, which Notion quotes in its errors. */
const PRIVATE = "Salaries go up in March"

interface Sent {
  readonly method: string
  readonly path: string
  readonly params: ReadonlyArray<readonly [string, string]>
  readonly headers: Readonly<Record<string, string>>
  readonly body: unknown
}
/** Whether `sent` names `value` for `name` in its address. */
const asks = (sent: Sent | undefined, name: string, value: string): boolean =>
  sent?.params.some((one) => one[0] === name && one[1] === value) ?? false

type Answer = { readonly status?: number; readonly body: unknown; readonly retryAfter?: string }

/** A Notion that records what it is sent, and answers with `answer`. */
const notion = (answer: (sent: Sent, index: number) => Answer) => {
  const sent: Array<Sent> = []
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      const one: Sent = {
        method: request.method,
        path: request.url.replace("https://api.notion.example", ""),
        params: request.urlParams.params.map(([name, value]) => [name, String(value)] as const),
        headers: { ...request.headers },
        body:
          request.body._tag === "Uint8Array"
            ? JSON.parse(new TextDecoder().decode(request.body.body))
            : null,
      }
      sent.push(one)
      const { status = 200, body, retryAfter } = answer(one, sent.length - 1)
      return HttpClientResponse.fromWeb(
        request,
        new Response(typeof body === "string" ? body : JSON.stringify(body), {
          status,
          headers: {
            "content-type": "application/json",
            ...(retryAfter === undefined ? {} : { "retry-after": retryAfter }),
          },
        }),
      )
    }),
  )
  const api = Effect.runSync(
    makeNotionApi.pipe(Effect.provideService(HttpClient.HttpClient, client)),
  )
  return { sent, api }
}

const refusal = (status: number, code: string, more: object = {}): Answer => ({
  status,
  body: { object: "error", status, code, message: `No matches found for ${PRIVATE}.`, ...more },
})
const list = (results: ReadonlyArray<unknown>, next: string | null = null) => ({
  object: "list",
  results,
  has_more: next !== null,
  next_cursor: next,
})
const page = (id: string, more: object = {}) => ({
  object: "page",
  id,
  last_edited_time: "2026-12-23T15:47:00.000Z",
  parent: { type: "data_source_id", data_source_id: "src" },
  in_trash: false,
  is_locked: false,
  icon: null,
  url: `https://app.notion.com/p/${id}`,
  properties: { Name: { id: "title", type: "title", title: [{ plain_text: id }] } },
  ...more,
})
const SOURCE = {
  id: "src",
  database: DB,
  title: "Tasks",
  url: "",
  properties: [{ id: "%3AUPp", name: "Status", type: "status", options: [] }],
}
const view = (id: string, more: object = {}) => ({
  object: "view",
  id,
  parent: { type: "database_id", database_id: DB },
  data_source_id: "src",
  name: `View ${id}`,
  type: "table",
  filter: null,
  quick_filters: null,
  ...more,
})

/** `effect`, the waits between two tries passing at once. */
const soon = <A, E>(effect: Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    const fiber = yield* Effect.forkChild(effect)
    yield* TestClock.adjust("30 seconds")
    return yield* Fiber.join(fiber)
  })
const failureOf = (effect: Effect.Effect<unknown, RemoteError>) => soon(Effect.flip(effect))

describe("a request to Notion", () => {
  it.effect("names the token and the version, under the address of the settings", () =>
    Effect.gen(function* () {
      const { sent, api } = notion(() => ({ body: page(PAGE) }))
      yield* api.page(AT, PAGE)
      assert.strictEqual(sent[0]?.path, `/v1/pages/${PAGE}`)
      assert.strictEqual(sent[0]?.headers.authorization, `Bearer ${TOKEN.placeholder}`)
      assert.strictEqual(sent[0]?.headers["notion-version"], NOTION_VERSION)
    }),
  )

  it.effect("fails with a reason, a status and a code, never with what Notion said", () =>
    Effect.gen(function* () {
      const cases = [
        [401, "unauthorized", "refused"],
        [403, "restricted_resource", "forbidden"],
        [404, "object_not_found", "missing"],
        [400, "validation_error", "failed"],
      ] as const
      for (const [status, code, reason] of cases) {
        const { sent, api } = notion(() => refusal(status, code))
        const error = yield* failureOf(api.markdown(AT, PAGE))
        assert.instanceOf(error, RemoteError)
        assert.deepStrictEqual([error.reason, error.status, error.code], [reason, status, code])
        assert.notInclude(`${JSON.stringify(error)} ${error} ${error.stack}`, PRIVATE)
        assert.strictEqual(sent.length, 1)
      }
      const odd = notion(() => ({ status: 400, body: { code: PRIVATE } }))
      assert.isNull((yield* failureOf(odd.api.markdown(AT, PAGE))).code)
    }),
  )

  it.effect("says how long a limit asks to wait, and is not sent again", () =>
    Effect.gen(function* () {
      for (const status of [429, 529]) {
        const { sent, api } = notion(() => ({
          ...refusal(status, "rate_limited"),
          retryAfter: "90",
        }))
        const error = yield* failureOf(api.me(AT))
        assert.deepStrictEqual([error.reason, error.retryAfterMs], ["limited", 90_000])
        assert.strictEqual(sent.length, 1)
      }
    }),
  )

  it.effect("tries a read again, a question to a database included", () =>
    Effect.gen(function* () {
      const { sent, api } = notion((_sent, index) =>
        index < 2 ? refusal(503, "service_unavailable") : { body: list([page(PAGE)]) },
      )
      const found = yield* soon(api.rows(AT, { source: SOURCE, filter: null, cursor: null }))
      assert.strictEqual(found.rows.length, 1)
      assert.deepStrictEqual(
        sent.map(({ method }) => method),
        ["POST", "POST", "POST"],
      )
    }),
  )

  it.effect("is unexpected when Notion answers something else", () =>
    Effect.gen(function* () {
      for (const body of ["<html>", {}, []]) {
        const { api } = notion(() => ({ body }))
        assert.strictEqual((yield* failureOf(api.page(AT, PAGE))).reason, "unexpected")
      }
    }),
  )
})

describe("who the token is", () => {
  const me = (owner: unknown) => ({
    object: "user",
    id: "bot",
    type: "bot",
    bot: { owner, workspace_name: "Acme", workspace_id: "w1" },
  })

  it.effect("is me for a personal token, and a connection for any other", () =>
    Effect.gen(function* () {
      const mine = notion(() => ({
        body: me({ type: "user", user: { object: "user", id: "u1", name: "Ana" } }),
      }))
      assert.deepStrictEqual(yield* mine.api.me(AT), {
        _tag: "Me",
        account: { user: { id: "u1", name: "Ana" }, workspace: { id: "w1", name: "Acme" } },
      })
      const robot = notion(() => ({ body: me({ type: "workspace", workspace: true }) }))
      assert.deepStrictEqual(yield* robot.api.me(AT), { _tag: "Connection" })
    }),
  )
})

describe("what an address names", () => {
  it.effect("is a database with its sources, one without a name taking its title", () =>
    Effect.gen(function* () {
      const { api } = notion(() => ({
        body: {
          object: "database",
          id: DB,
          title: [{ plain_text: "Tasks" }],
          url: "https://app.notion.com/p/d1",
          data_sources: [
            { id: "src", name: "" },
            { id: "src2", name: "Archive" },
          ],
          in_trash: false,
        },
      }))
      assert.deepStrictEqual(yield* api.database(AT, DB), {
        id: DB,
        title: "Tasks",
        url: "https://app.notion.com/p/d1",
        sources: [
          { id: "src", title: "Tasks" },
          { id: "src2", title: "Archive" },
        ],
      })
    }),
  )

  it.effect("is missing when it is of another sort, or in the trash", () =>
    Effect.gen(function* () {
      const other = notion(() => refusal(400, "validation_error"))
      const trashed = notion(() => ({ body: page(PAGE, { in_trash: true }) }))
      for (const read of [
        other.api.database(AT, PAGE),
        other.api.page(AT, DB),
        other.api.view(AT, DB),
        trashed.api.page(AT, PAGE),
        trashed.api.database(AT, DB),
      ]) {
        assert.strictEqual((yield* failureOf(read)).reason, "missing")
      }
    }),
  )

  it.effect("is a view with its filter and its quick filters", () =>
    Effect.gen(function* () {
      const quick = { st: { status: { group_equals: "To-do" } } }
      const { api } = notion(() => ({ body: view("v1", { quick_filters: quick }) }))
      assert.deepStrictEqual(yield* api.view(AT, "v1"), {
        id: "v1",
        name: "View v1",
        database: DB,
        source: "src",
        filter: null,
        quickFilters: quick,
      })
    }),
  )

  it.effect("has its views by name, without a dashboard nor one that went meanwhile", () =>
    Effect.gen(function* () {
      const { sent, api } = notion(({ path }) => {
        if (path === "/v1/views") {
          return { body: list(["v1", "v2", "v3", "v4"].map((id) => ({ object: "view", id }))) }
        }
        if (path.endsWith("v2")) return { body: view("v2", { data_source_id: null }) }
        if (path.endsWith("v3")) return refusal(404, "object_not_found")
        return { body: view(path.slice(-2)) }
      })
      assert.deepStrictEqual(yield* soon(api.views(AT, DB)), [
        { id: "v1", name: "View v1" },
        { id: "v4", name: "View v4" },
      ])
      assert.isTrue(asks(sent[0], "database_id", DB))
    }),
  )
})

describe("the rows of a source", () => {
  it.effect("are asked latest edit first, with the title and the properties by id as given", () =>
    Effect.gen(function* () {
      const { sent, api } = notion(() => ({ body: list([page(PAGE)], "next") }))
      const filter = { and: [{ property: "st", status: { equals: "Done" } }] }
      const found = yield* api.rows(AT, {
        source: SOURCE,
        filter,
        properties: ["%3AUPp"],
        cursor: "here",
      })
      assert.strictEqual(sent[0]?.path, "/v1/data_sources/src/query")
      assert.deepStrictEqual(sent[0]?.params, [
        ["filter_properties", "title"],
        ["filter_properties", "%3AUPp"],
      ])
      assert.deepStrictEqual(sent[0]?.body, {
        filter,
        sorts: [{ timestamp: "last_edited_time", direction: "descending" }],
        page_size: 100,
        start_cursor: "here",
      })
      assert.strictEqual(found.next, "next")
      assert.strictEqual(found.rows[0]?.title, PAGE)
    }),
  )

  it.effect("name every property when none is, and leave out what is not a row", () =>
    Effect.gen(function* () {
      const { sent, api } = notion(() => ({
        body: list([{ object: "data_source", id: "x" }, page(PAGE), page(DB, { in_trash: true })]),
      }))
      const found = yield* api.rows(AT, { source: SOURCE, filter: null, cursor: null })
      assert.deepStrictEqual(
        found.rows.map(({ id }) => id),
        [PAGE],
      )
      assert.isNull(found.next)
      assert.isTrue(asks(sent[0], "filter_properties", "%3AUPp"))
      assert.notProperty(sent[0]?.body, "filter")
      assert.notProperty(sent[0]?.body, "start_cursor")
    }),
  )
})

describe("a page", () => {
  it.effect("has its text as Notion writes it, the transcript only when asked", () =>
    Effect.gen(function* () {
      const { sent, api } = notion(() => ({
        body: {
          object: "page_markdown",
          id: PAGE,
          markdown: "## Decisions\n\nFirst line.",
          truncated: false,
          unknown_block_ids: ["b1", "b2"],
        },
      }))
      assert.deepStrictEqual(yield* api.markdown(AT, PAGE), {
        markdown: "## Decisions\n\nFirst line.",
        truncated: false,
        notShown: 2,
      })
      yield* api.markdown(AT, PAGE, { transcript: true })
      assert.deepStrictEqual(
        sent.map(({ params }) => params),
        [[], [["include_transcript", "true"]]],
      )
    }),
  )

  it.effect("has its comments, page after page, oldest first", () =>
    Effect.gen(function* () {
      const comment = (id: string, at: string) => ({
        object: "comment",
        id,
        discussion_id: "d1",
        created_time: at,
        rich_text: [{ plain_text: "Which " }, { plain_text: "columns?" }],
        created_by: { object: "user", id: "ana" },
        display_name: { type: "user", resolved_name: "Ana" },
      })
      const { sent, api } = notion((_sent, index) => ({
        body:
          index === 0
            ? list([comment("c2", "2026-12-23T16:49:00.000Z")], "more")
            : list([comment("c1", "2026-12-22T10:00:00.000Z")]),
      }))
      const found = yield* api.comments(AT, PAGE)
      assert.deepStrictEqual(
        found.map(({ id }) => id),
        ["c1", "c2"],
      )
      assert.deepStrictEqual(found[0], {
        id: "c1",
        discussion: "d1",
        author: "Ana",
        authorId: "ana",
        text: "Which columns?",
        at: "2026-12-22T10:00:00.000Z",
      })
      assert.isTrue(asks(sent[0], "block_id", PAGE))
      assert.isTrue(asks(sent[1], "start_cursor", "more"))
    }),
  )
})

describe("a search", () => {
  it.effect("gives titles, a database under the id its address names", () =>
    Effect.gen(function* () {
      const { sent, api } = notion(() => ({
        body: list([
          page(PAGE),
          {
            object: "data_source",
            id: "src",
            title: [{ plain_text: "Tasks" }],
            parent: { type: "database_id", database_id: DB },
            url: "https://app.notion.com/p/d1",
            properties: {},
            in_trash: false,
          },
          { object: "page", id: "in part" },
        ]),
      }))
      assert.deepStrictEqual(yield* api.search(AT, "export rules"), [
        { id: PAGE, title: PAGE, url: `https://app.notion.com/p/${PAGE}`, kind: "page" },
        { id: DB, title: "Tasks", url: "https://app.notion.com/p/d1", kind: "database" },
      ])
      assert.deepStrictEqual(sent[0]?.body, { query: "export rules", page_size: 50 })
    }),
  )
})

describe("a write", () => {
  const CREATE: WriteRequest = {
    route: "createPage",
    method: "POST",
    path: "/v1/pages",
    body: { parent: { data_source_id: "src" }, markdown: "Hi" },
  }
  const outcome = (api: NotionApi) => soon(Effect.result(api.write(AT, CREATE)))

  it.effect("is sent as it is, and gives what it made", () =>
    Effect.gen(function* () {
      const { sent, api } = notion(() => ({ body: page(PAGE) }))
      assert.deepStrictEqual(yield* api.write(AT, CREATE), {
        id: PAGE,
        url: `https://app.notion.com/p/${PAGE}`,
      })
      assert.strictEqual(sent[0]?.method, "POST")
      assert.deepStrictEqual(sent[0]?.body, CREATE.body)
    }),
  )

  it.effect("is done once Notion took it, even when its answer does not read", () =>
    Effect.gen(function* () {
      const { api } = notion(() => ({ body: "<html>" }))
      assert.deepStrictEqual(yield* api.write(AT, CREATE), { id: null, url: null })
    }),
  )

  it.effect("is done when a 503 says what it made", () =>
    Effect.gen(function* () {
      const { sent, api } = notion(() =>
        refusal(503, "service_unavailable", {
          additional_data: { committed_resource_id: PAGE, retry_guidance: ["Do not repeat."] },
        }),
      )
      assert.deepStrictEqual(yield* api.write(AT, CREATE), { id: PAGE, url: null })
      assert.strictEqual(sent.length, 1)
    }),
  )

  it.effect("is never sent twice, whatever Notion answers", () =>
    Effect.gen(function* () {
      const cases = [
        [500, "internal_server_error", "failed"],
        [502, "bad_gateway", "unreachable"],
        [503, "service_unavailable", "unreachable"],
        [504, "gateway_timeout", "unreachable"],
        [429, "rate_limited", "limited"],
        [400, "validation_error", "failed"],
      ] as const
      for (const [status, code, reason] of cases) {
        const { sent, api } = notion(() => refusal(status, code))
        const found = yield* outcome(api)
        assert.strictEqual(found._tag === "Failure" ? found.failure.reason : null, reason, code)
        assert.notInclude(JSON.stringify(found), PRIVATE)
        assert.strictEqual(sent.length, 1, code)
      }
      const elsewhere = notion(() => ({ status: 302, body: "" }))
      assert.strictEqual((yield* outcome(elsewhere.api))._tag, "Failure")
      assert.strictEqual(elsewhere.sent.length, 1)
    }),
  )
})
