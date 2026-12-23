import { RemoteError, type SecretHandle } from "@daive/sdk/server"
import { Effect } from "effect"
import { HttpClient } from "effect/http"
import type { Account, DatabaseInfo, PageComment } from "../../shared/index.ts"
import type { PageRow } from "../domain/rows.ts"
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
  /** The views of a database, in its order, without their conditions when Notion leaves them out. */
  readonly views: (
    connection: NotionConnection,
    database: string,
  ) => Effect.Effect<ReadonlyArray<Pick<ViewSummary, "id" | "name">>, RemoteError>
  /** `GET /v1/views/{id}`. */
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

/** The client of Notion's API. A stub: it asks nothing, and answers `unexpected`. */
export const makeNotionApi: Effect.Effect<NotionApi, never, HttpClient.HttpClient> = Effect.gen(
  function* () {
    yield* HttpClient.HttpClient
    const nothing = Effect.fail(
      new RemoteError({ reason: "unexpected", status: null, code: "not_implemented" }),
    )
    return {
      me: () => nothing,
      database: () => nothing,
      source: () => nothing,
      views: () => nothing,
      view: () => nothing,
      rows: () => nothing,
      page: () => nothing,
      markdown: () => nothing,
      comments: () => nothing,
      search: () => nothing,
      write: () => nothing,
    }
  },
)
