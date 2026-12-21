import {
  type IssueItem,
  PRIORITY_NAMES,
  type PriorityName,
  STATE_TYPES,
  STEP_IDS,
  type StateType,
  type StepId,
} from "../../shared/index.ts"

/**
 * How the list is grouped and sorted: pure, on the items the server sent (500 at most). Both are
 * in the page's address, remembered per view. By default the list is grouped by what happens here
 * (`Step`): `Backlog` and `Done` folded in a sentence, 200 rows at a time.
 */

export const GROUP_BYS = ["step", "state", "cycle", "project", "priority", "assignee"] as const
export type GroupBy = (typeof GROUP_BYS)[number]

export const SORT_BYS = ["priority", "updated", "dueDate", "created"] as const
export type SortBy = (typeof SORT_BYS)[number]

export const DEFAULT_GROUP: GroupBy = "step"
export const DEFAULT_SORT: SortBy = "priority"

/** What a group says of itself, for its label: the page words it. */
export type GroupLook =
  | { readonly _tag: "Step"; readonly step: StepId }
  | { readonly _tag: "State"; readonly type: StateType; readonly name: string }
  | { readonly _tag: "Cycle"; readonly number: number | null; readonly current: boolean }
  | { readonly _tag: "Project"; readonly name: string | null }
  | { readonly _tag: "Priority"; readonly priority: PriorityName }
  | { readonly _tag: "Assignee"; readonly name: string | null }

/** The order of priorities in a list: urgent first, none last. */
const PRIORITY_ORDER: ReadonlyArray<PriorityName> = ["urgent", "high", "medium", "low", "none"]

/** After every name: the group of those that have none. */
const LAST = "\uffff"

const padded = (n: number) => String(n).padStart(6, "0")

/**
 * The key of an item's group: sorting the keys as text orders the groups (state types in the
 * order of an issue's life, the latest cycle first, names alphabetically, none last).
 */
export const groupKeyOf = (by: GroupBy, item: IssueItem): string => {
  const { issue } = item
  switch (by) {
    case "step":
      return `${String(STEP_IDS.indexOf(item.step)).padStart(2, "0")}:${item.step}`
    case "state":
      return `${STATE_TYPES.indexOf(issue.state.type)}:${issue.state.type}:${issue.state.name}`
    case "cycle":
      return issue.cycle === null
        ? `${LAST}`
        : `${padded(999_999 - issue.cycle.number)}:${issue.cycle.number}:${issue.cycle.current ? 1 : 0}`
    case "project":
      return issue.project === null
        ? LAST
        : `p:${issue.project.name.toLowerCase()}\u0000${issue.project.name}`
    case "priority": {
      const name = PRIORITY_NAMES[issue.priority]
      return `${PRIORITY_ORDER.indexOf(name)}:${name}`
    }
    case "assignee":
      return issue.assignee === null
        ? LAST
        : `a:${issue.assignee.name.toLowerCase()}\u0000${issue.assignee.name}`
  }
}

/** What a group's key says, for its label. */
export const groupLookOf = (by: GroupBy, key: string): GroupLook => {
  switch (by) {
    case "step": {
      const step = key.slice(key.indexOf(":") + 1)
      return { _tag: "Step", step: STEP_IDS.find((one) => one === step) ?? "ready" }
    }
    case "state": {
      const [, type, ...name] = key.split(":")
      return {
        _tag: "State",
        type: STATE_TYPES.find((one) => one === type) ?? "backlog",
        name: name.join(":"),
      }
    }
    case "cycle": {
      if (key === LAST) return { _tag: "Cycle", number: null, current: false }
      const [, number, current] = key.split(":")
      return { _tag: "Cycle", number: Number(number), current: current === "1" }
    }
    case "project":
      return { _tag: "Project", name: key === LAST ? null : key.slice(key.indexOf("\u0000") + 1) }
    case "priority": {
      const name = key.slice(key.indexOf(":") + 1)
      return { _tag: "Priority", priority: PRIORITY_NAMES.find((one) => one === name) ?? "none" }
    }
    case "assignee":
      return { _tag: "Assignee", name: key === LAST ? null : key.slice(key.indexOf("\u0000") + 1) }
  }
}

const priorityRank = (item: IssueItem) =>
  PRIORITY_ORDER.indexOf(PRIORITY_NAMES[item.issue.priority])

/** Latest first; an issue without a date after those with one. */
const latestFirst = (a: string | null, b: string | null) =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : b.localeCompare(a)

/** Soonest first; an issue without a due date after those with one. */
const soonestFirst = (a: string | null, b: string | null) =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : a.localeCompare(b)

/** The order of two items within a group. */
export const compareBy =
  (sort: SortBy) =>
  (a: IssueItem, b: IssueItem): number => {
    const byKey = a.issue.key.localeCompare(b.issue.key, undefined, { numeric: true })
    switch (sort) {
      case "priority":
        return (
          priorityRank(a) - priorityRank(b) ||
          latestFirst(a.issue.updatedAt, b.issue.updatedAt) ||
          byKey
        )
      case "updated":
        return latestFirst(a.issue.updatedAt, b.issue.updatedAt) || byKey
      case "dueDate":
        return (
          soonestFirst(a.issue.dueDate, b.issue.dueDate) ||
          priorityRank(a) - priorityRank(b) ||
          byKey
        )
      case "created":
        return latestFirst(a.issue.createdAt, b.issue.createdAt) || byKey
    }
  }

/**
 * The row that has the focus, and the group it was in when it got it: it stays there until the
 * focus leaves, so that a row never moves under my keys.
 */
export interface Pinned {
  readonly id: string
  readonly group: string
}

/** The group of an item, the focused one kept where it was. */
export const groupOf = (by: GroupBy, item: IssueItem, pinned: Pinned | null = null): string =>
  pinned !== null && pinned.id === item.issue.id ? pinned.group : groupKeyOf(by, item)

/** The items in the list's order: by group, then as sorted. A new array. */
export const orderedItems = (
  items: ReadonlyArray<IssueItem>,
  by: GroupBy,
  sort: SortBy,
  pinned: Pinned | null = null,
): ReadonlyArray<IssueItem> => {
  const compare = compareBy(sort)
  return items
    .map((item) => ({ item, key: groupOf(by, item, pinned) }))
    .toSorted((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : compare(a.item, b.item)))
    .map((one) => one.item)
}

/** The groups of the list, in order, with their items. */
export const groupsOf = (
  items: ReadonlyArray<IssueItem>,
  by: GroupBy,
  sort: SortBy,
): ReadonlyArray<{
  readonly key: string
  readonly look: GroupLook
  readonly items: ReadonlyArray<IssueItem>
}> => {
  const groups: Array<{ key: string; look: GroupLook; items: Array<IssueItem> }> = []
  for (const item of orderedItems(items, by, sort)) {
    const key = groupKeyOf(by, item)
    const last = groups.at(-1)
    if (last !== undefined && last.key === key) last.items.push(item)
    else groups.push({ key, look: groupLookOf(by, key), items: [item] })
  }
  return groups
}

/** What the page's address says: the view, the filter written above the list, the group and the sort. */
export interface ListQuery {
  readonly view: string
  readonly filter: string
  readonly group: GroupBy
  readonly sort: SortBy
}

/** The steps folded in a sentence under the list until I open them. */
export const FOLDED_STEPS: ReadonlyArray<StepId> = ["backlog", "done"]

/** How many rows the list shows at first, and how many more each `Show 200 more`. */
export const ROWS_AT_ONCE = 200

/**
 * What the list shows of `ordered` (in the list's order): grouped by step, the folded steps left
 * out unless opened, each folded one counted; then `limit` rows at most, and how many more there
 * are. Pure.
 */
export const shownOf = (
  ordered: ReadonlyArray<IssueItem>,
  by: GroupBy,
  opened: ReadonlySet<StepId>,
  limit: number,
  pinned: Pinned | null = null,
): {
  readonly rows: ReadonlyArray<IssueItem>
  readonly folded: ReadonlyArray<{ readonly step: StepId; readonly count: number }>
  readonly more: number
} => {
  const folding = by === "step"
  const isFolded = (item: IssueItem) => {
    if (!folding) return false
    const step = groupLookOf("step", groupOf("step", item, pinned))
    return step._tag === "Step" && FOLDED_STEPS.includes(step.step) && !opened.has(step.step)
  }
  const kept = ordered.filter((item) => !isFolded(item))
  const folded = folding
    ? FOLDED_STEPS.flatMap((step) => {
        if (opened.has(step)) return []
        const count = ordered.filter((item) => item.step === step).length
        return count === 0 ? [] : [{ step, count }]
      })
    : []
  return {
    rows: kept.slice(0, limit),
    folded,
    more: Math.max(0, kept.length - limit),
  }
}
