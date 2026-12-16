import { isTextKey, literal, StoreMessages, type Text } from "@daive/sdk/contracts"

/**
 * What a write does to the rows of a store, decided before anything is written (pure): a batch a
 * data source read, against what the store holds. The shapes here are those of the SDK's `Row`,
 * `BatchRow`, `Batch` and `KindChanges`, which a `domain/` file does not import.
 */

/** The id of a row at its source; the store keeps and compares it as text. */
export type RowId = string | number

/** A row as the store gives it. */
export interface Row {
  readonly id: RowId
  readonly data: Readonly<Record<string, unknown>>
  readonly fetchedAt: number
}

/** A row of a batch: read again (`data`), or `kept` as the store holds it. */
export interface IncomingRow {
  readonly id: RowId
  readonly data?: Readonly<Record<string, unknown>>
  readonly kept?: true
  readonly children?: Readonly<Record<string, ReadonlyArray<IncomingRow>>>
}

/** What one read of an instance gives. */
export interface IncomingBatch {
  readonly full: boolean
  readonly rows: Readonly<Record<string, ReadonlyArray<IncomingRow>>>
  readonly gone?: Readonly<Record<string, ReadonlyArray<RowId>>>
}

/** What a write changed for one kind, in an instance. */
export interface Changes {
  readonly added: ReadonlyArray<Row>
  readonly changed: ReadonlyArray<{ readonly before: Row; readonly after: Row }>
  readonly gone: ReadonlyArray<{ readonly row: Row; readonly deleted: boolean }>
}

/** JSON with every object's keys sorted: two equal values give the same text. */
export const stableJson = (value: unknown): string =>
  JSON.stringify(value ?? null, (_, inner: unknown) =>
    inner !== null && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : inner,
  )

/** `value` with each text in it, at any depth, passed through `scrub`. Pure. */
export const scrubbedValue = (scrub: (text: string) => string, value: unknown): unknown => {
  if (typeof value === "string") return scrub(value)
  if (Array.isArray(value)) return value.map((one) => scrubbedValue(scrub, one))
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => [key, scrubbedValue(scrub, one)]),
    )
  }
  return value
}

/**
 * A sentence with what it quotes passed through `scrub`: a literal, and the texts given to a
 * message, at any depth. The key of a message is a name, kept as it is. Pure.
 */
export const scrubbedText = (scrub: (text: string) => string, text: Text): Text => {
  if (!isTextKey(text)) return literal(scrub(text.literal))
  if (text.params === undefined) return text
  return {
    key: text.key,
    params: Object.fromEntries(
      Object.entries(text.params).map(([name, param]) => [
        name,
        typeof param === "string"
          ? scrub(param)
          : typeof param === "number"
            ? param
            : scrubbedText(scrub, param),
      ]),
    ),
  }
}

/** A row the store holds, as its columns read. */
export interface HeldRow {
  readonly id: string
  /** Its data, as `stableJson` wrote it. */
  readonly json: string
  readonly fetchedAt: number
}

/** A row by its kind and its id as text. */
export interface RowRef {
  readonly kind: string
  readonly id: string
}

/** What the store holds when a write is planned, as far as the write must know. */
export interface Holding {
  /** The row, whoever holds it. */
  readonly row: (kind: string, id: string) => HeldRow | undefined
  /** The ids of the rows of `kind` the instance holds. */
  readonly members: (kind: string) => ReadonlySet<string>
  /** The rows of `kind` the row `owner` owns. */
  readonly owned: (owner: RowRef, kind: string) => ReadonlyArray<HeldRow>
  /** Whether another instance than the one that writes holds the row. */
  readonly heldElsewhere: (kind: string, id: string) => boolean
}

/** What the plan reads of a kind (a `KindSchema` is one). */
export interface PlannedKind {
  readonly name: string
  readonly id: "string" | "number"
  readonly owner: { readonly field: string; readonly kind: string } | null
  readonly owns: ReadonlyArray<string>
}

/** What a write does to one row, in the order to do it. */
export type WriteStep =
  /** New, or different: its data is written, `changed_at` moves, its lazy values go. */
  | {
      readonly _tag: "Put"
      readonly row: RowRef
      readonly json: string
      readonly owner: RowRef | null
    }
  /** As it was: only `fetched_at` moves. */
  | { readonly _tag: "Touch"; readonly row: RowRef }
  /** Its owner was kept: `fetched_at` moves for all it owns. */
  | { readonly _tag: "TouchOwned"; readonly owner: RowRef }
  /** The instance holds it from now on. */
  | { readonly _tag: "Join"; readonly row: RowRef }
  /** The instance no longer holds it. */
  | { readonly _tag: "Leave"; readonly row: RowRef }
  /** Nothing holds it any more: it goes, with its lazy values. */
  | { readonly _tag: "Delete"; readonly row: RowRef }

export interface WritePlan {
  readonly steps: ReadonlyArray<WriteStep>
  /** By kind: every kind of the source and those they own, changed or not. */
  readonly changes: Readonly<Record<string, Changes>>
}

/** The id of a row as its kind declares it. */
export const idOf = (kind: Pick<PlannedKind, "id">, id: string): RowId =>
  kind.id === "number" ? Number(id) : id

/** A held row as the store gives it. */
export const rowOf = (kind: Pick<PlannedKind, "id">, held: HeldRow): Row => ({
  id: idOf(kind, held.id),
  data: JSON.parse(held.json) as Record<string, unknown>,
  fetchedAt: held.fetchedAt,
})

const keyOf = (kind: string, id: string): string => `${kind}\u0000${id}`

/** A batch the store cannot write: a bug of the plugin, said as a sentence. */
class BatchProblem {
  readonly text: Text
  constructor(text: Text) {
    this.text = text
  }
}

/**
 * The steps of a write and what it changes for the instance that read (pure).
 *
 * - A row read again is compared, scrubbed, with what the store holds: new or different, it is
 *   written; the same, only touched. A `kept` row is touched, with all it owns.
 * - A row another instance holds and this one does not yet is never rewritten by it: it joins the
 *   row as the store holds it (touched, with all it owns), so that the holder's next read finds
 *   and tells what changed. This instance's own next read compares with it as any member does.
 * - Each row of the batch is held by the instance from now on. In a full read, the rows of the
 *   source's kinds it held and that are not in the batch leave it; a partial read names the rows
 *   that left (`gone`). A row no instance holds any more is deleted, with what it owns.
 * - The rows given under a row for a kind it owns replace those it had of that kind; a kind that
 *   is not named keeps its rows. The store writes the owner field of an owned row itself.
 *
 * A row is `added` when it is new to the instance, `changed` when the instance held it and this
 * write changed its data, `gone` when it left the instance. An owned row follows its owner.
 */
export const planWrite = (input: {
  readonly owner: string
  readonly source: { readonly name: string; readonly kinds: ReadonlyArray<string> }
  readonly kinds: ReadonlyMap<string, PlannedKind>
  readonly holding: Holding
  readonly batch: IncomingBatch
  readonly scrub: (text: string) => string
  readonly now: number
}):
  | ({ readonly _tag: "Planned" } & WritePlan)
  | { readonly _tag: "Refused"; readonly problem: Text } => {
  const { owner: plugin, source, kinds, holding, batch, scrub, now } = input
  const steps: Array<WriteStep> = []
  /** Deletions wait for the end: a row one owner lost may be one another owner was given. */
  const removals: Array<{ readonly row: RowRef; readonly tell: () => void }> = []
  const given = new Set<string>()
  const changes = new Map<
    string,
    {
      added: Array<Row>
      changed: Array<{ before: Row; after: Row }>
      gone: Array<{ row: Row; deleted: boolean }>
    }
  >()
  const changesOf = (kind: string) => {
    const known = changes.get(kind)
    if (known !== undefined) return known
    const made = { added: [], changed: [], gone: [] }
    changes.set(kind, made)
    return made
  }
  const kindOf = (name: string): PlannedKind => {
    const kind = kinds.get(name)
    // The source's kinds and those they own come from a checked declaration.
    if (kind === undefined) throw new Error(`The kind ${name} is not in the store's schema.`)
    return kind
  }
  const refuse = (text: Text): never => {
    throw new BatchProblem(text)
  }
  const jsonOf = (data: Readonly<Record<string, unknown>> | undefined) =>
    stableJson(scrubbedValue(scrub, data ?? {}))
  const freshRow = (kind: PlannedKind, id: string, json: string): Row =>
    rowOf(kind, { id, json, fetchedAt: now })

  for (const name of source.kinds) {
    changesOf(name)
    for (const owned of kindOf(name).owns) changesOf(owned)
  }

  /** The rows given under `parent` for the kind `kind` it owns: they replace those it had. */
  const planOwned = (
    parent: RowRef,
    parentIsNew: boolean,
    kind: PlannedKind,
    rows: ReadonlyArray<IncomingRow>,
    had: ReadonlyArray<HeldRow>,
  ) => {
    const hadById = new Map(had.map((row) => [row.id, row]))
    const seen = new Set<string>()
    const told = changesOf(kind.name)
    for (const incoming of rows) {
      const id = String(incoming.id)
      if (seen.has(id)) continue
      seen.add(id)
      given.add(keyOf(kind.name, id))
      const row: RowRef = { kind: kind.name, id }
      const before = hadById.get(id)
      for (const below of Object.keys(incoming.children ?? {})) {
        refuse(StoreMessages.text("batch.child", { owner: plugin, kind: below, parent: kind.name }))
      }
      if (incoming.kept === true) {
        if (before === undefined) {
          return refuse(StoreMessages.text("batch.kept", { owner: plugin, kind: kind.name, id }))
        }
        steps.push({ _tag: "Touch", row })
        if (parentIsNew) told.added.push(rowOf(kind, { ...before, fetchedAt: now }))
        continue
      }
      const ownerField = kind.owner?.field
      const json = jsonOf(
        ownerField === undefined
          ? incoming.data
          : { ...incoming.data, [ownerField]: idOf(kindOf(parent.kind), parent.id) },
      )
      const after = freshRow(kind, id, json)
      if (before !== undefined && before.json === json) {
        steps.push({ _tag: "Touch", row })
        if (parentIsNew) told.added.push(after)
        continue
      }
      steps.push({ _tag: "Put", row, json, owner: parent })
      if (before === undefined || parentIsNew) told.added.push(after)
      else told.changed.push({ before: rowOf(kind, before), after })
    }
    for (const lost of had) {
      if (seen.has(lost.id)) continue
      removals.push({
        row: { kind: kind.name, id: lost.id },
        tell: () => told.gone.push({ row: rowOf(kind, lost), deleted: true }),
      })
    }
  }

  /** The row `id` of `kind` leaves the instance, with what it owns. */
  const planLeaving = (kind: PlannedKind, id: string) => {
    const before = holding.row(kind.name, id)
    const row: RowRef = { kind: kind.name, id }
    steps.push({ _tag: "Leave", row })
    if (before === undefined) return
    const deleted = !holding.heldElsewhere(kind.name, id)
    changesOf(kind.name).gone.push({ row: rowOf(kind, before), deleted })
    for (const ownedName of kind.owns) {
      const owned = kindOf(ownedName)
      for (const child of holding.owned(row, ownedName)) {
        const tell = () => changesOf(ownedName).gone.push({ row: rowOf(owned, child), deleted })
        if (deleted) removals.push({ row: { kind: ownedName, id: child.id }, tell })
        else tell()
      }
    }
    if (deleted) removals.push({ row, tell: () => undefined })
  }

  try {
    const seenAtTop = new Map<string, Set<string>>()
    for (const [name, rows] of Object.entries(batch.rows)) {
      if (!source.kinds.includes(name)) {
        refuse(StoreMessages.text("batch.kind", { owner: plugin, source: source.name, kind: name }))
      }
      const kind = kindOf(name)
      const members = holding.members(name)
      const seen = seenAtTop.get(name) ?? new Set<string>()
      seenAtTop.set(name, seen)
      const told = changesOf(name)
      for (const incoming of rows) {
        const id = String(incoming.id)
        if (seen.has(id)) continue
        seen.add(id)
        const row: RowRef = { kind: name, id }
        const wasMember = members.has(id)
        const before = holding.row(name, id)
        if (incoming.kept === true) {
          if (!wasMember || before === undefined) {
            refuse(StoreMessages.text("batch.kept", { owner: plugin, kind: name, id }))
          }
          steps.push({ _tag: "Touch", row }, { _tag: "TouchOwned", owner: row })
          continue
        }
        for (const below of Object.keys(incoming.children ?? {})) {
          if (!kind.owns.includes(below)) {
            refuse(StoreMessages.text("batch.child", { owner: plugin, kind: below, parent: name }))
          }
        }
        if (!wasMember && before !== undefined && holding.heldElsewhere(name, id)) {
          // Another instance holds it: this one joins it as it is. Rewriting it would leave its
          // holder's next read nothing to tell of what changed.
          steps.push({ _tag: "Touch", row })
          if (kind.owns.length > 0) steps.push({ _tag: "TouchOwned", owner: row })
          steps.push({ _tag: "Join", row })
          told.added.push(rowOf(kind, { ...before, fetchedAt: now }))
          for (const ownedName of kind.owns) {
            const owned = kindOf(ownedName)
            changesOf(ownedName).added.push(
              ...holding.owned(row, ownedName).map((r) => rowOf(owned, { ...r, fetchedAt: now })),
            )
          }
          continue
        }
        const json = jsonOf(incoming.data)
        const after = freshRow(kind, id, json)
        const same = before !== undefined && before.json === json
        steps.push(same ? { _tag: "Touch", row } : { _tag: "Put", row, json, owner: null })
        if (!wasMember) steps.push({ _tag: "Join", row })
        if (!wasMember || before === undefined) told.added.push(after)
        else if (!same) told.changed.push({ before: rowOf(kind, before), after })
        for (const ownedName of kind.owns) {
          const owned = kindOf(ownedName)
          const had = before === undefined ? [] : holding.owned(row, ownedName)
          const rowsBelow = incoming.children?.[ownedName]
          if (rowsBelow !== undefined) planOwned(row, !wasMember, owned, rowsBelow, had)
          // Not named: it keeps its rows, which the instance now holds too when the row is new to it.
          else if (!wasMember) changesOf(ownedName).added.push(...had.map((r) => rowOf(owned, r)))
        }
      }
    }

    if (batch.full) {
      for (const name of source.kinds) {
        const seen = seenAtTop.get(name)
        for (const id of holding.members(name)) {
          if (seen?.has(id) !== true) planLeaving(kindOf(name), id)
        }
      }
    }
    for (const [name, ids] of Object.entries(batch.gone ?? {})) {
      if (!source.kinds.includes(name)) {
        refuse(StoreMessages.text("batch.kind", { owner: plugin, source: source.name, kind: name }))
      }
      // A full read already said what left.
      if (batch.full) continue
      const members = holding.members(name)
      const left = new Set<string>()
      for (const raw of ids) {
        const id = String(raw)
        // A row the same batch gives is still there.
        if (left.has(id) || seenAtTop.get(name)?.has(id) === true || !members.has(id)) continue
        left.add(id)
        planLeaving(kindOf(name), id)
      }
    }
  } catch (error) {
    if (error instanceof BatchProblem) return { _tag: "Refused", problem: error.text }
    throw error
  }

  const deleted = new Set<string>()
  for (const removal of removals) {
    const key = keyOf(removal.row.kind, removal.row.id)
    // Given to another owner by this same batch: it is still there.
    if (given.has(key) || deleted.has(key)) continue
    deleted.add(key)
    steps.push({ _tag: "Delete", row: removal.row })
    removal.tell()
  }
  return { _tag: "Planned", steps, changes: Object.fromEntries(changes) }
}
