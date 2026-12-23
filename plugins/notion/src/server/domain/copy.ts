import type { BatchRow, Row } from "@daive/sdk/server"
import { Schema } from "effect"
import {
  type DatabaseInfo,
  OPENED_AT_MOST,
  type PropertyValue,
  ROWS_AT_MOST,
} from "../../shared/index.ts"
import type { PageRow } from "./rows.ts"

/** How the copy of Notion is kept current: which pages are read, when, and what of a list. Pure. */

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** How often a page on screen, or watched for a session, is read. */
export const CLOSELY_MS = MINUTE

/** How often any other page read one by one is. */
export const CALMLY_MS = HOUR

/** How often the whole list of a database is read again, with its view and its shape. */
export const WHOLE_EVERY_MS = HOUR

/** Past this without its whole list, a database no longer waits for its turn. */
const WHOLE_AT_LAST_MS = 24 * HOUR

/** Notion's dates are to the minute, and its lists a little late: what changed is asked from before. */
export const CHANGES_MARGIN_MS = 2 * MINUTE

/** Where the reads of a followed database stand, as the store keeps it (kind `pass`). */
export const PassRow = Schema.Struct({
  /** `Follow.id`. */
  id: Schema.String,
  /** When its last read started: what changed is asked from there. */
  through: Schema.Number,
  /** When its whole list was last read. */
  wholeAt: Schema.Number,
  /** There are more rows than those kept. */
  cut: Schema.Boolean,
  /** The filter of its view then (`filterOfView`). */
  filter: Schema.Unknown,
})
export type PassRow = typeof PassRow.Type

const decodePass = Schema.decodeUnknownOption(PassRow)

export const passRowOf = (row: Row): PassRow | null => {
  const read = decodePass(row.data)
  return read._tag === "Some" ? read.value : null
}

export const batchRowOfPass = (pass: PassRow): BatchRow => ({ id: pass.id, data: pass })

/**
 * Whether the whole list of a database is due. One an hour each, and never all at once: a database
 * waits until the last whole list of another is old enough for the `databases` of them to share
 * the hour, unless it waited for a day.
 */
export const isWholeDue = (input: {
  readonly wholeAt: number
  /** The latest whole list of another database; `null`: none. */
  readonly otherAt: number | null
  readonly databases: number
  readonly now: number
}): boolean => {
  const { wholeAt, otherAt, databases, now } = input
  const age = now - wholeAt
  // The clock went back since: nothing says how old the list is.
  if (age < 0 || age >= WHOLE_AT_LAST_MS) return true
  const spacing = WHOLE_EVERY_MS / (2 * Math.max(1, databases))
  return age >= WHOLE_EVERY_MS && (otherAt === null || Math.abs(now - otherAt) >= spacing)
}

/**
 * The pages to read one by one, those that matter most first: `OPENED_AT_MOST` at most. One that
 * work under way relies on goes before those I follow, which may fill the list alone.
 */
export const pagesToRead = (input: {
  readonly onScreen: Iterable<string>
  readonly watched: Iterable<string>
  readonly followed: Iterable<string>
  /** Latest opening first. */
  readonly opened: Iterable<string>
  readonly kept: Iterable<string>
}): ReadonlyArray<string> =>
  [
    ...new Set([
      ...input.onScreen,
      ...input.watched,
      ...input.followed,
      ...input.opened,
      ...input.kept,
    ]),
  ].slice(0, OPENED_AT_MOST)

/** The rows of a followed database past those it keeps, once `read` joined `held`: the oldest edits. */
export const pastTheMost = (
  held: ReadonlyArray<Pick<PageRow, "id" | "editedAt">>,
  read: ReadonlyArray<Pick<PageRow, "id" | "editedAt">>,
): ReadonlyArray<string> =>
  [...new Map([...held, ...read].map((row) => [row.id, row.editedAt] as const))]
    .toSorted(([, a], [, b]) => b.localeCompare(a))
    .slice(ROWS_AT_MOST)
    .map(([id]) => id)

/**
 * A page read by its id, as a list of its source would give it: its status in its group, which the
 * page alone does not say, and the properties of `only` alone, every one when left out.
 */
export const shapedBy = (
  row: PageRow,
  database: DatabaseInfo | null,
  only?: ReadonlyArray<string>,
): PageRow => {
  const properties: Record<string, PropertyValue> = {}
  for (const [id, value] of Object.entries(row.properties)) {
    if (only !== undefined && !only.includes(id)) continue
    const options = database?.properties.find((one) => one.id === id)?.options
    properties[id] =
      value._tag === "Status"
        ? { ...value, group: options?.find(({ name }) => name === value.name)?.group ?? null }
        : value
  }
  return { ...row, properties }
}
