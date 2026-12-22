import {
  type RunStepHead,
  type RunStepView,
  type Text,
  textOf,
  type Value,
} from "@daive/sdk/contracts"

/**
 * The items of an `each` as screen 3 lists them, pure: one row per item, told by the heads under
 * it (`<each>[i]`, `<each>[i].*`); first what needs me, what failed and what works, the rest
 * behind `Show the 96 done` and `Show all`.
 */

/** Where an item is. */
export type ItemState =
  | "needsMe"
  | "failed"
  | "working"
  | "waiting"
  | "stopped"
  | "done"
  | "pending"

/** One item's row. */
export interface ItemRow {
  /** From 0, as its keys number it. */
  readonly index: number
  readonly state: ItemState
  /** Why it failed or stopped. */
  readonly error: Text | null
  /** What its last step says of itself. */
  readonly detail: Text | null
  /** The child run of the step that needs me, failed or works, if any. */
  readonly run: string | null
  /** The key of that step. */
  readonly key: string | null
}

/** Which rows show: what matters only, those and the done ones, or every one. */
export type ItemsShown = "first" | "done" | "all"

/** How many items are in each state that the list counts. */
export interface ItemCounts {
  readonly needsMe: number
  readonly failed: number
  readonly working: number
  readonly done: number
  readonly total: number
}

const pending = (index: number): ItemRow => ({
  index,
  state: "pending",
  error: null,
  detail: null,
  run: null,
  key: null,
})

/** The row of an item from its heads (none: not started). */
export const itemRowOf = (index: number, heads: ReadonlyArray<RunStepView>): ItemRow => {
  if (heads.length === 0) return pending(index)
  const find = (states: ReadonlyArray<RunStepView["state"]>) =>
    heads.find((head) => states.includes(head.state))
  const needsMe = find(["needsMe"])
  const working = find(["working", "sending"])
  const waiting = find(["waiting"])
  const failed = find(["failed"])
  const stopped = find(["stopped"])
  const last = heads.reduce((one, other) => (other.startedAt >= one.startedAt ? other : one))
  const [state, head]: readonly [ItemState, RunStepView] =
    needsMe !== undefined
      ? ["needsMe", needsMe]
      : working !== undefined
        ? ["working", working]
        : waiting !== undefined
          ? ["waiting", waiting]
          : failed !== undefined
            ? ["failed", failed]
            : stopped !== undefined
              ? ["stopped", stopped]
              : ["done", last]
  return {
    index,
    state,
    error: state === "failed" || state === "stopped" ? head.error : null,
    detail: head.detail,
    run: head.run,
    key: head.key,
  }
}

/** Whether `key` is the item `index` of `each`, or a step under it. */
export const underItem = (key: string, each: string, index: number): boolean =>
  key === `${each}[${index}]` || key.startsWith(`${each}[${index}].`)

/** The index of the item a key of `each` is under, or `null` for another key. */
const itemIndexOf = (each: string, key: string): number | null => {
  if (!key.startsWith(`${each}[`)) return null
  const match = /^\[(\d+)\](?:\.|$)/.exec(key.slice(each.length))
  return match === null ? null : Number(match[1])
}

/**
 * Every row of the `each` whose key is `each`, from the heads of its run: `total` items (those
 * not started are `pending`). A row whose item did not change is the very row `before` held, so
 * that whoever reads it sees no change.
 */
export const itemRowsOf = (
  each: string,
  total: number,
  heads: ReadonlyMap<string, RunStepView>,
  before: ReadonlyArray<ItemRow> = [],
): ReadonlyArray<ItemRow> => {
  const under = new Map<number, Array<RunStepView>>()
  for (const head of heads.values()) {
    const index = itemIndexOf(each, head.key)
    if (index === null || index >= total) continue
    const list = under.get(index)
    if (list === undefined) under.set(index, [head])
    else list.push(head)
  }
  return Array.from({ length: total }, (_, index) => {
    const row = itemRowOf(index, under.get(index) ?? [])
    const held = before[index]
    return held !== undefined && sameItemRow(held, row) ? held : row
  })
}

const sameText = (a: Text | null, b: Text | null) =>
  a === b || (a !== null && b !== null && JSON.stringify(a) === JSON.stringify(b))

/** Whether two rows draw the same. */
export const sameItemRow = (a: ItemRow, b: ItemRow): boolean =>
  a === b ||
  (a.index === b.index &&
    a.state === b.state &&
    a.run === b.run &&
    a.key === b.key &&
    sameText(a.error, b.error) &&
    sameText(a.detail, b.detail))

/** The states the list shows first, in that order. */
const FIRST: ReadonlyArray<ItemState> = ["needsMe", "failed", "working", "waiting"]

/**
 * The items the list shows, in its order: what needs me, what failed, what works (or waits), each
 * by index; then, as `shown` asks, the done ones, or every other one by index.
 */
export const itemOrderOf = (
  rows: ReadonlyArray<ItemRow>,
  shown: ItemsShown,
): ReadonlyArray<number> => {
  const first = FIRST.flatMap((state) =>
    rows.filter((row) => row.state === state).map((row) => row.index),
  )
  if (shown === "first") return first
  const rest = rows.filter(
    (row) => !FIRST.includes(row.state) && (shown === "all" || row.state === "done"),
  )
  return [...first, ...rest.map((row) => row.index)]
}

/** The state of every item, by index: the bar's segments. */
export const itemStatesOf = (rows: ReadonlyArray<ItemRow>): ReadonlyArray<ItemState> =>
  rows.map((row) => row.state)

/** Whether two lists of states are the same. */
export const sameStates = (a: ReadonlyArray<ItemState>, b: ReadonlyArray<ItemState>): boolean =>
  a === b || (a.length === b.length && a.every((state, at) => b[at] === state))

/** Whether two orders are the same. */
export const sameOrder = (a: ReadonlyArray<number>, b: ReadonlyArray<number>): boolean =>
  a === b || (a.length === b.length && a.every((index, at) => b[at] === index))

/** How many items are in each state the list counts. */
export const itemCountsOf = (rows: ReadonlyArray<ItemRow>): ItemCounts => {
  const count = (states: ReadonlyArray<ItemState>) =>
    rows.filter((row) => states.includes(row.state)).length
  return {
    needsMe: count(["needsMe"]),
    failed: count(["failed"]),
    working: count(["working", "waiting"]),
    done: count(["done"]),
    total: rows.length,
  }
}

/** Whether two counts are the same. */
export const sameCounts = (a: ItemCounts, b: ItemCounts): boolean =>
  a.needsMe === b.needsMe &&
  a.failed === b.failed &&
  a.working === b.working &&
  a.done === b.done &&
  a.total === b.total

/** The fields of a record that say what it is, the best first. */
const NAMING = ["title", "label", "name", "body", "text", "message", "question"]

/** What an item is, in a few words: a record by the field that names it, else its value, cut. */
export const itemWords = (value: Value | undefined): string | null => {
  if (value === null || value === undefined) return null
  const record =
    typeof value === "object" && !Array.isArray(value)
      ? (value as Readonly<Record<string, unknown>>)
      : null
  const named =
    record === null ? undefined : NAMING.find((name) => typeof record[name] === "string")
  const words = (named === undefined ? textOf(value) : String(record?.[named]))
    .replace(/\s+/g, " ")
    .trim()
  return words.length > 120 ? `${words.slice(0, 119)}…` : words
}

/** The step a key of the journal is about, whatever item it is of: `green[2].fix` is `fix`. */
export const stepOfKey = (key: string): string =>
  (key.split(".").at(-1) ?? key).replace(/\[\d+\]$/, "")

/** What of a step's items I want to see first. */
const PRESSING: ReadonlyArray<RunStepHead["state"]> = ["needsMe", "failed", "working", "sending"]

/** The key a step under an `each` opens on: its item that needs me, failed or works, else its first. */
export const itemKeyOf = (
  step: string,
  heads: ReadonlyMap<string, Pick<RunStepHead, "state">> | null,
): string | null => {
  const its = [...(heads ?? [])].filter(([key]) => stepOfKey(key) === step)
  const pressing = PRESSING.map((state) => its.find(([, head]) => head.state === state))
  return (pressing.find((one) => one !== undefined) ?? its[0])?.[0] ?? null
}
