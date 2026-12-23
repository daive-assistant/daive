import { Effect, type Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import type { SecretHandle } from "./PluginSettings.ts"
import { decodeRemote, failOnStatus, type RemoteError, retryRemote, sendRemote } from "./Remote.ts"

/**
 * The client of a REST service (JSON over HTTP), on the core's requests to an outside service
 * (`Remote.ts`): every request has a time limit; a read is tried again after a network failure or a
 * 5xx, a write never is. The secret is named in a header, and the vault puts it in place: an error says what went
 * wrong (`reason`, `status`) and never carries the request, its address, its headers or its body.
 * What it sends goes through the plugin's `HttpClient`, so a service that asks to wait is listened
 * to without a line of the plugin's.
 */

/** Where a plugin's service answers, and with what secret, for its connection `C`. */
export interface RemoteClientSpec<C> {
  /** The API root of the connection, its path kept (`https://gitlab.example.com/api/v4`). */
  readonly root: (connection: C) => string
  /** How the secret goes: `Authorization: Bearer <secret>`, or a header of its own. */
  readonly auth:
    | { readonly bearer: (connection: C) => SecretHandle }
    | {
        readonly header: string
        readonly value: (connection: C) => SecretHandle
      }
}

/** The query of a request: a list repeats its name (`labels=a&labels=b`). */
export type RemoteParams = Readonly<Record<string, string | number | ReadonlyArray<string>>>

/** What `pages` read of a list. */
export interface Page<A> {
  readonly items: ReadonlyArray<A>
  /** `X-Total` when the service gives it. */
  readonly total: number | null
  /** More pages than were read. */
  readonly truncated: boolean
}

/** Lists read at most this many pages, of this many items, unless told fewer. */
export const REMOTE_MAX_PAGES = 5
export const REMOTE_PER_PAGE = 100

export interface RemoteClient<C> {
  /** `GET <root><path>`, decoded with `schema`; tried again as `retryRemote` does. */
  readonly get: <A, I>(
    connection: C,
    path: string,
    schema: Schema.Codec<A, I>,
    params?: RemoteParams,
  ) => Effect.Effect<A, RemoteError>
  /**
   * A list, page by page (`page`, `per_page`), until a page is short or `x-next-page` is empty;
   * `x-total` when given. `REMOTE_MAX_PAGES` of `REMOTE_PER_PAGE` at most by default.
   */
  readonly pages: <A, I>(
    connection: C,
    path: string,
    schema: Schema.Codec<ReadonlyArray<A>, I>,
    params?: RemoteParams,
    options?: { readonly perPage?: number; readonly maxPages?: number },
  ) => Effect.Effect<Page<A>, RemoteError>
  /**
   * `method <root><path>` with a JSON body, its answer decoded with `schema`. Sent once: a write
   * is never tried again, since the service may have taken it before the failure.
   */
  readonly write: <A, I>(
    connection: C,
    method: "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    body: unknown,
    schema: Schema.Codec<A, I>,
  ) => Effect.Effect<A, RemoteError>
}

const paramsOf = (params: RemoteParams): Array<[string, string]> =>
  Object.entries(params).flatMap(([name, value]) =>
    typeof value === "object"
      ? value.map((one): [string, string] => [name, one])
      : [[name, String(value)]],
  )

/** The client of the service `spec` says, on the plugin's `HttpClient`. */
export const makeRemoteClient = <C>(
  spec: RemoteClientSpec<C>,
): Effect.Effect<RemoteClient<C>, never, HttpClient.HttpClient> =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient
    const auth = spec.auth
    const authorized =
      "bearer" in auth
        ? (connection: C) => HttpClientRequest.bearerToken(auth.bearer(connection).placeholder)
        : (connection: C) =>
            HttpClientRequest.setHeader(auth.header, auth.value(connection).placeholder)

    const read = (connection: C, path: string, params: RemoteParams) =>
      retryRemote(
        sendRemote(
          client,
          HttpClientRequest.get(`${spec.root(connection)}${path}`, {
            urlParams: paramsOf(params),
            acceptJson: true,
          }).pipe(authorized(connection)),
        ).pipe(Effect.flatMap(failOnStatus)),
      )

    const get: RemoteClient<C>["get"] = (connection, path, schema, params = {}) =>
      read(connection, path, params).pipe(Effect.flatMap(decodeRemote(schema)))

    const pages: RemoteClient<C>["pages"] = (connection, path, schema, params = {}, options = {}) =>
      Effect.gen(function* () {
        const items: Array<(typeof schema.Type)[number]> = []
        let total: number | null = null
        const perPage = options.perPage ?? REMOTE_PER_PAGE
        const most = options.maxPages ?? REMOTE_MAX_PAGES
        for (let page = 1; page <= most; page++) {
          const response = yield* read(connection, path, { ...params, per_page: perPage, page })
          const said = response.headers["x-total"]
          if (said !== undefined && said.trim() !== "" && Number.isFinite(Number(said))) {
            total = Number(said)
          }
          const found = yield* decodeRemote(schema)(response)
          items.push(...found)
          if (found.length < perPage || response.headers["x-next-page"] === "") {
            return { items, total, truncated: false }
          }
        }
        return { items, total, truncated: true }
      })

    const write: RemoteClient<C>["write"] = (connection, method, path, body, schema) =>
      sendRemote(
        client,
        HttpClientRequest.make(method)(`${spec.root(connection)}${path}`, {
          acceptJson: true,
        }).pipe(authorized(connection), HttpClientRequest.bodyJsonUnsafe(body)),
      ).pipe(Effect.flatMap(failOnStatus), Effect.flatMap(decodeRemote(schema)))

    return { get, pages, write }
  })
