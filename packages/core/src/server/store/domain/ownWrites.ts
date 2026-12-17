import type { RowId } from "./rows.ts"

/**
 * The rows a plugin wrote to its outside service itself (`DataSourceHandle.writing`), pure: what
 * the reads find changed on them is Daive's own doing, not news.
 *
 * Time is counted in steps, not milliseconds: the store takes one when a write ends and one when
 * a read starts, so that "the read started after the write ended" never depends on a clock that
 * gives the same millisecond twice. A row is marked from the start of its write until a read
 * that started after every write of it ended, and that saw the row (its instance holds it, or
 * its batch changed it), has been applied.
 */

/** One row a plugin wrote, by its local kind. */
export interface Mark {
  readonly kind: string
  readonly id: string
  /** Its writes under way. */
  readonly writing: number
  /** The step at which the last of its writes ended; `null` while none has. */
  readonly endedAt: number | null
}

/** The marks of one plugin's store, by `markKeyOf`. */
export type Marks = ReadonlyMap<string, Mark>

export const NO_MARKS: Marks = new Map()

/** The key of the row `id` of `kind` among the marks. */
export const markKeyOf = (kind: string, id: RowId): string => `${kind}\u0000${String(id)}`

/** A write of the row begins: it is marked, and stays so while any write of it is under way. */
export const writeBegun = (marks: Marks, kind: string, id: RowId): Marks => {
  const key = markKeyOf(kind, id)
  const held = marks.get(key)
  const next = new Map(marks)
  next.set(
    key,
    held === undefined
      ? { kind, id: String(id), writing: 1, endedAt: null }
      : { ...held, writing: held.writing + 1 },
  )
  return next
}

/** A write of the row ended at `step`, whatever it gave. */
export const writeEnded = (marks: Marks, kind: string, id: RowId, step: number): Marks => {
  const key = markKeyOf(kind, id)
  const held = marks.get(key)
  if (held === undefined) return marks
  const next = new Map(marks)
  next.set(key, {
    ...held,
    writing: Math.max(0, held.writing - 1),
    endedAt: held.endedAt === null ? step : Math.max(held.endedAt, step),
  })
  return next
}

/** Whether the row `id` of `kind` is marked. */
export const isMarked = (marks: Marks, kind: string, id: RowId): boolean =>
  marks.has(markKeyOf(kind, id))

/**
 * The marks a read that started at `startedAt` may clear once applied: no write of the row is
 * under way, and the last one ended before the read started. A read in flight during a write
 * clears nothing of it.
 */
export const clearableBy = (marks: Marks, startedAt: number): ReadonlyArray<Mark> =>
  [...marks.values()].filter(
    (mark) => mark.writing === 0 && mark.endedAt !== null && mark.endedAt < startedAt,
  )

/** `marks` without the rows of `cleared`. */
export const withoutMarks = (marks: Marks, cleared: ReadonlyArray<Mark>): Marks => {
  if (cleared.length === 0) return marks
  const next = new Map(marks)
  for (const mark of cleared) next.delete(markKeyOf(mark.kind, mark.id))
  return next
}
