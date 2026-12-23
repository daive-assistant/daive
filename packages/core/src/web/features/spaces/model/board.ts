import {
  isEnded,
  type RunSummary,
  type SpaceFollow,
  type SpaceTarget,
  type StageInfo,
  type TargetKindInfo,
  type Text,
  targetKey,
} from "@daive/sdk/contracts"

/**
 * What a space holds, as its list shows it: the targets it follows by the stage they are at, each
 * with those linked to it under it (an issue, then its merge requests, whoever wrote them). It
 * names no plugin: the stages and the views are those the kinds declare. Pure.
 */

export interface BoardRow {
  readonly key: string
  readonly item: SpaceTarget
  /** The blocks that hold it back (`StageInfo.block`): a conflict, a failed pipeline. */
  readonly blocks: ReadonlyArray<StageInfo>
  readonly linked: ReadonlyArray<LinkedRow>
  /** What works on it now, or on what is under it. */
  readonly runs: ReadonlyArray<RunSummary>
}

export interface LinkedRow {
  readonly key: string
  readonly item: SpaceTarget
  readonly stage: StageInfo | null
  readonly blocks: ReadonlyArray<StageInfo>
  readonly guessed: boolean
}

export interface BoardGroup {
  /** `<kind>:<stage id>`. */
  readonly id: string
  readonly kind: string
  /** `null`: its kind says no stage of these now. */
  readonly stage: StageInfo | null
  readonly rows: ReadonlyArray<BoardRow>
}

/** `all`, `nobody` (nobody has it) or `view:<id>`: a view its kinds declare, by its id. */
export type BoardFilter = string

export interface BoardQuery {
  readonly filter: BoardFilter
  /** One kind alone, each of its targets a row; `null`: every kind, one under the other. */
  readonly kind: string | null
  readonly text: string
}

export const EVERYTHING: BoardQuery = { filter: "all", kind: null, text: "" }

type Kinds = ReadonlyArray<Pick<TargetKindInfo, "kind" | "stages" | "views">>

const stagesOf = (kinds: Kinds, item: SpaceTarget) => {
  const infos = kinds.find((one) => one.kind === item.target.ref.kind)?.stages ?? []
  const now = item.target.stages.flatMap((id) => infos.find((one) => one.id === id) ?? [])
  // Only held back: that is where it is.
  const stage = now.find((one) => one.block !== true) ?? now[0] ?? null
  return { stage, blocks: now.filter((one) => one.block === true && one !== stage) }
}

/** The kind a space is about: the first it follows whole, else the first it follows. */
export const leadKindOf = (follows: ReadonlyArray<SpaceFollow>): string | null => {
  const whole = follows.find(
    (follow) => follow._tag === "View" || (follow._tag === "Group" && follow.only === "all"),
  )
  const [first] = follows
  const lead = whole ?? first
  return lead === undefined ? null : lead._tag === "Target" ? lead.ref.kind : lead.kind
}

const passes = (item: SpaceTarget, filter: BoardFilter): boolean =>
  filter === "all" ||
  (filter === "nobody"
    ? item.target.who === undefined
    : item.target.views?.some((view) => `view:${view}` === filter) === true)

const matches = (item: SpaceTarget, words: ReadonlyArray<string>): boolean => {
  const said = `${item.target.label} ${item.target.title} ${item.target.who ?? ""}`.toLowerCase()
  return words.every((word) => said.includes(word))
}

/**
 * The filters worth offering on `targets`, each with how many pass it: those at 0 are left out. A
 * view several kinds declare (« mine ») is one filter, named as the first of `kinds` names it.
 */
export const filtersOf = (
  targets: ReadonlyArray<SpaceTarget>,
  kinds: Kinds,
): ReadonlyArray<{
  readonly id: BoardFilter
  readonly label: Text | null
  readonly count: number
}> => {
  const labels = new Map<string, Text>()
  for (const { views } of kinds) {
    for (const view of views) {
      if (view.custom !== true && !labels.has(view.id)) labels.set(view.id, view.label)
    }
  }
  const count = (filter: BoardFilter) => targets.filter((item) => passes(item, filter)).length
  return [
    { id: "all", label: null, count: targets.length },
    ...[...labels].map(([id, label]) => ({
      id: `view:${id}`,
      label,
      count: count(`view:${id}`),
    })),
    { id: "nobody", label: null, count: count("nobody") },
  ].filter((one) => one.id === "all" || one.count > 0)
}

/** The kinds `targets` are of, in the order they come. */
export const kindsIn = (targets: ReadonlyArray<SpaceTarget>): ReadonlyArray<string> => [
  ...new Set(targets.map((item) => item.target.ref.kind)),
]

/** Whether `run` still needs someone: under way, or over and waiting for me. */
export const isLive = (run: Pick<RunSummary, "status" | "waitingForMe">): boolean =>
  !isEnded(run.status) || run.waitingForMe

/**
 * The list of a space. A target of another kind than the one the space is about goes under what it
 * is linked to, under each when there are several; alone, it is a row of its own. A row shows when
 * it or something under it passes the filter and the words typed.
 */
export const boardOf = (
  space: {
    readonly targets: ReadonlyArray<SpaceTarget>
    readonly runs: ReadonlyArray<RunSummary>
    readonly lead: string | null
  },
  kinds: Kinds,
  query: BoardQuery,
): ReadonlyArray<BoardGroup> => {
  const byKey = new Map(space.targets.map((item) => [targetKey(item.target.ref), item] as const))
  const under = new Map<string, Array<LinkedRow>>()
  const nested = new Set<string>()
  if (query.kind === null) {
    const isLead = (key: string) => {
      const item = byKey.get(key)
      return item?.followed === true && item.target.ref.kind === space.lead
    }
    /** Under which rows a target goes, each with whether the link is a guess. */
    const parentsOf = (key: string): ReadonlyMap<string, boolean> => {
      const item = byKey.get(key)
      const found = new Map<string, boolean>()
      if (item === undefined || isLead(key)) return found
      for (const link of item.linkedTo) {
        const guessed = link.certainty === "guessed"
        if (isLead(link.key)) found.set(link.key, guessed)
        else if (byKey.has(link.key) && !item.followed) {
          // Linked to something that is itself under a row: with it, there.
          const above = byKey.get(link.key)?.linkedTo.filter((one) => isLead(one.key)) ?? []
          if (above.length === 0) found.set(link.key, guessed)
          for (const one of above) found.set(one.key, guessed || one.certainty === "guessed")
        }
      }
      return found
    }
    for (const [key, item] of byKey) {
      const parents = parentsOf(key)
      if (parents.size === 0) continue
      nested.add(key)
      for (const [parent, guessed] of parents) {
        const rows = under.get(parent) ?? []
        rows.push({ key, item, guessed, ...stagesOf(kinds, item) })
        under.set(parent, rows)
      }
    }
  }
  const words = query.text.toLowerCase().split(/\s+/).filter(Boolean)
  const shows = (item: SpaceTarget) => passes(item, query.filter) && matches(item, words)
  const groups = new Map<string, { kind: string; stage: StageInfo | null; rows: Array<BoardRow> }>()
  for (const [key, item] of byKey) {
    const { kind } = item.target.ref
    if (nested.has(key) || (query.kind !== null && query.kind !== kind)) continue
    const linked = under.get(key) ?? []
    if (!shows(item) && !linked.some((one) => shows(one.item))) continue
    const { stage, blocks } = stagesOf(kinds, item)
    const about = new Set([key, ...linked.map((one) => one.key)])
    const runs = space.runs.filter(
      (run) =>
        isLive(run) &&
        [...Object.values(run.targets).flat(), ...run.produced].some((ref) =>
          about.has(targetKey(ref)),
        ),
    )
    const id = `${kind}:${stage?.id ?? ""}`
    const group = groups.get(id) ?? { kind, stage, rows: [] }
    group.rows.push({ key, item, blocks, linked, runs })
    groups.set(id, group)
  }
  // The kinds as they come, the lead first; in each, its stages in the order it declares them.
  const order = [...new Set([space.lead, ...kindsIn(space.targets)])]
  const rank = (group: { kind: string; stage: StageInfo | null }) => {
    const stages = kinds.find((one) => one.kind === group.kind)?.stages ?? []
    const at = stages.findIndex((one) => one.id === group.stage?.id)
    return order.indexOf(group.kind) * 1_000 + (at === -1 ? 999 : at)
  }
  return [...groups].map(([id, group]) => ({ id, ...group })).toSorted((a, b) => rank(a) - rank(b))
}
