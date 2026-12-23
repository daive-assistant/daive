/**
 * The list of my loops, pure: which group each run is in, what a search keeps, and what its line
 * says of its rounds. No React.
 */
import { isEnded, isWaitForMe, type RunSummary, WORKSPACE_KIND } from "@daive/sdk/contracts"
import { oneOfParam, paramsOf, type QueryCodec, searchOf } from "@daive/sdk/web"
import { UNNAMED } from "../../shared/document.ts"
import type { LoopView } from "../../shared/loop.ts"
import type { LoopEntry, LoopRunHead } from "../../shared/rpcs.ts"
import type { Until } from "../../shared/until.ts"
import { valueText } from "./pulse.ts"

/** Whether a loop asks something of me: itself, or as a step whose parent carries its wait. */
export const asksMe = (run: Pick<RunSummary, "waitingForMe" | "parent" | "waits">): boolean =>
  run.waitingForMe || (run.parent !== null && run.waits.some(isWaitForMe))

/** Where a run is listed: it waits for me, it goes on (or I paused it), it is over. */
export type RunGroup = "waiting" | "working" | "finished"

export const groupOf = (
  run: Pick<RunSummary, "waitingForMe" | "parent" | "waits" | "status">,
): RunGroup => (asksMe(run) ? "waiting" : isEnded(run.status) ? "finished" : "working")

/** What the list shows: everything, one group of runs, or the loops I keep. */
export const SHOWS = ["all", "waiting", "working", "kept", "finished"] as const
export type Show = (typeof SHOWS)[number]

export interface ListQuery {
  readonly show: Show
  readonly search: string
}

/** The list's state in its address: `?show=waiting&q=tests`. */
export const LIST_CODEC: QueryCodec<ListQuery> = {
  decode: (params) => ({
    show: oneOfParam(params, "show", SHOWS) ?? "all",
    search: params.get("q") ?? "",
  }),
  encode: ({ show, search }) =>
    searchOf(paramsOf({ show: show === "all" ? null : show, q: search })),
}

/** A run and what it was launched with (`undefined` until it is read). */
export interface LoopRow {
  readonly run: RunSummary
  readonly head: LoopRunHead | undefined
}

export const rowsOf = (
  runs: ReadonlyArray<RunSummary>,
  heads: ReadonlyArray<LoopRunHead>,
): ReadonlyArray<LoopRow> => {
  const byRun = new Map(heads.map((head) => [head.run, head]))
  return runs.map((run) => ({ run, head: byRun.get(run.id) }))
}

/** Every word of `search` is somewhere in `texts`, whatever the case. */
const matches = (search: string, texts: ReadonlyArray<string | null | undefined>): boolean => {
  const all = texts.join("\n").toLowerCase()
  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => all.includes(word))
}

/** The rows `search` keeps: its goal, its check, its name, what it runs on. */
export const searchRows = (rows: ReadonlyArray<LoopRow>, search: string): ReadonlyArray<LoopRow> =>
  rows.filter(({ run, head }) =>
    matches(search, [
      head?.goal,
      head?.check,
      nameOf(run),
      run.placement.workspace,
      ...Object.values(run.targets)
        .flat()
        .map((target) => target.label),
    ]),
  )

/** The loops I keep that `search` keeps: name, goal, check. */
export const searchLoops = (
  loops: ReadonlyArray<LoopEntry>,
  search: string,
): ReadonlyArray<LoopEntry> =>
  loops.filter((loop) =>
    matches(search, [loop.name, loop.document?.label, loop.document?.goal, loop.document?.check]),
  )

/** The label of the loop I keep a run is one of; `null` for a loop I did not keep. */
export const nameOf = (run: Pick<RunSummary, "subject" | "label">): string | null =>
  // A loop I keep is named by me: its label is my words, as they are.
  run.subject.name !== UNNAMED && "literal" in run.label ? run.label.literal : null

/**
 * The workspace a new loop starts in, before I choose: the only one, else that of my last loop (of
 * `runs`, the latest first) still there; `null`: I choose.
 */
export const usualWorkspace = (
  workspaces: ReadonlyArray<string>,
  runs: ReadonlyArray<Pick<RunSummary, "placement">>,
): string | null =>
  workspaces.length === 1
    ? (workspaces[0] ?? null)
    : (runs
        .map((run) => run.placement.workspace)
        .find((workspace) => workspace !== null && workspaces.includes(workspace)) ?? null)

/** The first line of a goal, as a title. */
export const titleOf = (goal: string): string => goal.trim().split("\n")[0]?.trim() ?? ""

/**
 * The form of a new loop can start it again: it works on a workspace. One on anything else (a merge
 * request) is started again from its run's page, which keeps its target.
 */
export const startsAgainHere = (run: Pick<RunSummary, "status" | "targets">): boolean =>
  isEnded(run.status) &&
  Object.values(run.targets)
    .flat()
    .every((target) => target.kind === WORKSPACE_KIND)

/** The number of a loop on its line: where it started, where it is; `null` without one. */
export const progressOf = (
  loop: LoopView,
  until: Until | null,
): { readonly from: string | null; readonly to: string; readonly goal: string } | null => {
  if (until === null) return null
  const values = loop.beats.flatMap((beat) =>
    beat._tag === "Round" && beat.measure?.value != null ? [beat.measure.value] : [],
  )
  const first = values[0]
  const last = values.at(-1)
  if (first === undefined || last === undefined) return null
  return {
    from: values.length < 2 || first === last ? null : String(first),
    to: valueText(until, last),
    goal: String(until.goal),
  }
}
