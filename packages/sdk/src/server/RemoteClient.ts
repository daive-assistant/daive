import { Effect, Schema } from "effect"
import { type Headers, HttpClient, HttpClientRequest } from "effect/http"
import type { SecretHandle } from "./PluginSettings.ts"
import {
  decodeRemote,
  failOnStatus,
  isLimit,
  RemoteError,
  remoteErrorOfStatus,
  retryRemote,
  sendRemote,
} from "./Remote.ts"

/**
 * The clients of a remote service, REST (JSON over HTTP) and GraphQL, on the core's requests to an outside service
 * (`Remote.ts`): every request has a time limit; a read is tried again after a network failure or a
 * 5xx, a write never is. The secret is named in a header, and the vault puts it in place: an error says what went
 * wrong (`reason`, `status`) and never carries the request, its address, its headers or its body.
 * What it sends goes through the plugin's `HttpClient`, so a service that asks to wait is listened
 * to without a line of the plugin's.
 */

/** How the secret goes: `Authorization: Bearer <secret>`, or a header of its own. */
export type RemoteAuth<C> =
  | { readonly bearer: (connection: C) => SecretHandle }
  | {
      readonly header: string
      readonly value: (connection: C) => SecretHandle
    }

/** Where a plugin's service answers, and with what secret, for its connection `C`. */
export interface RemoteClientSpec<C> {
  /** The API root of the connection, its path kept (`https://gitlab.example.com/api/v4`). */
  readonly root: (connection: C) => string
  readonly auth: RemoteAuth<C>
  /** Told the headers of each answer, whatever its status: a service that says what is left. */
  readonly heard?: (headers: Headers.Headers) => Effect.Effect<void>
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
   * A list, page by page (`page`, `per_page`), until a page is short, `x-next-page` is empty or a
   * `Link` header names no next page; `x-total` when given. `REMOTE_MAX_PAGES` of `REMOTE_PER_PAGE` at most by default.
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

const authorizedBy =
  <C>(auth: RemoteAuth<C>) =>
  (connection: C) =>
    "bearer" in auth
      ? HttpClientRequest.bearerToken(auth.bearer(connection).placeholder)
      : HttpClientRequest.setHeader(auth.header, auth.value(connection).placeholder)

/** Whether an answer says that no page comes after it: an empty `x-next-page`, a `Link` with no next. */
const isLastPage = (headers: Headers.Headers): boolean => {
  if (headers["x-next-page"] === "") return true
  const link = headers.link
  return link !== undefined && !/;\s*rel="?next"?/i.test(link)
}

/** The client of the service `spec` says, on the plugin's `HttpClient`. */
export const makeRemoteClient = <C>(
  spec: RemoteClientSpec<C>,
): Effect.Effect<RemoteClient<C>, never, HttpClient.HttpClient> =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient
    const authorized = authorizedBy(spec.auth)
    const heard = spec.heard ?? (() => Effect.void)
    const send = (request: HttpClientRequest.HttpClientRequest) =>
      sendRemote(client, request).pipe(
        Effect.tap((response) => heard(response.headers)),
        Effect.flatMap(failOnStatus),
      )

    const read = (connection: C, path: string, params: RemoteParams) =>
      retryRemote(
        send(
          HttpClientRequest.get(`${spec.root(connection)}${path}`, {
            urlParams: paramsOf(params),
            acceptJson: true,
          }).pipe(authorized(connection)),
        ),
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
          if (found.length < perPage || isLastPage(response.headers)) {
            return { items, total, truncated: false }
          }
        }
        return { items, total, truncated: true }
      })

    const write: RemoteClient<C>["write"] = (connection, method, path, body, schema) =>
      send(
        HttpClientRequest.make(method)(`${spec.root(connection)}${path}`, {
          acceptJson: true,
        }).pipe(authorized(connection), HttpClientRequest.bodyJsonUnsafe(body)),
      ).pipe(Effect.flatMap(decodeRemote(schema)))

    return { get, pages, write }
  })

/** One operation of a GraphQL service: its text is a constant, what varies goes in `variables`. */
export interface GraphQLRequest {
  /** Its name, sent as `operationName`: what its trace is named by. */
  readonly operation: string
  readonly query: string
  readonly variables?: Readonly<Record<string, unknown>>
}

/** The `errors` of an answer, as far as a plugin reads them: a code, never quoted to anyone. */
export const GraphQLErrors = Schema.Array(
  Schema.Struct({
    message: Schema.optionalKey(Schema.String),
    type: Schema.optionalKey(Schema.String),
    path: Schema.optionalKey(Schema.NullOr(Schema.Array(Schema.Unknown))),
    extensions: Schema.optionalKey(Schema.Struct({ code: Schema.optionalKey(Schema.String) })),
  }),
)
export type GraphQLErrors = typeof GraphQLErrors.Type

/** What a service's `errors` mean: a reason, and its own code (never its message). */
export interface GraphQLRefusal {
  readonly reason: RemoteError["reason"]
  readonly code: string | null
}

/** Where a plugin's GraphQL service answers, for its connection `C`. */
export interface GraphQLClientSpec<C> {
  /** The one address of the service's GraphQL API. */
  readonly url: (connection: C) => string
  readonly auth: RemoteAuth<C>
  /** What the errors of an answer mean, which each service codes its own way. */
  readonly errorOf: (errors: GraphQLErrors) => GraphQLRefusal
  /** The name its requests are traced under (`linear.GraphQL.run`), with their operation. */
  readonly span: string
  /** Told the headers of each answer, whatever its status: a service that says what is left. */
  readonly heard?: (headers: Headers.Headers) => Effect.Effect<void>
}

/** What a read gave when the service may answer a part of it: its data, and what it refused. */
export interface GraphQLPartial<A> {
  readonly data: A
  readonly errors: GraphQLErrors
}

export interface GraphQLClient<C> {
  /** A read: tried again after a transient failure. Any error of the answer fails it. */
  readonly query: <A, I>(
    connection: C,
    request: GraphQLRequest,
    schema: Schema.Codec<A, I>,
  ) => Effect.Effect<A, RemoteError>
  /**
   * A read whose answer may hold data beside errors: both are given. It fails as `query` does when
   * there is no data, or when what there is does not read.
   */
  readonly partial: <A, I>(
    connection: C,
    request: GraphQLRequest,
    schema: Schema.Codec<A, I>,
  ) => Effect.Effect<GraphQLPartial<A>, RemoteError>
  /** A write: sent once, never tried again. */
  readonly mutate: <A, I>(
    connection: C,
    request: GraphQLRequest,
    schema: Schema.Codec<A, I>,
  ) => Effect.Effect<A, RemoteError>
}

const GraphQLAnswer = Schema.Struct({
  data: Schema.optionalKey(Schema.Unknown),
  errors: Schema.optionalKey(GraphQLErrors),
})
const decodeGraphQLAnswer = Schema.decodeUnknownOption(GraphQLAnswer)

/**
 * The GraphQL client of the service `spec` says, on the plugin's `HttpClient`. A service answers 200
 * with `errors`: `errorOf` reads them. An error names a reason, a status and a code, never the
 * request, its headers or what the service answered; its trace keeps the operation and the code.
 */
export const makeGraphQLClient = <C>(
  spec: GraphQLClientSpec<C>,
): Effect.Effect<GraphQLClient<C>, never, HttpClient.HttpClient> =>
  Effect.gen(function* () {
    const client = yield* HttpClient.HttpClient
    const authorized = authorizedBy(spec.auth)
    const heard = spec.heard ?? (() => Effect.void)

    const once = <A, I>(
      connection: C,
      request: GraphQLRequest,
      schema: Schema.Codec<A, I>,
      parts: boolean,
    ): Effect.Effect<GraphQLPartial<A>, RemoteError> =>
      Effect.gen(function* () {
        const response = yield* sendRemote(
          client,
          HttpClientRequest.make("POST")(spec.url(connection), { acceptJson: true }).pipe(
            authorized(connection),
            HttpClientRequest.bodyJsonUnsafe({
              query: request.query,
              variables: request.variables ?? {},
              operationName: request.operation,
            }),
          ),
        )
        yield* heard(response.headers)
        // A limit that says how long to wait is the common gate's: its error carries it.
        if (isLimit(response.status, response.headers)) yield* failOnStatus(response)
        const body = yield* response.json.pipe(Effect.option)
        const answer = body._tag === "Some" ? decodeGraphQLAnswer(body.value) : body
        const errors = answer._tag === "Some" ? (answer.value.errors ?? []) : []
        const data = answer._tag === "Some" ? answer.value.data : undefined
        if (errors.length > 0 && !(parts && data !== undefined && data !== null)) {
          return yield* new RemoteError({ ...spec.errorOf(errors), status: response.status })
        }
        if (response.status >= 400) return yield* remoteErrorOfStatus(response.status)
        const unexpected = () =>
          new RemoteError({ reason: "unexpected", status: response.status, code: null })
        if (answer._tag === "None") return yield* unexpected()
        return yield* Schema.decodeUnknownEffect(schema)(data).pipe(
          // Which read it was, for the log: never what the service answered.
          Effect.tapError(() =>
            Effect.logWarning("An answer of a GraphQL service does not read").pipe(
              Effect.annotateLogs({ operation: request.operation }),
            ),
          ),
          Effect.mapError(unexpected),
          Effect.map((read) => ({ data: read, errors })),
        )
      })

    const traced = <A>(request: GraphQLRequest, sent: Effect.Effect<A, RemoteError>) =>
      sent.pipe(
        Effect.tapError((error) => Effect.annotateCurrentSpan("code", error.code ?? error.reason)),
        Effect.withSpan(spec.span, { attributes: { operation: request.operation } }),
      )

    return {
      query: (connection, request, schema) =>
        traced(
          request,
          Effect.map(retryRemote(once(connection, request, schema, false)), ({ data }) => data),
        ),
      partial: (connection, request, schema) =>
        traced(request, retryRemote(once(connection, request, schema, true))),
      mutate: (connection, request, schema) =>
        traced(
          request,
          Effect.map(once(connection, request, schema, false), ({ data }) => data),
        ),
    }
  })
