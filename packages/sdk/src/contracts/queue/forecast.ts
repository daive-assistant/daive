import { Schema } from "effect"
import { admit, isStepIn } from "./admit.ts"
import { placesOf } from "./places.ts"
import type { GateRun, GateState } from "./Queue.ts"

/** When a queued run should start: around `at`, when I say so (`Mine`), or nobody can tell. */
export const Expected = Schema.TaggedUnion({
  At: { at: Schema.Number },
  Mine: {},
  Unknown: {},
})
export type Expected = typeof Expected.Type

/** The queued roots a forecast plays; those after them are `Unknown`. */
export const FORECAST_ROOTS = 50

/** The typical duration of a run: its action's, else its kind's (`agent:`), else none. */
export const typicalOf = (
  typicalMs: Readonly<Record<string, number>>,
  run: GateRun,
): number | null => typicalMs[run.subject] ?? typicalMs[`${run.kind}:`] ?? null

const isBusy = (run: GateRun) => run.status === "preparing" || run.status === "running"

/**
 * Plays `admit` forward: what starts, when, if everything takes its usual time. One entry per
 * queued root; a queued step is not foreseen (its root counts it).
 *
 * 1. The queued steps are left out, and the queued roots after the first `FORECAST_ROOTS`.
 * 2. Each root that works ends at `max(startedAt + typical, now + typical / 10)`; one that waits,
 *    was interrupted or has no typical duration has no end.
 * 3. While `admit` starts one at `t`: it is `At { t }`, works from `t`, ends at `t + typical`.
 * 4. `t` moves to the next end, `notBefore`, `quotaUntil` or the end of `quotaYield` strictly after
 *    it, and what ended leaves with its steps; with none, the play stops.
 * 5. What waits for my yes is `Mine`; the rest, `Unknown`.
 */
export const forecast = (
  state: GateState,
  typicalMs: Readonly<Record<string, number>>,
  now: number,
): ReadonlyMap<string, Expected> => {
  const isStep = isStepIn(new Map(state.runs.map((run) => [run.id, run])))
  const withoutSteps = state.runs.filter((run) => !(run.status === "queued" && isStep(run)))
  const roots = admit({ ...state, runs: withoutSteps }, now).order
  const played = new Set(roots.slice(0, FORECAST_ROOTS))
  let runs: ReadonlyArray<GateRun> = withoutSteps.filter(
    (run) => run.status !== "queued" || played.has(run.id),
  )
  const result = new Map<string, Expected>()
  const ends = new Map<string, number>()
  const { ancestorsOf } = placesOf(
    runs.map((run) => ({ id: run.id, parent: run.parent, busy: false })),
  )
  for (const run of runs) {
    const typical = typicalOf(typicalMs, run)
    if (isBusy(run) && ancestorsOf(run.id).length === 0 && typical !== null) {
      ends.set(run.id, Math.max((run.startedAt ?? now) + typical, now + typical / 10))
    }
  }
  let t = now
  for (;;) {
    let start = admit({ ...state, runs }, t).start
    while (start !== null) {
      const id = start
      const at = t
      result.set(id, { _tag: "At", at })
      runs = runs.map((run) => {
        if (run.id !== id) return run
        const typical = typicalOf(typicalMs, run)
        if (typical !== null) ends.set(id, at + typical)
        return { ...run, status: "running", startedAt: at, updatedAt: at, hold: null }
      })
      start = admit({ ...state, runs }, t).start
    }
    const after = t
    const later = [
      ...ends.values(),
      ...runs.flatMap((run) =>
        run.status === "queued" && run.hold !== null && run.hold.notBefore !== null
          ? [run.hold.notBefore]
          : [],
      ),
      ...(state.limits.quotaUntil === null ? [] : [state.limits.quotaUntil]),
      ...(state.limits.quotaYield === null ? [] : [state.limits.quotaYield.until]),
    ].filter((at) => at > after)
    if (later.length === 0) break
    t = Math.min(...later)
    // What ended leaves, with every run under it.
    const ended = new Set([...ends].filter(([, end]) => end <= t).map(([id]) => id))
    if (ended.size > 0) {
      const tree = placesOf(runs.map((run) => ({ id: run.id, parent: run.parent, busy: false })))
      runs = runs.filter(
        (run) => !ended.has(run.id) && !tree.ancestorsOf(run.id).some((one) => ended.has(one.id)),
      )
      const left = new Set(runs.map((run) => run.id))
      for (const id of [...ends.keys()]) if (!left.has(id)) ends.delete(id)
    }
  }
  for (const id of roots) {
    if (result.has(id)) continue
    const run = state.runs.find((one) => one.id === id)
    result.set(
      id,
      played.has(id) && run?.hold?.approval === true ? { _tag: "Mine" } : { _tag: "Unknown" },
    )
  }
  return result
}
