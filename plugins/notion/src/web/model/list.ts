import type { DataSourceStatus } from "@daive/sdk/contracts"
import type {
  Follow,
  FollowState,
  NotionReady,
  PageItem,
  PagesPage,
  ReadFailure,
} from "../../shared/index.ts"

/**
 * What the list shows of the rows of a database, pure: their groups in order, those done folded,
 * the database shown, and the one thing to say above the rows.
 */

/** The groups of the list, in the order it shows them; `none`: no status. */
export const LIST_GROUPS = ["drifted", "doing", "todo", "none", "done"] as const
export type ListGroup = (typeof LIST_GROUPS)[number]

/** Where a row goes: what changed under a session first, whatever its status. */
export const groupOf = (item: PageItem): ListGroup =>
  item.drifted ? "drifted" : (item.page.group ?? "none")

export interface ShownRows {
  readonly rows: ReadonlyArray<PageItem>
  /** How many are done and folded, those past the most a list holds included. */
  readonly folded: number
}

/**
 * The rows as the list shows them. With a status (`byStatus`), by group, each in the order the
 * server gives, those done folded until I ask, unless there is nothing else to show; without one,
 * as the server gives them: latest edit first.
 */
export const shownOf = (
  page: Pick<PagesPage, "items" | "counts">,
  options: { readonly byStatus: boolean; readonly done: boolean },
): ShownRows => {
  if (!options.byStatus) return { rows: page.items, folded: 0 }
  const rows = LIST_GROUPS.flatMap((group) => page.items.filter((item) => groupOf(item) === group))
  const open = rows.filter((item) => groupOf(item) !== "done")
  if (options.done || open.length === 0 || open.length === rows.length) return { rows, folded: 0 }
  // Those done that changed under a session are shown already, in their own group.
  const drifted = open.filter((item) => item.page.group === "done").length
  return { rows: open, folded: Math.max(rows.length - open.length, page.counts.done - drifted) }
}

/** Something I follow that is a database: what the list shows. */
export type DatabaseState = FollowState & {
  readonly follow: Follow & { readonly what: { readonly _tag: "Database" } }
}

export const isDatabase = (state: FollowState): state is DatabaseState =>
  state.follow.what._tag === "Database"

/** What the address asks for: a database I follow, the first one without a name, or one gone. */
export type Place =
  | { readonly _tag: "Database"; readonly state: DatabaseState }
  /** The address names something I do not follow any more. */
  | { readonly _tag: "Missing" }
  /** I follow no database. */
  | { readonly _tag: "None" }

export const placeOf = (followed: ReadonlyArray<FollowState>, asked: string | null): Place => {
  const databases = followed.filter(isDatabase)
  if (asked === null) {
    const first = databases[0]
    return first === undefined ? { _tag: "None" } : { _tag: "Database", state: first }
  }
  const state = databases.find((one) => one.follow.id === asked)
  return state === undefined ? { _tag: "Missing" } : { _tag: "Database", state }
}

/** Why a read failed, as a banner says it: one sentence, and the one thing to do. */
export type Notice =
  | { readonly _tag: "Refused" }
  /** The token of a connection, not mine. */
  | { readonly _tag: "Connection" }
  /** The vault did not send the token: the core's own sentence. */
  | { readonly _tag: "Vault"; readonly message: ReadFailure["message"] }
  /** `inMs`: `null` when no read is planned. */
  | { readonly _tag: "Limited"; readonly inMs: number | null }
  /** `at`: when what is shown was read; `null`: never. */
  | { readonly _tag: "Offline"; readonly at: number | null }
  | { readonly _tag: "Gone" }
  | { readonly _tag: "Failed"; readonly message: ReadFailure["message"] }

export const noticeOf = (failure: ReadFailure, readAt: number | null, now: number): Notice => {
  switch (failure.kind) {
    case "refused":
      return { _tag: "Refused" }
    case "connection":
      return { _tag: "Connection" }
    case "locked":
      return { _tag: "Vault", message: failure.message }
    case "limited":
      return {
        _tag: "Limited",
        // Never « in 0s »: it is read within the second.
        inMs: failure.nextAt === null ? null : Math.max(1000, failure.nextAt - now),
      }
    case "unreachable":
      return { _tag: "Offline", at: readAt }
    case "missing":
      return { _tag: "Gone" }
    case "failed":
      return { _tag: "Failed", message: failure.message }
  }
}

/** Why what is shown may be old: what holds for all of Notion first, then its own read. */
export const failureOf = (
  ready: Pick<NotionReady, "failure">,
  own: ReadFailure | null,
): ReadFailure | null => ready.failure ?? own

/** The reads of what is on screen: the database shown, and the page beside it. */
export const statusesOf = (
  followed: ReadonlyArray<DataSourceStatus>,
  opened: ReadonlyArray<DataSourceStatus>,
  shown: { readonly follow: string | null; readonly page: string | null },
): ReadonlyArray<DataSourceStatus> => [
  ...followed.filter((one) => one.key === shown.follow),
  ...opened.filter((one) => one.key === shown.page),
]
