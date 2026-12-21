import { Schema } from "effect"
import { Text } from "../values/Text.ts"
import { Trust } from "../values/Trust.ts"
import { VALUE_LIMITS, Value } from "../values/Value.ts"

/**
 * The step journal of a run (`runs/<run>.steps.jsonl` of the core): what a kind that works in
 * steps writes of each, so that a restart, the tree of the work and the run's page read them. The
 * core knows no workflow: a step is a key, a head and its values.
 */

/** A value with who wrote it. */
export const TrustedValue = Schema.Struct({ value: Value, trust: Trust })
export type TrustedValue = typeof TrustedValue.Type

/** Where a step stands. `sending`: a write about to leave, kept on disk before it does. */
export const RunStepState = Schema.Literals([
  "working",
  "sending",
  "needsMe",
  "waiting",
  "done",
  "failed",
  "skipped",
  "stopped",
])
export type RunStepState = typeof RunStepState.Type

/** The state of a step, without its values: under 4 KiB, written at each change. */
export const RunStepHead = Schema.Struct({
  /** Stable across restarts: `review`, `green[2].fix`, `threads[3].draft`. */
  key: Schema.String,
  /** The key of its block; `null` at the top. */
  parent: Schema.NullOr(Schema.String),
  title: Text,
  /** `4 findings`. */
  detail: Schema.NullOr(Text),
  state: RunStepState,
  /** The child run doing it. */
  run: Schema.NullOr(Schema.String),
  startedAt: Schema.Number,
  endedAt: Schema.NullOr(Schema.Number),
  error: Schema.NullOr(Text),
  /** A fingerprint of what it was asked, the action's digest included. */
  print: Schema.String,
  /** The run whose result it took. */
  keptFrom: Schema.NullOr(Schema.String),
  /** Its child's, once ended. */
  costUsd: Schema.NullOr(Schema.Number),
  /** An `if`: the case it took, read again on replay. */
  took: Schema.NullOr(Schema.String),
  /** Target fields read as it began, for a later `fresh`. */
  seen: Schema.NullOr(Schema.Record(Schema.String, Value)),
})
export type RunStepHead = typeof RunStepHead.Type

/** What a step was given (`inputs`, as it began) and what it gave (`outputs`, as it ended). */
export const RunStepValues = Schema.Struct({
  inputs: Schema.optionalKey(Schema.Record(Schema.String, TrustedValue)),
  outputs: Schema.optionalKey(Schema.Record(Schema.String, TrustedValue)),
})
export type RunStepValues = typeof RunStepValues.Type

/** One line of `runs/<run>.steps.jsonl`. The last head of a key wins; values are written once a side. */
export const StepLine = Schema.Union([
  Schema.Struct({ v: Schema.Literal(1), key: Schema.String, head: RunStepHead }),
  Schema.Struct({ v: Schema.Literal(1), key: Schema.String, values: RunStepValues }),
])
export type StepLine = typeof StepLine.Type

/** How far the items under a step went (`key[i].*`). */
export const RunStepProgress = Schema.Struct({
  done: Schema.Number,
  failed: Schema.Number,
  total: Schema.Number,
})
export type RunStepProgress = typeof RunStepProgress.Type

/** A head as served: `progress` is counted from the heads under it, never stored. */
export const RunStepView = Schema.Struct({
  ...RunStepHead.fields,
  /** Its `key`, as `KeyedChange` and `keyedAfter` want. */
  id: Schema.String,
  progress: Schema.NullOr(RunStepProgress),
})
export type RunStepView = typeof RunStepView.Type

/** What `ReadRunStep` gives: the step's head and its values. */
export const RunStepRead = Schema.Struct({ head: RunStepHead, values: RunStepValues })
export type RunStepRead = typeof RunStepRead.Type

/** The values of a step are over 256 KiB, or those of its run over 32 MiB: the step fails, with why. */
export class StepTooLarge extends Schema.TaggedError<StepTooLarge>()("StepTooLarge", {
  message: Text,
}) {}

/** The bytes a line of values may take (`VALUE_LIMITS.runInputsBytes`): 256 KiB. */
export const STEP_VALUES_LINE_BYTES = VALUE_LIMITS.runInputsBytes
/** The bytes the values of one run may take in all, heads aside: 32 MiB. */
export const STEP_VALUES_RUN_BYTES = 32 * 1024 * 1024
/** The bytes a head's line may take: 4 KiB. */
export const STEP_HEAD_BYTES = 4096

/** The keys `key` holds items under (`key[i]`, `key[i].*`), each with the index of its item. */
const itemsOf = (key: string): ReadonlyArray<{ readonly of: string; readonly index: string }> => {
  const found: Array<{ of: string; index: string }> = []
  const pattern = /\[(\d+)\](?=\.|$)/g
  for (let match = pattern.exec(key); match !== null; match = pattern.exec(key)) {
    found.push({ of: key.slice(0, match.index), index: match[1] ?? "" })
  }
  return found
}

/** The progress of every key that has items, from `heads`. */
const progressByKey = (
  heads: Iterable<Pick<RunStepHead, "key" | "state">>,
): ReadonlyMap<string, RunStepProgress> => {
  const items = new Map<string, Map<string, { ended: boolean; failed: boolean }>>()
  for (const head of heads) {
    for (const { of, index } of itemsOf(head.key)) {
      const under = items.get(of) ?? new Map<string, { ended: boolean; failed: boolean }>()
      const item = under.get(index) ?? { ended: true, failed: false }
      if (head.state === "failed") item.failed = true
      if (!isStepEnded(head.state)) item.ended = false
      under.set(index, item)
      items.set(of, under)
    }
  }
  const progress = new Map<string, RunStepProgress>()
  for (const [key, under] of items) {
    let done = 0
    let failed = 0
    for (const item of under.values()) {
      if (item.failed) failed += 1
      else if (item.ended) done += 1
    }
    progress.set(key, { done, failed, total: under.size })
  }
  return progress
}

/**
 * How far the items under `key` went, from the heads of its run: each `i` of the keys `key[i]`
 * and `key[i].*` is one item, failed when one of its heads failed, done when every one ended
 * otherwise; `null` when it has none. Pure.
 */
export const stepProgressOf = (
  key: string,
  heads: Iterable<Pick<RunStepHead, "key" | "state">>,
): RunStepProgress | null => progressByKey(heads).get(key) ?? null

/** Whether a step in `state` ended. */
export const isStepEnded = (state: RunStepState): boolean =>
  state === "done" || state === "failed" || state === "skipped" || state === "stopped"

/** Every head of a run as served, each with its `progress`. Pure. */
export const stepViewsOf = (
  heads: ReadonlyMap<string, RunStepHead>,
): ReadonlyMap<string, RunStepView> => {
  const progress = progressByKey(heads.values())
  return new Map(
    [...heads.values()].map((head) => [
      head.key,
      { ...head, id: head.key, progress: progress.get(head.key) ?? null },
    ]),
  )
}
