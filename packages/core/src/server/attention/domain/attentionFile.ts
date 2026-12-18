import { Schema } from "effect"

export const ATTENTION_FILE_NAME = "attention.json"
export const ATTENTION_FILE_VERSION = 1

/** How many entries each list keeps: the oldest go first. */
export const ATTENTION_FILE_MAX = 500

/** How long a hidden line is remembered. */
export const HIDDEN_KEPT_MS = 30 * 24 * 3_600_000

/** A line I snoozed: back at `until`, snoozed at `at`. */
const Snoozed = Schema.Struct({ id: Schema.String, until: Schema.Number, at: Schema.Number })

/** A line I hid (a session a restart cut, which no notice tells): hidden at `at`. */
const Hidden = Schema.Struct({ id: Schema.String, at: Schema.Number })

/**
 * `attention.json` v1: what I did to the lines of the desk, by their ids only, never a word of
 * them. A line no longer in the view is kept all the same: at start, the runs and the sessions
 * come one after the other.
 */
export const AttentionFile = Schema.Struct({
  version: Schema.Literal(ATTENTION_FILE_VERSION),
  snoozed: Schema.Array(Snoozed),
  hidden: Schema.Array(Hidden),
})
export type AttentionFile = typeof AttentionFile.Type

export const EMPTY_ATTENTION_FILE: AttentionFile = {
  version: ATTENTION_FILE_VERSION,
  snoozed: [],
  hidden: [],
}

/** How `attention.json` is opened through `Home.file`. */
export const ATTENTION_FILE_SPEC = {
  schema: AttentionFile,
  version: ATTENTION_FILE_VERSION,
  empty: EMPTY_ATTENTION_FILE,
} as const

/** The ids hidden. Pure. */
export const hiddenOf = (file: AttentionFile): ReadonlySet<string> =>
  new Set(file.hidden.map((entry) => entry.id))

/**
 * The file with `ids` hidden at `now`: one entry each (hiding again keeps the first), a hidden
 * entry older than 30 days gone, a snooze come back gone, at most 500 of each, the oldest first
 * out. Pure.
 */
export const withHidden = (
  file: AttentionFile,
  ids: ReadonlyArray<string>,
  now: number,
): AttentionFile => {
  const known = hiddenOf(file)
  const added = [...new Set(ids)].filter((id) => !known.has(id)).map((id) => ({ id, at: now }))
  const hidden = [...file.hidden, ...added]
    .filter((entry) => now - entry.at < HIDDEN_KEPT_MS)
    .toSorted((a, b) => a.at - b.at)
    .slice(-ATTENTION_FILE_MAX)
  const snoozed = file.snoozed
    .filter((entry) => entry.until > now)
    .toSorted((a, b) => a.at - b.at)
    .slice(-ATTENTION_FILE_MAX)
  return { version: ATTENTION_FILE_VERSION, snoozed, hidden }
}
