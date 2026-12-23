import {
  failOnStatus,
  RemoteError,
  retryRemote,
  type SecretHandle,
  sendRemote,
} from "@daive/sdk/server"
import { Clock, Context, Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import type { CursorRow } from "../../shared/index.ts"
import { AuthAnswer, Envelope, NextPage, scopesOfHeader } from "../domain/answers.ts"
import { codeOf, reasonOfError } from "../domain/errors.ts"
import { BACKGROUND_PER_MINUTE, PER_MINUTE, turnOf } from "../domain/pace.ts"
import type { SlackWrite } from "../domain/writes.ts"

/**
 * The one file that calls Slack's Web API, over the core's requests to an outside service
 * (`Remote.ts`), on the plugin's `HttpClient`, so that a 429 that says how long to wait is the
 * common gate's. Not `makeRemoteClient`: Slack pages by `cursor`, and answers 200 with
 * `ok: false`.
 *
 * Each method is asked at the pace Slack allows (`domain/pace.ts`): a request past it waits its turn.
 *
 * The token goes by its name: the vault puts it in place as the request leaves. An error names a
 * reason, a status and Slack's code, never the request, its headers nor what Slack answered.
 */

/** Where Slack answers, and with what token. */
export interface SlackConnection {
  readonly url: string
  readonly token: SecretHandle
}

/**
 * Whether what is asked of Slack is Daive's own doing, a channel or a thread read again, and leaves
 * turns to what I ask for.
 */
export const InBackground = Context.Reference<boolean>("@daive/plugin-slack/InBackground", {
  defaultValue: () => false,
})

/** The reads the plugin may make, a closed list, and how each is sent. */
const READS = {
  "apps.connections.open": "POST",
  "auth.test": "POST",
  "conversations.history": "GET",
  "conversations.replies": "GET",
  "users.conversations": "GET",
  "users.info": "GET",
} as const satisfies Readonly<Record<string, "GET" | "POST">>
export type SlackRead = keyof typeof READS

export type SlackParams = Readonly<Record<string, string | number | boolean>>

/** Who the token is, where, and what it may do. */
export type Identity = Pick<CursorRow, "space" | "me" | "scopes">

/** What `pages` read of a list. */
export interface SlackPages<A> {
  readonly pages: ReadonlyArray<A>
  /** More pages than were read. */
  readonly truncated: boolean
}

/** A list is read this many items at a time, as Slack recommends at most, and this many pages. */
export const PAGE = 200
export const MAX_PAGES = 20

export interface SlackWeb {
  /** Who the token is (`auth.test`), which needs no scope. */
  readonly identity: (connection: SlackConnection) => Effect.Effect<Identity, RemoteError>
  /** One read, decoded with `schema`; tried again after a transient failure. */
  readonly read: <A, I>(
    connection: SlackConnection,
    method: SlackRead,
    params: SlackParams,
    schema: Schema.Codec<A, I>,
  ) => Effect.Effect<A, RemoteError>
  /** A list, page after page by its cursor, `MAX_PAGES` at most unless told fewer. */
  readonly pages: <A, I>(
    connection: SlackConnection,
    method: SlackRead,
    params: SlackParams,
    schema: Schema.Codec<A, I>,
    options?: { readonly maxPages?: number },
  ) => Effect.Effect<SlackPages<A>, RemoteError>
  /** A write of the closed list (`domain/writes.ts`): sent once, never tried again. */
  readonly sendOnce: <A, I>(
    connection: SlackConnection,
    write: SlackWrite,
    schema: Schema.Codec<A, I>,
  ) => Effect.Effect<A, RemoteError>
}

const unexpected = (status: number) => new RemoteError({ reason: "unexpected", status, code: null })

/** The client of Slack's Web API, on the plugin's `HttpClient`. */
export const makeWeb: Effect.Effect<SlackWeb, never, HttpClient.HttpClient> = Effect.gen(
  function* () {
    const client = yield* HttpClient.HttpClient
    /** When the last requests of each method left. */
    const sent = new Map<string, ReadonlyArray<number>>()

    const turn = (method: string) =>
      Effect.gen(function* () {
        const most = (yield* InBackground) ? BACKGROUND_PER_MINUTE : PER_MINUTE
        while (true) {
          const now = yield* Clock.currentTimeMillis
          const next = turnOf(sent.get(method) ?? [], now, most)
          if (next.at <= now) {
            sent.set(method, next.sent)
            return
          }
          yield* Effect.sleep(next.at - now)
        }
      })

    /** Sends `request` once, in its turn: its body once Slack said `ok`, and its headers. */
    const once = (
      connection: SlackConnection,
      method: string,
      request: HttpClientRequest.HttpClientRequest,
    ) =>
      Effect.gen(function* () {
        yield* turn(method)
        const response = yield* sendRemote(
          client,
          HttpClientRequest.bearerToken(request, connection.token.placeholder),
        ).pipe(Effect.flatMap(failOnStatus))
        const { status, headers } = response
        const body = yield* response.json.pipe(Effect.mapError(() => unexpected(status)))
        const { ok, error } = yield* Schema.decodeUnknownEffect(Envelope)(body).pipe(
          Effect.mapError(() => unexpected(status)),
        )
        if (!ok) {
          return yield* new RemoteError({
            reason: reasonOfError(error ?? ""),
            status,
            code: codeOf(error),
          })
        }
        return { body, status, headers }
      })

    const posted = (connection: SlackConnection, method: string, params: SlackParams) =>
      HttpClientRequest.post(`${connection.url}/${method}`, { acceptJson: true }).pipe(
        HttpClientRequest.bodyJsonUnsafe(params),
      )

    const sayCode = (error: RemoteError) =>
      Effect.annotateCurrentSpan("code", error.code ?? error.reason)

    /** Sends one read, again after a transient failure. */
    const send = (connection: SlackConnection, method: SlackRead, params: SlackParams) =>
      once(
        connection,
        method,
        READS[method] === "GET"
          ? HttpClientRequest.get(`${connection.url}/${method}`, {
              urlParams: params,
              acceptJson: true,
            })
          : posted(connection, method, params),
      ).pipe(
        retryRemote,
        Effect.tapError(sayCode),
        Effect.withSpan("slack.Web.read", { attributes: { method } }),
      )

    const decode = <A, I>(
      schema: Schema.Codec<A, I>,
      { body, status }: { body: unknown; status: number },
    ) => Schema.decodeUnknownEffect(schema)(body).pipe(Effect.mapError(() => unexpected(status)))

    return {
      identity: (connection) =>
        Effect.gen(function* () {
          const answer = yield* send(connection, "auth.test", {})
          const auth = yield* decode(AuthAnswer, answer)
          return {
            space: { id: auth.team_id, name: auth.team, url: auth.url },
            me: { id: auth.user_id, name: auth.user },
            scopes: scopesOfHeader(answer.headers["x-oauth-scopes"]),
          }
        }),
      read: (connection, method, params, schema) =>
        Effect.flatMap(send(connection, method, params), (answer) => decode(schema, answer)),
      pages: (connection, method, params, schema, options = {}) =>
        Effect.gen(function* () {
          const pages: Array<typeof schema.Type> = []
          let cursor = ""
          for (let page = 0; page < (options.maxPages ?? MAX_PAGES); page++) {
            const answer = yield* send(connection, method, {
              limit: PAGE,
              ...params,
              ...(cursor === "" ? {} : { cursor }),
            })
            pages.push(yield* decode(schema, answer))
            const next = yield* decode(NextPage, answer)
            cursor = next.response_metadata?.next_cursor ?? ""
            if (cursor === "") return { pages, truncated: false }
          }
          return { pages, truncated: true }
        }),
      sendOnce: (connection, { method, params }, schema) =>
        once(connection, method, posted(connection, method, params)).pipe(
          Effect.flatMap((answer) => decode(schema, answer)),
          Effect.tapError(sayCode),
          Effect.withSpan("slack.Web.write", { attributes: { method } }),
        ),
    }
  },
)
