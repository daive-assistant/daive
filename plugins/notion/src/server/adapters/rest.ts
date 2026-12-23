import {
  decodeRemote,
  failOnStatus,
  REMOTE_TIMEOUT,
  RemoteError,
  retryRemote,
  type SecretHandle,
  sendRemote,
} from "@daive/sdk/server"
import { Effect, Schema } from "effect"
import { HttpClient, HttpClientRequest, type HttpClientResponse, type UrlParams } from "effect/http"
import type { Account, DatabaseInfo, PageComment } from "../../shared/index.ts"
import { databaseInfoOf } from "../domain/properties.ts"
import { plainOf, type Raw, rawOf, rawsOf, stringOf } from "../domain/raw.ts"
import { type PageRow, pageRowFrom } from "../domain/rows.ts"
import type { ViewConditions } from "../domain/viewFilter.ts"
import type { WriteRequest } from "../domain/writes.ts"

/**
 * The one file that talks to Notion: its REST API over the core's requests to an outside service
 * (`Remote.ts`), on the plugin's `HttpClient`, so that a limit that says how long to wait is the
 * common gate's. A read is tried again after a transient failure, a question to a database (a
 * `POST`) too; a write is sent once.
 *
 * The token goes in `Authorization` by its name: the vault puts it in place as the request
 * leaves. An error names a reason, a status and Notion's own code, never the request nor Notion's
 * message, which may quote the text of a page.
 */

/** The version of the API every request names. */
export const NOTION_VERSION = "2026-12-01"

/** Where Notion answers, and with what token. */
export interface NotionConnection {
  readonly url: string
  readonly token: SecretHandle
}

/** Whose token it is: mine, or a connection's (an internal integration), which Daive refuses. */
export type TokenOwner =
  | { readonly _tag: "Me"; readonly account: Account }
  | { readonly _tag: "Connection" }

/** The code of the `RemoteError` (reason `refused`) of a connection's token. */
export const CONNECTION_TOKEN = "connection_token"

/** A database, which holds one source or several: what an address names. */
export interface DatabaseSummary {
  readonly id: string
  readonly title: string
  readonly url: string
  readonly sources: ReadonlyArray<{ readonly id: string; readonly title: string }>
}

/** A view of a database. */
export interface ViewSummary extends ViewConditions {
  readonly id: string
  readonly name: string
  readonly database: string
  readonly source: string
}

/** A question to a source, one page of rows at a time, latest edit first. */
export interface RowsQuestion {
  readonly source: DatabaseInfo
  /** As `filterOfView` gives it; `null` for none. */
  readonly filter: unknown
  /** The ids of the properties to give, the title besides; every one when left out. */
  readonly properties?: ReadonlyArray<string>
  /** Where the page before ended; `null` for the first. */
  readonly cursor: string | null
}

export interface RowsPage {
  readonly rows: ReadonlyArray<PageRow>
  /** `null` at the end. */
  readonly next: string | null
}

/** A text as Notion writes it, without its comments. */
export interface PageMarkdown {
  readonly markdown: string
  readonly truncated: boolean
  readonly notShown: number
}

/** What a search of all my Notion found: titles only. */
export interface Found {
  readonly id: string
  readonly title: string
  readonly url: string
  readonly kind: "page" | "database"
}

/** What a write made. */
export interface Written {
  /** The page or the comment; `null` when Notion did not say. */
  readonly id: string | null
  readonly url: string | null
}

/** Notion's API, as the rest of the plugin asks it. `missing`: it does not exist, or I cannot see it. */
export interface NotionApi {
  /** `GET /v1/users/me`. */
  readonly me: (connection: NotionConnection) => Effect.Effect<TokenOwner, RemoteError>
  /** `GET /v1/databases/{id}`: the id an address names. */
  readonly database: (
    connection: NotionConnection,
    id: string,
  ) => Effect.Effect<DatabaseSummary, RemoteError>
  /** `GET /v1/data_sources/{id}`: its properties, and the options of its status. */
  readonly source: (
    connection: NotionConnection,
    id: string,
  ) => Effect.Effect<DatabaseInfo, RemoteError>
  /** The views of a database that have rows, in its order: each is read for its name. */
  readonly views: (
    connection: NotionConnection,
    database: string,
  ) => Effect.Effect<ReadonlyArray<Pick<ViewSummary, "id" | "name">>, RemoteError>
  /** `GET /v1/views/{id}`: `unexpected` for a dashboard, which has no source. */
  readonly view: (
    connection: NotionConnection,
    id: string,
  ) => Effect.Effect<ViewSummary, RemoteError>
  /** `POST /v1/data_sources/{id}/query`: a read, 100 rows at most. */
  readonly rows: (
    connection: NotionConnection,
    question: RowsQuestion,
  ) => Effect.Effect<RowsPage, RemoteError>
  /**
   * `GET /v1/pages/{id}`: `missing` when it is in the trash. `source`: that of its row, once known,
   * for the group of its status; its id is in `PageRow.source` either way.
   */
  readonly page: (
    connection: NotionConnection,
    id: string,
    source?: DatabaseInfo | null,
  ) => Effect.Effect<PageRow, RemoteError>
  /** `GET /v1/pages/{id}/markdown`; the transcript of a meeting only when asked. */
  readonly markdown: (
    connection: NotionConnection,
    id: string,
    options?: { readonly transcript?: boolean },
  ) => Effect.Effect<PageMarkdown, RemoteError>
  /** `GET /v1/comments`: the open ones, oldest first. */
  readonly comments: (
    connection: NotionConnection,
    page: string,
  ) => Effect.Effect<ReadonlyArray<PageComment>, RemoteError>
  /** `POST /v1/search`: a read, of titles only. */
  readonly search: (
    connection: NotionConnection,
    words: string,
  ) => Effect.Effect<ReadonlyArray<Found>, RemoteError>
  /**
   * Sends a write, once, never again by itself: called by `application/writer.ts` alone. A 503
   * that says what it made (`committed_resource_id`) is a success; any other answer that does not
   * say is `unreachable` or `failed`, and the write may have been made.
   */
  readonly write: (
    connection: NotionConnection,
    request: WriteRequest,
  ) => Effect.Effect<Written, RemoteError>
}

// ——— What Notion answers ———

/** A page of a list: what it holds is read one by one, so that one odd item never loses the rest. */
const List = Schema.Struct({
  results: Schema.Array(Schema.Unknown),
  has_more: Schema.optionalKey(Schema.Boolean),
  next_cursor: Schema.optionalKey(Schema.NullOr(Schema.String)),
})
const nextOf = (list: typeof List.Type): string | null =>
  list.has_more === false ? null : (list.next_cursor ?? null)

const Markdown = Schema.Struct({
  markdown: Schema.String,
  truncated: Schema.Boolean,
  unknown_block_ids: Schema.Array(Schema.String),
})

/** How many items a page of a list holds, at most. */
const PER_PAGE = 100
/** How many comments of a page are read, at most: pages of `PER_PAGE`. */
const COMMENT_PAGES = 10
/** How many views of a database are offered: Notion gives their names one by one. */
const VIEWS_AT_MOST = 30
/** How many titles a search gives. */
const FOUND_AT_MOST = 50
/** How many properties one question may name. */
const PROPERTIES_AT_MOST = 100

const failure = (reason: RemoteError["reason"], code: string | null = null) =>
  new RemoteError({ reason, status: null, code })

/** What is not what was asked for: Notion answered something Daive does not read. */
const readOr = <A>(value: A | null): Effect.Effect<A, RemoteError> =>
  value === null ? Effect.fail(failure("unexpected")) : Effect.succeed(value)

/** Something in the trash no longer exists for Daive. */
const outOfTrash = (raw: unknown): Effect.Effect<Raw, RemoteError> => {
  const found = rawOf(raw)
  if (found === null) return Effect.fail(failure("unexpected"))
  return found.in_trash === true ? Effect.fail(failure("missing")) : Effect.succeed(found)
}

/**
 * Notion answers 400 when an id is one of something else (a database asked as a page): it is not
 * what was asked for, as far as whoever holds the id knows.
 */
const missingWhenOther = (error: RemoteError): RemoteError =>
  error.status === 400 && error.code === "validation_error"
    ? new RemoteError({ reason: "missing", status: 400, code: error.code })
    : error

/** Notion's own code, a word (`validation_error`); never its message, which quotes the page. */
const codeOf = (body: unknown): string | null => {
  const code = stringOf(rawOf(body)?.code)
  return code !== null && /^[a-z_]{1,64}$/.test(code) ? code : null
}

const bodyOf = (response: HttpClientResponse.HttpClientResponse): Effect.Effect<unknown> =>
  response.json.pipe(
    Effect.timeout(REMOTE_TIMEOUT),
    Effect.catch(() => Effect.succeed(null)),
  )

/** Fails as `failOnStatus` does, with Notion's own code besides. */
const failOf = (
  response: HttpClientResponse.HttpClientResponse,
  body: unknown,
): Effect.Effect<never, RemoteError> =>
  failOnStatus(response).pipe(
    Effect.mapError((error) => new RemoteError({ ...error, code: codeOf(body) })),
    Effect.andThen(Effect.fail(failure("unexpected"))),
  )

const ownerOf = (raw: unknown): TokenOwner | null => {
  const bot = rawOf(rawOf(raw)?.bot)
  const owner = rawOf(bot?.owner)
  if (owner === null) return null
  if (owner.type !== "user") return { _tag: "Connection" }
  const user = rawOf(owner.user)
  const id = stringOf(user?.id)
  const workspace = stringOf(bot?.workspace_id)
  if (id === null || workspace === null) return null
  return {
    _tag: "Me",
    account: {
      user: { id, name: stringOf(user?.name) ?? "" },
      workspace: { id: workspace, name: stringOf(bot?.workspace_name) ?? "" },
    },
  }
}

const viewOf = (raw: unknown): ViewSummary | null => {
  const view = rawOf(raw)
  const id = stringOf(view?.id)
  const database = stringOf(rawOf(view?.parent)?.database_id)
  // A dashboard has no source: it has no row to follow.
  const source = stringOf(view?.data_source_id)
  if (view === null || id === null || database === null || source === null) return null
  return {
    id,
    name: stringOf(view.name) ?? "",
    database,
    source,
    filter: view.filter ?? null,
    quickFilters: rawOf(view.quick_filters) ?? {},
  }
}

const commentOf = (raw: unknown): PageComment | null => {
  const comment = rawOf(raw)
  const id = stringOf(comment?.id)
  const discussion = stringOf(comment?.discussion_id)
  const at = stringOf(comment?.created_time)
  if (comment === null || id === null || discussion === null || at === null) return null
  return {
    id,
    discussion,
    author: stringOf(rawOf(comment.display_name)?.resolved_name) ?? "",
    authorId: stringOf(rawOf(comment.created_by)?.id),
    text: plainOf(comment.rich_text),
    at,
  }
}

const foundOf = (raw: unknown): Found | null => {
  const page = pageRowFrom(raw, null, [])
  if (page !== null) return { id: page.id, title: page.title, url: page.url, kind: "page" }
  const source = rawOf(raw)
  if (source?.object !== "data_source" || source.in_trash === true) return null
  const info = databaseInfoOf(source)
  // The id of the database is what an address names, and what may be followed.
  return info === null
    ? null
    : { id: info.database ?? info.id, title: info.title, url: info.url, kind: "database" }
}

/** The client of Notion's API. */
export const makeNotionApi: Effect.Effect<NotionApi, never, HttpClient.HttpClient> = Effect.gen(
  function* () {
    const client = yield* HttpClient.HttpClient

    const requestOf = (
      connection: NotionConnection,
      method: "GET" | "POST" | "PATCH",
      path: string,
      more: { readonly params?: UrlParams.Input; readonly body?: unknown } = {},
    ) => {
      const request = HttpClientRequest.make(method)(
        `${connection.url.replace(/\/+$/, "")}${path}`,
        { urlParams: more.params ?? {}, acceptJson: true },
      ).pipe(
        HttpClientRequest.bearerToken(connection.token.placeholder),
        HttpClientRequest.setHeader("notion-version", NOTION_VERSION),
      )
      return more.body === undefined
        ? request
        : request.pipe(HttpClientRequest.bodyJsonUnsafe(more.body))
    }

    /** A read, a `POST` that only asks included: tried again after a transient failure. */
    const read = <A, I>(
      schema: Schema.Codec<A, I>,
      ...request: Parameters<typeof requestOf>
    ): Effect.Effect<A, RemoteError> =>
      retryRemote(
        Effect.gen(function* () {
          const response = yield* sendRemote(client, requestOf(...request))
          if (response.status >= 400) return yield* failOf(response, yield* bodyOf(response))
          return yield* decodeRemote(schema)(response)
        }),
      )

    /** What has the id `id`, read under `path`. */
    const one = (connection: NotionConnection, path: string, id: string) =>
      read(Schema.Unknown, connection, "GET", `${path}/${encodeURIComponent(id)}`).pipe(
        Effect.mapError(missingWhenOther),
        Effect.flatMap(outOfTrash),
      )

    /** The items of a list, page after page, `pages` of them at most. */
    const listed = (
      connection: NotionConnection,
      path: string,
      params: Readonly<Record<string, string>>,
      pages: number,
    ) =>
      Effect.gen(function* () {
        const items: Array<unknown> = []
        let cursor: string | null = null
        for (let page = 0; page < pages; page++) {
          const list: typeof List.Type = yield* read(List, connection, "GET", path, {
            params: {
              ...params,
              page_size: PER_PAGE,
              ...(cursor === null ? {} : { start_cursor: cursor }),
            },
          })
          items.push(...list.results)
          cursor = nextOf(list)
          if (cursor === null) break
        }
        return items
      })

    const view = (connection: NotionConnection, id: string) =>
      one(connection, "/v1/views", id).pipe(Effect.flatMap((raw) => readOr(viewOf(raw))))

    return {
      me: Effect.fn("notion.NotionApi.me")((connection) =>
        read(Schema.Unknown, connection, "GET", "/v1/users/me").pipe(
          Effect.flatMap((raw) => readOr(ownerOf(raw))),
        ),
      ),

      database: Effect.fn("notion.NotionApi.database")(function* (connection, id) {
        const raw = yield* one(connection, "/v1/databases", id)
        const title = plainOf(raw.title)
        return {
          id: yield* readOr(stringOf(raw.id)),
          title,
          url: stringOf(raw.url) ?? "",
          sources: rawsOf(raw.data_sources).flatMap((source) => {
            const own = stringOf(source.id)
            return own === null ? [] : [{ id: own, title: stringOf(source.name) || title }]
          }),
        }
      }),

      source: Effect.fn("notion.NotionApi.source")((connection, id) =>
        one(connection, "/v1/data_sources", id).pipe(
          Effect.flatMap((raw) => readOr(databaseInfoOf(raw))),
        ),
      ),

      views: Effect.fn("notion.NotionApi.views")(function* (connection, database) {
        const items = yield* listed(connection, "/v1/views", { database_id: database }, 1)
        const ids = rawsOf(items)
          .map((item) => stringOf(item.id))
          .filter((id) => id !== null)
        const views = yield* Effect.forEach(
          ids.slice(0, VIEWS_AT_MOST),
          (id) =>
            view(connection, id).pipe(
              // One that went meanwhile, or a dashboard, is no view to follow.
              Effect.catchIf(
                (error) => error.reason === "missing" || error.reason === "unexpected",
                () => Effect.succeed(null),
              ),
            ),
          { concurrency: 3 },
        )
        return views.filter((one) => one !== null).map(({ id, name }) => ({ id, name }))
      }),

      view: Effect.fn("notion.NotionApi.view")(view),

      rows: Effect.fn("notion.NotionApi.rows")(function* (connection, question) {
        const { source, filter, cursor } = question
        const properties = question.properties ?? source.properties.map(({ id }) => id)
        const list = yield* read(
          List,
          connection,
          "POST",
          `/v1/data_sources/${encodeURIComponent(source.id)}/query`,
          {
            // Notion gives the title alone unless each property is named, by its id as it gives it.
            params: {
              filter_properties: [
                "title",
                ...properties.filter((id) => id !== "title").slice(0, PROPERTIES_AT_MOST - 1),
              ],
            },
            body: {
              ...(filter === null || filter === undefined ? {} : { filter }),
              sorts: [{ timestamp: "last_edited_time", direction: "descending" }],
              page_size: PER_PAGE,
              ...(cursor === null ? {} : { start_cursor: cursor }),
            },
          },
        )
        return {
          rows: list.results
            .map((raw) => pageRowFrom(raw, source, properties))
            .filter((row) => row !== null),
          next: nextOf(list),
        }
      }),

      page: Effect.fn("notion.NotionApi.page")((connection, id, source = null) =>
        one(connection, "/v1/pages", id).pipe(
          Effect.flatMap((raw) => readOr(pageRowFrom(raw, source))),
        ),
      ),

      markdown: Effect.fn("notion.NotionApi.markdown")((connection, id, options = {}) =>
        read(Markdown, connection, "GET", `/v1/pages/${encodeURIComponent(id)}/markdown`, {
          params: options.transcript === true ? { include_transcript: "true" } : {},
        }).pipe(
          Effect.map((text) => ({
            markdown: text.markdown,
            truncated: text.truncated,
            notShown: text.unknown_block_ids.length,
          })),
        ),
      ),

      comments: Effect.fn("notion.NotionApi.comments")((connection, page) =>
        listed(connection, "/v1/comments", { block_id: page }, COMMENT_PAGES).pipe(
          Effect.map((items) =>
            items
              .map(commentOf)
              .filter((comment) => comment !== null)
              .toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at)),
          ),
        ),
      ),

      search: Effect.fn("notion.NotionApi.search")((connection, words) =>
        read(List, connection, "POST", "/v1/search", {
          body: { query: words, page_size: FOUND_AT_MOST },
        }).pipe(Effect.map((list) => list.results.map(foundOf).filter((found) => found !== null))),
      ),

      write: Effect.fn("notion.NotionApi.write")(function* (connection, { method, path, body }) {
        const response = yield* sendRemote(client, requestOf(connection, method, path, { body }), {
          answers: [503],
        })
        // Whatever it answers from here, it answered: a body that does not read loses no write.
        const answer = yield* bodyOf(response)
        if (response.status >= 200 && response.status < 300) {
          const made = rawOf(answer)
          return { id: stringOf(made?.id), url: stringOf(made?.url) }
        }
        const committed = stringOf(rawOf(rawOf(answer)?.additional_data)?.committed_resource_id)
        return response.status === 503 && committed !== null
          ? { id: committed, url: null }
          : yield* failOf(response, answer)
      }),
    } satisfies NotionApi
  },
)
