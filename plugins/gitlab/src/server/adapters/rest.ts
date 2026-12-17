import {
  decodeRemote,
  failOnStatus,
  type RemoteError,
  retryRemote,
  sendRemote,
} from "@daive/sdk/server"
import { Effect, type Redacted, type Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"

/**
 * The REST client of GitLab (API v4), on the core's requests to an outside service: every request
 * has a time limit; a read is tried again after a network failure or a 5xx, a write never is. The
 * token goes in a header and nowhere else: an error says what went wrong (`reason`, `status`) and
 * never carries the request, its URL, its headers or the body it sent.
 */

/** Where to read and with what. */
export interface Connection {
  /** The instance's address as the person wrote it (`https://gitlab.example.com`). */
  readonly url: string
  readonly token: Redacted.Redacted<string>
}

/** The API root of an instance: its address (a path kept, for an instance under one), `/api/v4`. */
export const apiRootOf = (url: string): string => `${url.replace(/\/+$/, "")}/api/v4`

/** Lists read at most this many pages of 100: past them, `X-Total` says how many there are. */
export const MAX_PAGES = 5
export const PER_PAGE = 100

type Params = Readonly<Record<string, string | number | ReadonlyArray<string>>>

const paramsOf = (params: Params): Array<[string, string]> =>
  Object.entries(params).flatMap(([name, value]) =>
    typeof value === "object"
      ? value.map((one): [string, string] => [name, one])
      : [[name, String(value)]],
  )

export interface Page<A> {
  readonly items: ReadonlyArray<A>
  /** `X-Total` when GitLab gives it. */
  readonly total: number | null
  /** More pages than were read. */
  readonly truncated: boolean
}

export interface GitLabRest {
  /** `GET <api>/<path>`, decoded with `schema`. */
  readonly get: <A, I>(
    connection: Connection,
    path: string,
    schema: Schema.Codec<A, I>,
    params?: Params,
  ) => Effect.Effect<A, RemoteError>
  /** Every page of a list, up to `MAX_PAGES` (or `maxPages`, fewer). */
  readonly list: <A, I>(
    connection: Connection,
    path: string,
    schema: Schema.Codec<ReadonlyArray<A>, I>,
    params?: Params,
    options?: { readonly maxPages?: number },
  ) => Effect.Effect<Page<A>, RemoteError>
  /**
   * `PUT` or `POST <api>/<path>` with a JSON body, its answer decoded with `schema`. Sent once:
   * a write is never tried again, since GitLab may have taken it before the failure.
   */
  readonly write: <A, I>(
    connection: Connection,
    method: "PUT" | "POST",
    path: string,
    body: unknown,
    schema: Schema.Codec<A, I>,
  ) => Effect.Effect<A, RemoteError>
}

export const makeRest: Effect.Effect<GitLabRest, never, HttpClient.HttpClient> = Effect.gen(
  function* () {
    const client = yield* HttpClient.HttpClient

    const send = (connection: Connection, path: string, params: Params) =>
      retryRemote(
        sendRemote(
          client,
          HttpClientRequest.get(`${apiRootOf(connection.url)}${path}`, {
            urlParams: paramsOf(params),
            acceptJson: true,
          }).pipe(HttpClientRequest.bearerToken(connection.token)),
        ).pipe(Effect.flatMap(failOnStatus)),
      )

    const get: GitLabRest["get"] = (connection, path, schema, params = {}) =>
      send(connection, path, params).pipe(Effect.flatMap(decodeRemote(schema)))

    const list: GitLabRest["list"] = (connection, path, schema, params = {}, options = {}) =>
      Effect.gen(function* () {
        const items: Array<(typeof schema.Type)[number]> = []
        let total: number | null = null
        const pages = Math.min(MAX_PAGES, options.maxPages ?? MAX_PAGES)
        for (let page = 1; page <= pages; page++) {
          const response = yield* send(connection, path, { ...params, per_page: PER_PAGE, page })
          const said = Number(response.headers["x-total"])
          if (Number.isFinite(said) && response.headers["x-total"] !== undefined) total = said
          const found = yield* decodeRemote(schema)(response)
          items.push(...found)
          const next = response.headers["x-next-page"]
          if (found.length < PER_PAGE || next === "") return { items, total, truncated: false }
        }
        return { items, total, truncated: true }
      })

    const write: GitLabRest["write"] = (connection, method, path, body, schema) =>
      sendRemote(
        client,
        HttpClientRequest.make(method)(`${apiRootOf(connection.url)}${path}`, {
          acceptJson: true,
        }).pipe(
          HttpClientRequest.bearerToken(connection.token),
          HttpClientRequest.bodyJsonUnsafe(body),
        ),
      ).pipe(Effect.flatMap(failOnStatus), Effect.flatMap(decodeRemote(schema)))

    return { get, list, write }
  },
)
