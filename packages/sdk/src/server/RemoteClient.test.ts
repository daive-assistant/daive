import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema } from "effect"
import { HttpClient, type HttpClientRequest, HttpClientResponse } from "effect/http"
import type { SecretHandle } from "./PluginSettings.ts"
import {
  type GraphQLClientSpec,
  makeGraphQLClient,
  makeRemoteClient,
  type RemoteClient,
  type RemoteClientSpec,
} from "./RemoteClient.ts"

/** What a request carries in place of the secret, which this side never has. */
const TOKEN: SecretHandle = { _tag: "SecretHandle", name: "token", placeholder: "{{token}}" }
const SECRET = TOKEN.placeholder

interface Conn {
  readonly url: string
  readonly token: SecretHandle
}

const CONN: Conn = { url: "https://forge.example.com/", token: TOKEN }

const BEARER: RemoteClientSpec<Conn> = {
  root: (c) => `${c.url.replace(/\/+$/, "")}/api`,
  auth: { bearer: (c) => c.token },
}

interface Sent {
  readonly method: string
  readonly url: string
  readonly params: ReadonlyArray<ReadonlyArray<string>>
  readonly headers: Readonly<Record<string, string>>
  readonly body: unknown
}

/** A service that records what it is sent and answers with `answer`. */
const service = (
  answer: (request: HttpClientRequest.HttpClientRequest, index: number) => Response,
) => {
  const sent: Array<Sent> = []
  const client = HttpClient.make((request) =>
    Effect.sync(() => {
      sent.push({
        method: request.method,
        url: request.url,
        params: request.urlParams.params.map(([name, value]) => [name, String(value)] as const),
        headers: { ...request.headers },
        body:
          request.body._tag === "Uint8Array"
            ? JSON.parse(new TextDecoder().decode(request.body.body))
            : null,
      })
      return HttpClientResponse.fromWeb(request, answer(request, sent.length - 1))
    }),
  )
  return { sent, client }
}

const clientOf = <C>(spec: RemoteClientSpec<C>, client: HttpClient.HttpClient) =>
  makeRemoteClient(spec).pipe(Effect.provideService(HttpClient.HttpClient, client))

const json = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    ...init,
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
  })

const Item = Schema.Struct({ id: Schema.Number })
const Items = Schema.Array(Item)

const pageOf = (page: number, size: number) =>
  Array.from({ length: size }, (_, index) => ({ id: (page - 1) * 1000 + index }))

describe("makeRemoteClient", () => {
  it.effect("reads under its root, with its query, its secret in the header alone", () =>
    Effect.gen(function* () {
      const { sent, client } = service(() => json({ id: 7 }))
      const rest: RemoteClient<Conn> = yield* clientOf(BEARER, client)
      const found = yield* rest.get(CONN, "/items/7", Item, { state: "opened", labels: ["a", "b"] })
      assert.deepStrictEqual(found, { id: 7 })
      assert.strictEqual(sent.length, 1)
      const [one] = sent
      assert.strictEqual(one?.method, "GET")
      assert.strictEqual(one?.url, "https://forge.example.com/api/items/7")
      assert.deepStrictEqual(one?.params, [
        ["state", "opened"],
        ["labels", "a"],
        ["labels", "b"],
      ])
      assert.strictEqual(one?.headers.authorization, `Bearer ${SECRET}`)
      assert.isFalse(one?.url.includes(SECRET))
    }),
  )

  it.effect("puts the secret in a header of its own when told", () =>
    Effect.gen(function* () {
      const { sent, client } = service(() => json({ id: 1 }))
      const rest = yield* clientOf<Conn>(
        { root: (c) => c.url, auth: { header: "private-token", value: (c) => c.token } },
        client,
      )
      yield* rest.get(CONN, "items/1", Item)
      assert.strictEqual(sent[0]?.headers["private-token"], SECRET)
      assert.isUndefined(sent[0]?.headers.authorization)
    }),
  )

  it.live("tries a read again after a transient failure, and says what went wrong", () =>
    Effect.gen(function* () {
      const flaky = service((_, index) =>
        index === 0 ? new Response("", { status: 503 }) : json({ id: 2 }),
      )
      const rest = yield* clientOf(BEARER, flaky.client)
      assert.deepStrictEqual(yield* rest.get(CONN, "/items/2", Item), { id: 2 })
      assert.strictEqual(flaky.sent.length, 2)

      const refusing = service(() => new Response("", { status: 401 }))
      const refused = yield* clientOf(BEARER, refusing.client).pipe(
        Effect.flatMap((one) => one.get(CONN, "/items/2", Item)),
        Effect.flip,
      )
      assert.strictEqual(refused.reason, "refused")
      assert.strictEqual(refusing.sent.length, 1)
      assert.isFalse(JSON.stringify(refused).includes(SECRET))

      const odd = service(() => json({ name: "not an item" }))
      const unexpected = yield* clientOf(BEARER, odd.client).pipe(
        Effect.flatMap((one) => one.get(CONN, "/items/2", Item)),
        Effect.flip,
      )
      assert.strictEqual(unexpected.reason, "unexpected")
    }),
  )

  it.effect("reads a list page by page, until a short page, with what the service totals", () =>
    Effect.gen(function* () {
      const { sent, client } = service((request) => {
        const page = Number(request.urlParams.params.find(([name]) => name === "page")?.[1])
        return json(pageOf(page, page < 3 ? 100 : 40), { headers: { "x-total": "240" } })
      })
      const rest = yield* clientOf(BEARER, client)
      const found = yield* rest.pages(CONN, "/items", Items, { state: "opened" })
      assert.strictEqual(found.items.length, 240)
      assert.strictEqual(found.total, 240)
      assert.isFalse(found.truncated)
      assert.deepStrictEqual(
        sent.map((one) => one.params),
        [1, 2, 3].map((page) => [
          ["state", "opened"],
          ["per_page", "100"],
          ["page", String(page)],
        ]),
      )
    }),
  )

  it.effect("stops at an empty next page, and at its last page, truncated", () =>
    Effect.gen(function* () {
      const last = service(() => json(pageOf(1, 10), { headers: { "x-next-page": "" } }))
      const told = yield* clientOf(BEARER, last.client).pipe(
        Effect.flatMap((one) => one.pages(CONN, "/items", Items, {}, { perPage: 10 })),
      )
      assert.strictEqual(last.sent.length, 1)
      assert.deepStrictEqual([told.items.length, told.total, told.truncated], [10, null, false])

      const endless = service((request) => {
        const page = Number(request.urlParams.params.find(([name]) => name === "page")?.[1])
        return json(pageOf(page, 100))
      })
      const capped = yield* clientOf(BEARER, endless.client).pipe(
        Effect.flatMap((one) => one.pages(CONN, "/items", Items)),
      )
      assert.strictEqual(endless.sent.length, 5)
      assert.deepStrictEqual([capped.items.length, capped.truncated], [500, true])

      const fewer = service(() => json(pageOf(1, 100)))
      const two = yield* clientOf(BEARER, fewer.client).pipe(
        Effect.flatMap((one) => one.pages(CONN, "/items", Items, {}, { maxPages: 2 })),
      )
      assert.strictEqual(fewer.sent.length, 2)
      assert.isTrue(two.truncated)

      // More than the default when asked: the default is not a ceiling.
      const more = service(() => json(pageOf(1, 100)))
      const eight = yield* clientOf(BEARER, more.client).pipe(
        Effect.flatMap((one) => one.pages(CONN, "/items", Items, {}, { maxPages: 8 })),
      )
      assert.strictEqual(more.sent.length, 8)
      assert.deepStrictEqual([eight.items.length, eight.truncated], [800, true])
    }),
  )

  it.effect("follows a Link header: a full page with no next one is the last", () =>
    Effect.gen(function* () {
      const linked = service((request) => {
        const page = Number(request.urlParams.params.find(([name]) => name === "page")?.[1])
        const link = `<https://forge.example.com/api/items?page=1>; rel="first"${
          page < 2 ? ', <https://forge.example.com/api/items?page=2>; rel="next"' : ""
        }`
        return json(pageOf(page, 100), { headers: { link } })
      })
      const found = yield* clientOf(BEARER, linked.client).pipe(
        Effect.flatMap((one) => one.pages(CONN, "/items", Items)),
      )
      assert.strictEqual(linked.sent.length, 2)
      assert.deepStrictEqual([found.items.length, found.truncated], [200, false])
    }),
  )

  it.effect("sends a write once, its body as JSON, never again after a failure", () =>
    Effect.gen(function* () {
      const taking = service(() => json({ id: 9 }, { status: 201 }))
      const rest = yield* clientOf(BEARER, taking.client)
      const made = yield* rest.write(CONN, "POST", "/items", { title: "new" }, Item)
      assert.deepStrictEqual(made, { id: 9 })
      assert.strictEqual(taking.sent[0]?.method, "POST")
      assert.deepStrictEqual(taking.sent[0]?.body, { title: "new" })
      assert.strictEqual(taking.sent[0]?.headers.authorization, `Bearer ${SECRET}`)

      const down = service(() => new Response("", { status: 503 }))
      const failed = yield* clientOf(BEARER, down.client).pipe(
        Effect.flatMap((one) => one.write(CONN, "PUT", "/items/9", { title: "x" }, Item)),
        Effect.flip,
      )
      assert.strictEqual(failed.reason, "unreachable")
      assert.strictEqual(down.sent.length, 1)

      const limited = service(
        () => new Response("", { status: 429, headers: { "retry-after": "120" } }),
      )
      const held = yield* clientOf(BEARER, limited.client).pipe(
        Effect.flatMap((one) => one.write(CONN, "DELETE", "/items/9", null, Item)),
        Effect.flip,
      )
      assert.strictEqual(held.reason, "limited")
      assert.strictEqual(held.retryAfterMs, 120_000)
      assert.strictEqual(limited.sent.length, 1)
    }),
  )
})

describe("makeGraphQLClient", () => {
  const SPEC: GraphQLClientSpec<Conn> = {
    url: () => "https://forge.example.com/graphql",
    auth: { bearer: (c) => c.token },
    errorOf: (errors) => ({
      reason: errors.some((one) => one.type === "RATE_LIMITED") ? "limited" : "failed",
      code: errors[0]?.type ?? null,
    }),
    span: "forge.GraphQL.run",
  }
  const graphqlOf = (client: HttpClient.HttpClient, spec = SPEC) =>
    makeGraphQLClient(spec).pipe(Effect.provideService(HttpClient.HttpClient, client))
  const request = { operation: "One", query: "query One($id: ID!) { … }", variables: { id: "7" } }

  it.effect("posts the operation, its secret in the header alone, and reads its data", () =>
    Effect.gen(function* () {
      const { sent, client } = service(() =>
        json({ data: { id: 7 } }, { headers: { "x-ratelimit-remaining": "42" } }),
      )
      const heard: Array<string | undefined> = []
      const graphql = yield* graphqlOf(client, {
        ...SPEC,
        heard: (headers) => Effect.sync(() => void heard.push(headers["x-ratelimit-remaining"])),
      })
      assert.deepStrictEqual(yield* graphql.query(CONN, request, Item), { id: 7 })
      assert.strictEqual(sent[0]?.url, "https://forge.example.com/graphql")
      assert.strictEqual(sent[0]?.headers.authorization, `Bearer ${SECRET}`)
      assert.deepStrictEqual(sent[0]?.body, {
        query: request.query,
        variables: { id: "7" },
        operationName: "One",
      })
      assert.deepStrictEqual(heard, ["42"])
    }),
  )

  it.effect("reads what a 200 refuses, and never quotes it", () =>
    Effect.gen(function* () {
      const { client } = service(() =>
        json({ errors: [{ type: "RATE_LIMITED", message: `limit of ${SECRET}` }] }),
      )
      const error = yield* graphqlOf(client).pipe(
        Effect.flatMap((one) => one.query(CONN, request, Item)),
        Effect.flip,
      )
      assert.deepStrictEqual([error.reason, error.code], ["limited", "RATE_LIMITED"])
      assert.isFalse(JSON.stringify(error).includes(SECRET))
    }),
  )

  it.effect("gives data and errors together to who asks for a part, and fails who does not", () =>
    Effect.gen(function* () {
      const { client } = service(() => json({ data: { id: 7 }, errors: [{ type: "FORBIDDEN" }] }))
      const graphql = yield* graphqlOf(client)
      assert.deepStrictEqual(yield* graphql.partial(CONN, request, Item), {
        data: { id: 7 },
        errors: [{ type: "FORBIDDEN" }],
      })
      const refused = yield* Effect.flip(graphql.query(CONN, request, Item))
      assert.strictEqual(refused.code, "FORBIDDEN")
      // No data at all: there is no part to give.
      const nothing = service(() => json({ data: null, errors: [{ type: "FORBIDDEN" }] }))
      const none = yield* graphqlOf(nothing.client).pipe(
        Effect.flatMap((one) => one.partial(CONN, request, Item)),
        Effect.flip,
      )
      assert.strictEqual(none.code, "FORBIDDEN")
    }),
  )

  it.live("tries a read again after a transient failure, never a mutation", () =>
    Effect.gen(function* () {
      const flaky = service((_, index) =>
        index === 0 ? new Response("", { status: 502 }) : json({ data: { id: 2 } }),
      )
      const read = yield* graphqlOf(flaky.client)
      assert.deepStrictEqual(yield* read.query(CONN, request, Item), { id: 2 })
      const down = service(() => new Response("", { status: 502 }))
      const write = yield* graphqlOf(down.client)
      const failed = yield* Effect.flip(write.mutate(CONN, request, Item))
      assert.strictEqual(failed.reason, "unreachable")
      assert.strictEqual(down.sent.length, 1)
    }),
  )
})
