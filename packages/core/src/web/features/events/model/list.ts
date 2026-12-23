import {
  type CustomEventEntry,
  customEventName,
  draftOfLabel,
  type EventKind,
  type EventNameInfo,
  isRecordType,
  isUnderWay,
  type RecordType,
  type RuleSpec,
  type Session,
} from "@daive/sdk/contracts"

/** One row of the list: an event I write, by its file, or a kind Daive or a plugin records. */
export type EventRow =
  | {
      readonly _tag: "Mine"
      readonly key: string
      readonly group: string
      readonly entry: CustomEventEntry
    }
  | {
      readonly _tag: "Given"
      readonly key: string
      readonly group: string
      readonly kind: EventKind
    }

/** The filter of the list: everything, mine, or one group of kinds, by its id. */
export const ALL = "all"
export const MINE = "mine"

/** Every event: mine first, then those given, each group together, in the order of `groups`. */
export const rowsOf = (
  mine: ReadonlyArray<CustomEventEntry>,
  groups: ReadonlyArray<{ readonly id: string; readonly kinds: ReadonlyArray<EventKind> }>,
): ReadonlyArray<EventRow> => [
  ...mine.map(
    (entry): EventRow => ({ _tag: "Mine", key: customEventName(entry.name), group: MINE, entry }),
  ),
  ...groups.flatMap(({ id, kinds }) =>
    kinds
      .filter((kind) => !mine.some((entry) => customEventName(entry.name) === kind.name))
      .map((kind): EventRow => ({ _tag: "Given", key: kind.name, group: id, kind })),
  ),
]

/** The data a row carries; `null` for a file that does not read, or whose data is no object. */
export const dataOf = (row: EventRow): RecordType | null => {
  const data = row._tag === "Mine" ? row.entry.document?.data : row.kind.data
  return data !== undefined && isRecordType(data) ? data : null
}

export const descriptionOf = (row: EventRow): string =>
  row._tag === "Mine" ? (row.entry.document?.description ?? "") : row.kind.description

/** The rows of `group` whose words hold every word of `query`; `wordsOf` gives their labels. */
export const filterRows = (
  rows: ReadonlyArray<EventRow>,
  query: string,
  group: string,
  wordsOf: (row: EventRow) => string,
): ReadonlyArray<EventRow> => {
  const asked = query.toLowerCase().split(/\s+/).filter(Boolean)
  return rows.filter((row) => {
    if (group !== ALL && row.group !== group) return false
    if (asked.length === 0) return true
    const fields = Object.keys(dataOf(row)?.record ?? {})
    const said = [row.key, wordsOf(row), descriptionOf(row), ...fields].join(" ").toLowerCase()
    return asked.every((word) => said.includes(word))
  })
}

/** How many rows each group has, in the order of the rows. */
export const countsOf = (rows: ReadonlyArray<EventRow>): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.group, (counts.get(row.group) ?? 0) + 1)
  return counts
}

/** The automations that start on the event `name` (whole), enabled or not. */
export const rulesOn = <R extends Pick<RuleSpec, "on">>(
  rules: ReadonlyArray<R>,
  name: string,
): ReadonlyArray<R> => rules.filter((rule) => rule.on.includes(name))

/** How often the event `name` (whole) was recorded, of those Daive still keeps. */
export const seenOf = (
  names: ReadonlyArray<EventNameInfo>,
  name: string,
): EventNameInfo | undefined => names.find((one) => one.name === name)

/** The origin of the sessions Claude writes an event in. */
export const AUTHOR = { plugin: "core", kind: "event" } as const

export const isAuthor = ({ origin }: Pick<Session, "origin">): boolean =>
  origin?.plugin === AUTHOR.plugin && origin.kind === AUTHOR.kind

/** The drafts Claude is writing in now, by id. */
export const draftsBeingWritten = (
  sessions: ReadonlyArray<Pick<Session, "origin" | "status">>,
): ReadonlySet<string> =>
  new Set(
    sessions.flatMap((one) => {
      if (!isAuthor(one) || one.origin === undefined || one.origin === null) return []
      const draft = draftOfLabel(one.origin.label)
      return draft !== null && isUnderWay(one.status) ? [draft] : []
    }),
  )
