import { Schema } from "effect"
import { isStepIn, rankOf } from "./admit.ts"
import type { GateRun } from "./Queue.ts"

/** Where runs go in the queue: at its top, at its end, or beside a run of it. */
export const MoveTo = Schema.TaggedUnion({
  First: {},
  Last: {},
  Before: { run: Schema.String },
  After: { run: Schema.String },
})
export type MoveTo = typeof MoveTo.Type

/** Under this gap between two ranks, the whole queue is numbered again. */
export const RANK_GAP = 1e-6

/**
 * Where a new root goes, `queue` being the queued roots in their order: mine after my last, what
 * starts alone at the end.
 */
export const placeOfNew = (queue: ReadonlyArray<GateRun>, alone: boolean): MoveTo => {
  if (alone) return { _tag: "Last" }
  const last = queue.findLast((run) => run.parent === null && !run.alone)
  return last === undefined ? { _tag: "First" } : { _tag: "After", run: last.id }
}

/**
 * The queued roots of `runs` (an orphan step is one), in the order of their ranks: what a move
 * reorders, on the server as on the page.
 */
export const queuedRootsOf = (runs: ReadonlyArray<GateRun>): ReadonlyArray<GateRun> => {
  const isStep = isStepIn(new Map(runs.map((run) => [run.id, run])))
  return runs
    .filter((run) => run.status === "queued" && !isStep(run))
    .sort((a, b) => rankOf(a) - rankOf(b) || a.createdAt - b.createdAt)
}

const byRank = (a: GateRun, b: GateRun) =>
  rankOf(a) - rankOf(b) || a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/**
 * The ranks to write so that `ids` go to `to`, in the order they had, `queue` being the queued
 * roots: the moved runs alone as a rule, each between its new neighbours; the whole queue, from its
 * lowest rank one by one, when no number is left between two (`RANK_GAP`, or what a number can
 * tell). `null`: the run named by `to` left the queue. An id that is not in the queue is left out.
 */
export const ranksFor = (
  queue: ReadonlyArray<GateRun>,
  ids: ReadonlyArray<string>,
  to: MoveTo,
): ReadonlyMap<string, number> | null => {
  const moving = new Set(ids)
  const ordered = [...queue].sort(byRank)
  const moved = ordered.filter((run) => moving.has(run.id))
  const rest = ordered.filter((run) => !moving.has(run.id))
  const at = (() => {
    switch (to._tag) {
      case "First":
        return 0
      case "Last":
        return rest.length
      case "Before":
      case "After": {
        const index = rest.findIndex((run) => run.id === to.run)
        if (index === -1) return moved.some((run) => run.id === to.run) ? "itself" : null
        return to._tag === "Before" ? index : index + 1
      }
    }
  })()
  if (at === null) return null
  // Beside itself, or nothing to move: nothing changes.
  if (at === "itself" || moved.length === 0) return new Map()
  const low = at > 0 ? rankOf(rest[at - 1] as GateRun) : null
  const high = at < rest.length ? rankOf(rest[at] as GateRun) : null
  // Alone in the queue: their order is already theirs.
  if (low === null && high === null) return new Map()
  const count = moved.length
  const step = low !== null && high !== null ? (high - low) / (count + 1) : 1
  const ranks = moved.map((_, index) =>
    low === null
      ? (high as number) - (count - index)
      : high === null
        ? low + index + 1
        : low + step * (index + 1),
  )
  const fits =
    step >= RANK_GAP &&
    ranks.every(
      (rank, index) =>
        rank > (index === 0 ? (low ?? Number.NEGATIVE_INFINITY) : (ranks[index - 1] as number)) &&
        rank < (high ?? Number.POSITIVE_INFINITY),
    )
  if (fits) return new Map(moved.map((run, index) => [run.id, ranks[index] as number]))
  // No number left between two: the whole queue, in its new order, one by one.
  const all = [...rest.slice(0, at), ...moved, ...rest.slice(at)]
  const base = Math.floor(Math.min(...ordered.map(rankOf)))
  return new Map(all.map((run, index) => [run.id, base + index]))
}
