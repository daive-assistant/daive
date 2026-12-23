import {
  type CatalogSchema,
  draftOfLabel,
  type FieldType,
  isListType,
  isRecordType,
  isUnderWay,
  type LinkState,
  mySchemaName,
  type SchemaEntry,
  type SchemaUse,
  type Session,
} from "@daive/sdk/contracts"

/** One row of the list: a schema I write, by its file, or one that comes with Daive or a plugin. */
export type SchemaRow =
  | { readonly _tag: "Mine"; readonly key: string; readonly entry: SchemaEntry }
  | { readonly _tag: "Provided"; readonly key: string; readonly schema: CatalogSchema }

/** The filter of the list: everything, mine, or what one plugin gives (`core` for Daive's). */
export const ALL = "all"
export const MINE = "mine"

/** Whose it is, as the filters and the groups name it. */
export const originOf = (row: SchemaRow): string => (row._tag === "Mine" ? MINE : row.schema.plugin)

/** Every schema: mine first, then those given, each origin together, in the order of `nameOf`. */
export const rowsOf = (
  mine: ReadonlyArray<SchemaEntry>,
  schemas: ReadonlyArray<CatalogSchema>,
  nameOf: (plugin: string) => string,
): ReadonlyArray<SchemaRow> => [
  ...mine.map((entry): SchemaRow => ({ _tag: "Mine", key: mySchemaName(entry.name), entry })),
  ...schemas
    .filter((one) => one.mine !== true)
    .toSorted((a, b) => nameOf(a.plugin).localeCompare(nameOf(b.plugin)))
    .map((schema): SchemaRow => ({ _tag: "Provided", key: schema.name, schema })),
]

/** The type a row shows; `null` for a file that does not read. */
export const typeOf = (row: SchemaRow): FieldType | null =>
  row._tag === "Mine" ? (row.entry.document?.schema ?? null) : row.schema.type

/** The names of the fields of a type, whatever their depth: what a search finds it by. */
const fieldNames = (type: FieldType): ReadonlyArray<string> =>
  isListType(type)
    ? fieldNames(type.list)
    : isRecordType(type)
      ? Object.entries(type.record).flatMap(([name, field]) => [name, ...fieldNames(field)])
      : typeof type === "object" && "choice" in type
        ? type.choice
        : []

/** The rows of `origin` whose words hold every word of `query`; `wordsOf` gives their labels. */
export const filterRows = (
  rows: ReadonlyArray<SchemaRow>,
  query: string,
  origin: string,
  wordsOf: (row: SchemaRow) => string,
): ReadonlyArray<SchemaRow> => {
  const asked = query.toLowerCase().split(/\s+/).filter(Boolean)
  return rows.filter((row) => {
    if (origin !== ALL && originOf(row) !== origin) return false
    if (asked.length === 0) return true
    const type = typeOf(row)
    const said = [row.key, wordsOf(row), ...(type === null ? [] : fieldNames(type))]
      .join(" ")
      .toLowerCase()
    return asked.every((word) => said.includes(word))
  })
}

/** How many rows each origin has, in the order of the rows. */
export const countsOf = (rows: ReadonlyArray<SchemaRow>): ReadonlyMap<string, number> => {
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(originOf(row), (counts.get(originOf(row)) ?? 0) + 1)
  return counts
}

/** The first parts of a type, to tell it at a glance, and how many are left out. */
export const glanceOf = (
  type: FieldType,
  most = 5,
): {
  readonly parts: ReadonlyArray<{ readonly name: string; readonly type: FieldType | null }>
  readonly more: number
} => {
  const inside = isListType(type) ? type.list : type
  const all = isRecordType(inside)
    ? Object.entries(inside.record).map(([name, field]) => ({ name, type: field }))
    : typeof inside === "object" && "choice" in inside
      ? inside.choice.map((name) => ({ name, type: null }))
      : []
  return { parts: all.slice(0, most), more: Math.max(0, all.length - most) }
}

/** One holder of references to schemas, with the state of the one that follows its schema least. */
export interface Holder {
  readonly use: SchemaUse
  readonly places: ReadonlyArray<SchemaUse>
  readonly state: LinkState
  /** Whether each of its references still fits its schema. */
  readonly fits: boolean
}

/** How much a holder asks for me: first what no longer fits, then what does not follow. */
const rankOf = ({ fits, state }: Holder): number => (fits ? (state === "follows" ? 2 : 1) : 0)

/** The holders of `uses`, one line each: those that no longer fit first, then those that do not follow. */
export const holdersOf = (uses: ReadonlyArray<SchemaUse>): ReadonlyArray<Holder> => {
  const holders = new Map<string, Holder>()
  for (const use of uses) {
    const before = holders.get(use.key)
    holders.set(use.key, {
      use,
      places: [...(before?.places ?? []), use],
      state: before === undefined || before.state === "follows" ? use.state : before.state,
      fits: (before?.fits ?? true) && use.fits,
    })
  }
  return [...holders.values()].toSorted((a, b) => rankOf(a) - rankOf(b))
}

/** The origin of the sessions Claude writes a schema in. */
export const AUTHOR = { plugin: "core", kind: "schema" } as const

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
