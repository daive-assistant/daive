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

/** The file as it is kept after a write: what is over gone, at most 500 of each, the oldest first out. */
const tidied = (file: AttentionFile, now: number): AttentionFile => ({
  version: ATTENTION_FILE_VERSION,
  snoozed: file.snoozed
    .filter((entry) => entry.until > now)
    .toSorted((a, b) => a.at - b.at)
    .slice(-ATTENTION_FILE_MAX),
  hidden: file.hidden
    .filter((entry) => now - entry.at < HIDDEN_KEPT_MS)
    .toSorted((a, b) => a.at - b.at)
    .slice(-ATTENTION_FILE_MAX),
})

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
  return tidied({ ...file, hidden: [...file.hidden, ...added] }, now)
}

/** The lines snoozed, with the moment each comes back; one that is over is not in it. Pure. */
export const snoozesOf = (file: AttentionFile, now: number): ReadonlyMap<string, number> =>
  new Map(file.snoozed.filter((entry) => entry.until > now).map((entry) => [entry.id, entry.until]))

/**
 * The soonest moment a snoozed line comes back, after `now`; `null` when none is asleep. This is
 * when the clock rings `desk/snooze`. Pure.
 */
export const nextSnoozeOf = (file: AttentionFile, now: number): number | null => {
  const times = [...snoozesOf(file, now).values()]
  return times.length === 0 ? null : Math.min(...times)
}

/**
 * The file with `id` snoozed until `until` (snoozing again moves it), or, with `null` or a moment
 * that is not after `now`, brought back. What is over is gone, as in `withHidden`. Pure.
 */
export const withSnooze = (
  file: AttentionFile,
  id: string,
  until: number | null,
  now: number,
): AttentionFile => {
  const others = file.snoozed.filter((entry) => entry.id !== id)
  const added = until === null || until <= now ? [] : [{ id, until, at: now }]
  return tidied({ ...file, snoozed: [...others, ...added] }, now)
}
