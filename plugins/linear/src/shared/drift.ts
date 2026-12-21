import { Schema } from "effect"
import { DRIFT_FIELDS, type Drift, type DriftField, type Issue, type IssueState } from "./model.ts"

/**
 * What changed in Linear while an agent works on an issue: the names of the fields, never their
 * text. Kept in `drift.json` of the plugin's data until I dismiss it, I tell the session, or none
 * of its sessions is left.
 */

/** The fields that moved from `before` to `after`, in `DRIFT_FIELDS`' order. Pure. */
export const driftOf = (before: Issue, after: Issue): ReadonlyArray<DriftField> => {
  const moved: Readonly<Record<DriftField, boolean>> = {
    state: before.state.id !== after.state.id,
    assignee: (before.assignee?.id ?? null) !== (after.assignee?.id ?? null),
    title: before.title !== after.title,
    description: before.description !== after.description,
    priority: before.priority !== after.priority,
  }
  return DRIFT_FIELDS.filter((field) => moved[field])
}

/** One issue's drift as `drift.json` keeps it: states by id. */
export const DriftEntry = Schema.Struct({
  /** The issue's id. */
  id: Schema.String,
  fields: Schema.Array(Schema.Literals(DRIFT_FIELDS)),
  /** The state's id before and after, when `state` moved. */
  from: Schema.NullOr(Schema.String),
  to: Schema.NullOr(Schema.String),
  at: Schema.Number,
  sessions: Schema.Array(Schema.String),
})
export type DriftEntry = typeof DriftEntry.Type

export const DriftFile = Schema.Struct({
  version: Schema.Literal(1),
  items: Schema.Array(DriftEntry),
})
export type DriftFile = typeof DriftFile.Type

export const EMPTY_DRIFT: DriftFile = { version: 1, items: [] }

/**
 * `held` with the drift of `after` added: a new entry, or the one already there with the fields
 * joined, its first `from` kept and the last `to`, at `at`. Pure.
 */
export const withDrift = (
  held: ReadonlyArray<DriftEntry>,
  input: {
    readonly before: Issue
    readonly after: Issue
    readonly fields: ReadonlyArray<DriftField>
    readonly sessions: ReadonlyArray<string>
    readonly at: number
  },
): ReadonlyArray<DriftEntry> => {
  const { before, after, fields, sessions, at } = input
  const moved = fields.includes("state")
  const was = held.find((one) => one.id === after.id)
  if (was === undefined) {
    return [
      ...held,
      {
        id: after.id,
        fields: [...fields],
        from: moved ? before.state.id : null,
        to: moved ? after.state.id : null,
        at,
        sessions: [...sessions],
      },
    ]
  }
  const joined = DRIFT_FIELDS.filter(
    (field) => was.fields.includes(field) || fields.includes(field),
  )
  return held.map((one) =>
    one.id !== after.id
      ? one
      : {
          id: one.id,
          fields: joined,
          from: moved ? (one.from ?? before.state.id) : one.from,
          to: moved ? after.state.id : one.to,
          at,
          sessions: [...new Set([...one.sessions, ...sessions])],
        },
  )
}

/** The entries one of whose sessions is still in `alive`. Pure. */
export const stillWorked = (
  held: ReadonlyArray<DriftEntry>,
  alive: ReadonlySet<string>,
): ReadonlyArray<DriftEntry> =>
  held.filter((one) => one.sessions.some((session) => alive.has(session)))

/** An entry as the list shows it, its states found by id (`null` when no team has it any more). */
export const driftOfEntry = (
  entry: DriftEntry,
  states: ReadonlyMap<string, IssueState>,
): Drift => ({
  fields: entry.fields,
  from: entry.from === null ? null : (states.get(entry.from) ?? null),
  to: entry.to === null ? null : (states.get(entry.to) ?? null),
  at: entry.at,
  sessions: entry.sessions,
})
