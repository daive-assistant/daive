import { isEnded, type RunSummary, subjectKey, WORKSPACE_KIND } from "@daive/sdk/contracts"
import { foldText } from "@daive/sdk/ui"
import type { QueryCodec } from "@daive/sdk/web"
import type { AgentEntry } from "../../shared/rpcs.ts"

/** The kind of action the plugin brings, as runs name it: a run of `fix-ci` is `agent:fix-ci`. */
export const AGENT_KIND = "agent"

/** A kind chip of the filters: `null` stands for "Workspace" (agents with no binding). */
export type KindFilter = string | null

/** What the list of agents is filtered by. */
export interface ListFilter {
  readonly query: string
  /** Kinds to keep; empty: all. */
  readonly kinds: ReadonlyArray<KindFilter>
  /** Only agents with problems. */
  readonly withIssues: boolean
}

export const NO_FILTER: ListFilter = { query: "", kinds: [], withIssues: false }

export const isFiltered = (filter: ListFilter): boolean =>
  filter.query.trim() !== "" || filter.kinds.length > 0 || filter.withIssues

/**
 * The kinds an agent plugs onto; `[null]` for one launched on a workspace (no binding, or the
 * `workspace` kind itself, which is the same chip). A file that is not an agent plugs onto none.
 */
export const kindsOfEntry = (entry: AgentEntry): ReadonlyArray<KindFilter> => {
  if (entry.document === null) return []
  const kinds = [
    ...new Set(
      entry.document.bindings.map((one) => (one.kind === WORKSPACE_KIND ? null : one.kind)),
    ),
  ]
  return kinds.length === 0 ? [null] : kinds
}

/** What the search reads of an agent: its key, title, description, instructions and inputs. */
const haystackOf = (entry: AgentEntry): string =>
  foldText(
    [
      entry.name,
      entry.document?.label ?? "",
      entry.document?.description ?? "",
      entry.document?.instructions ?? "",
      ...(entry.document?.inputs.map((one) => one.name) ?? []),
    ].join("\n"),
  )

/** The title of an agent as the list shows it: its label, or its key when it has none. */
export const titleOf = (entry: AgentEntry): string =>
  entry.document === null || entry.document.label.trim() === "" ? entry.name : entry.document.label

/** The agents `filter` keeps, sorted by title, accents and case aside. */
export const filterAgents = (
  entries: ReadonlyArray<AgentEntry>,
  filter: ListFilter,
): ReadonlyArray<AgentEntry> => {
  const words = foldText(filter.query).split(/\s+/).filter(Boolean)
  return entries
    .filter((entry) => !filter.withIssues || entry.issues.length > 0)
    .filter(
      (entry) =>
        filter.kinds.length === 0 ||
        kindsOfEntry(entry).some((kind) => filter.kinds.includes(kind)),
    )
    .filter((entry) => {
      if (words.length === 0) return true
      const haystack = haystackOf(entry)
      return words.every((word) => haystack.includes(word))
    })
    .toSorted((a, b) => titleOf(a).localeCompare(titleOf(b), undefined, { sensitivity: "base" }))
}

/** Every kind chip the list offers: the kinds its agents use, then "Workspace" if any has none. */
export const kindChips = (entries: ReadonlyArray<AgentEntry>): ReadonlyArray<KindFilter> => {
  const kinds = new Set<string>()
  let anywhere = false
  for (const entry of entries) {
    for (const kind of kindsOfEntry(entry)) {
      if (kind === null) anywhere = true
      else kinds.add(kind)
    }
  }
  return [...[...kinds].toSorted(), ...(anywhere ? [null] : [])]
}

/**
 * How many agents each kind chip keeps, `null` ("Workspace") included, in the order of
 * `kindChips`: the same order whatever the agents' order.
 */
export const kindCounts = (entries: ReadonlyArray<AgentEntry>): ReadonlyMap<KindFilter, number> => {
  const counts = new Map<KindFilter, number>()
  for (const kind of kindChips(entries)) {
    counts.set(kind, entries.filter((entry) => kindsOfEntry(entry).includes(kind)).length)
  }
  return counts
}

/** How many agents have problems. */
export const issueCount = (entries: ReadonlyArray<AgentEntry>): number =>
  entries.filter((entry) => entry.issues.length > 0).length

/** The filter of the list as the address keeps it: `?q=&kind=&issues=1`. */
export const filterOfQuery = (query: URLSearchParams): ListFilter => ({
  query: query.get("q") ?? "",
  kinds: query.getAll("kind").map((kind) => (kind === WORKSPACE_KIND ? null : kind)),
  withIssues: query.get("issues") === "1",
})

/** The query of `filter`, without `?`; empty for none. */
export const queryOfFilter = (filter: ListFilter): string => {
  const query = new URLSearchParams()
  if (filter.query !== "") query.set("q", filter.query)
  for (const kind of filter.kinds) query.append("kind", kind ?? WORKSPACE_KIND)
  if (filter.withIssues) query.set("issues", "1")
  return query.toString()
}

/** The list's filter in its route. */
export const FILTER_CODEC: QueryCodec<ListFilter> = {
  decode: filterOfQuery,
  encode: (filter) => {
    const text = queryOfFilter(filter)
    return text === "" ? "" : `?${text}`
  },
}

/** What the runs of an agent say: `null` where there is nothing to tell. */
export interface RunStats {
  readonly count: number
  /** Runs that ended (succeeded, failed, cancelled). */
  readonly ended: number
  /** Ended runs whose verdict Claude declared OK, over ended runs. */
  readonly okRate: number | null
  readonly medianDurationMs: number | null
  readonly meanCostUsd: number | null
}

const median = (values: ReadonlyArray<number>): number | null => {
  if (values.length === 0) return null
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? null)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2
}

export const statsOf = (runs: ReadonlyArray<RunSummary>): RunStats => {
  const ended = runs.filter((run) => isEnded(run.status))
  const usages = runs.flatMap((run) => (run.usage === null ? [] : [run.usage]))
  return {
    count: runs.length,
    ended: ended.length,
    okRate:
      ended.length === 0
        ? null
        : ended.filter((run) => run.result?.verdict === "ok").length / ended.length,
    medianDurationMs: median(usages.map((usage) => usage.durationMs)),
    meanCostUsd:
      usages.length === 0
        ? null
        : usages.reduce((sum, usage) => sum + usage.costUsd, 0) / usages.length,
  }
}

/** The runs of each agent, latest first, by the agent's key. */
export const runsByAgent = (
  runs: ReadonlyArray<RunSummary>,
): ReadonlyMap<string, ReadonlyArray<RunSummary>> => {
  const map = new Map<string, Array<RunSummary>>()
  for (const run of runs.toSorted((a, b) => b.createdAt - a.createdAt)) {
    if (run.subject.kind !== AGENT_KIND) continue
    const list = map.get(run.subject.name)
    if (list === undefined) map.set(run.subject.name, [run])
    else list.push(run)
  }
  return map
}

/** The runs list of the app, filtered on the agent `name`: `/runs?action=agent:fix-ci`. */
export const runsHref = (name: string): string =>
  `/runs?action=${subjectKey({ kind: AGENT_KIND, name })}`
