import { isEnded, type RunSummary, subjectKey } from "@daive/sdk/contracts"
import { LIMITS, type Step, type WorkflowDocument } from "./document.ts"
import type { Fate } from "./rpcs.ts"

/** Under this many ended runs with a cost, an action's cost is not told (`≈` is absent). */
export const ESTIMATE_RUNS = 3

/** How many of an action's last runs its average is made of. */
const LAST_RUNS = 10

/**
 * What each action costs on average, by its subject key: the last ended runs that say what they
 * cost, from `ESTIMATE_RUNS` of them on. Pure.
 */
export const historyOf = (runs: ReadonlyArray<RunSummary>): ReadonlyMap<string, number> => {
  const costs = new Map<string, Array<{ readonly at: number; readonly cost: number }>>()
  for (const run of runs) {
    if (!isEnded(run.status) || run.usage === null) continue
    const key = subjectKey(run.subject)
    const list = costs.get(key) ?? []
    list.push({ at: run.endedAt ?? run.updatedAt, cost: run.usage.costUsd })
    costs.set(key, list)
  }
  const history = new Map<string, number>()
  for (const [key, list] of costs) {
    if (list.length < ESTIMATE_RUNS) continue
    const last = list.toSorted((a, b) => b.at - a.at).slice(0, LAST_RUNS)
    history.set(key, last.reduce((sum, one) => sum + one.cost, 0) / last.length)
  }
  return history
}

export interface EstimateInput {
  /** What the next try keeps and runs, by step id: a kept step costs nothing. */
  readonly fates?: Readonly<Record<string, Fate>> | undefined
  /** How many items each `each` tries (`Reuse.items`); `null`: all of them. */
  readonly items?: number | null | undefined
  /** How many items each `each` had on the last try, by its id; 1 when it never ran. */
  readonly counts?: Readonly<Record<string, number>> | undefined
}

/**
 * What a try of `document` would cost, as the bench's `≈` says it: the average of each action it
 * runs (`historyOf`), an `each` as many times as it tries items, a `repeat` one turn, an `if` its
 * dearest case, a step kept nothing. `null` when an action that runs has no average yet: an
 * estimate that leaves a step out would say less than it costs. Functions, questions and waits
 * cost nothing. Pure.
 */
export const estimateOf = (
  document: WorkflowDocument,
  history: ReadonlyMap<string, number>,
  input: EstimateInput = {},
): number | null => {
  const fates = input.fates ?? {}
  const counts = input.counts ?? {}
  const items = input.items ?? null

  const ofSteps = (steps: ReadonlyArray<Step>): number | null => {
    let sum = 0
    for (const step of steps) {
      const one = ofStep(step)
      if (one === null) return null
      sum += one
    }
    return sum
  }

  const ofStep = (step: Step): number | null => {
    if (fates[step.id]?.fate === "kept") return 0
    switch (step.kind) {
      case "action":
        return history.get(step.action) ?? null
      case "function":
      case "code":
      case "event":
      case "ask":
      case "wait":
        return 0
      case "if": {
        const cases = [...step.cases.map((one) => one.steps), step.otherwise ?? []].map(ofSteps)
        if (cases.some((one) => one === null)) return null
        return Math.max(0, ...cases.map((one) => one ?? 0))
      }
      case "parallel": {
        let sum = 0
        for (const branch of step.branches) {
          const one = ofSteps(branch.steps)
          if (one === null) return null
          sum += one
        }
        return sum
      }
      case "each": {
        const one = ofSteps(step.steps)
        if (one === null) return null
        const had = counts[step.id] ?? 1
        const tried = items === null ? had : Math.min(items, had)
        return one * Math.min(Math.max(0, tried), LIMITS.items)
      }
      case "repeat":
        return ofSteps(step.steps)
    }
  }

  return ofSteps(document.steps)
}
