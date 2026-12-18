import {
  admit,
  type Expected,
  forecast,
  type GateRun,
  type HoldReason,
  isEnded,
  isStepIn,
  type PlanChange,
  placesOf,
  type QueueView,
  type RunSummary,
  type Text,
  typicalOf,
} from "@daive/sdk/contracts"
import { RunsWebMessages } from "../messages.ts"

/** A root that works: what its steps did, and around when it ends (`null`: no idea yet). */
export interface WorkingLine {
  readonly id: string
  readonly status: GateRun["status"]
  readonly startedAt: number | null
  /** Its steps, when it has some: how many ended, how many in all, how many wait. */
  readonly steps: { readonly done: number; readonly total: number; readonly waiting: number } | null
  readonly endsAt: number | null
}

/** A queued root: why it waits (the first reason first) and around when it starts. */
export interface WaitingLine {
  readonly id: string
  /** Its place in Up next, from 1; `null` in Needs my go-ahead. */
  readonly position: number | null
  readonly reasons: ReadonlyArray<HoldReason>
  /** `undefined`: past what the forecast plays. */
  readonly expected: Expected | undefined
  readonly note: Text | null
  readonly changes: ReadonlyArray<PlanChange>
}

/** The queue's block, as its three sections show it. */
export interface QueueSections {
  readonly working: ReadonlyArray<WorkingLine>
  /** The places taken now, of `atOnce`. */
  readonly taken: number
  readonly atOnce: number
  readonly approval: ReadonlyArray<WaitingLine>
  readonly upNext: ReadonlyArray<WaitingLine>
  /** Around when Up next is done; `null` when some line has no time. */
  readonly doneAt: number | null
  readonly paused: boolean
  readonly alonePaused: boolean
}

const isBusy = (run: GateRun) => run.status === "preparing" || run.status === "running"

/**
 * Around when the root `run` that works ends: its usual time from its start, and never sooner
 * than a tenth of it from now; `null` without a usual time. Pure.
 */
export const endOf = (
  run: GateRun,
  typicalMs: Readonly<Record<string, number>>,
  now: number,
): number | null => {
  const typical = typicalOf(typicalMs, run)
  return typical === null ? null : Math.max((run.startedAt ?? now) + typical, now + typical / 10)
}

/**
 * The queue's block from what `WatchQueue` sent, at `now`: the roots that work (those whose family
 * takes a place), what waits for my go-ahead, then Up next in the order the gate considers it, each
 * with its reasons (`admit`) and its time (`forecast`). Steps are never lines: they count under
 * their root. Pure.
 */
export const sectionsOf = (view: QueueView, now: number): QueueSections => {
  const { state, typicalMs } = view
  const byId = new Map(state.runs.map((run) => [run.id, run]))
  const isStep = isStepIn(byId)
  const { ancestorsOf, leaves } = placesOf(
    state.runs.map((run) => ({ id: run.id, parent: run.parent, busy: isBusy(run) })),
  )
  const rootOf = (id: string) => ancestorsOf(id).at(-1)?.id ?? id
  const working = new Set(leaves.map((leaf) => rootOf(leaf.id)))
  const stepsOf = (root: string) => {
    const under = state.runs.filter((run) => run.id !== root && rootOf(run.id) === root)
    if (under.length === 0) return null
    return {
      done: under.filter((run) => isEnded(run.status)).length,
      total: under.length,
      waiting: under.filter((run) => run.status === "queued").length,
    }
  }
  const { order, held } = admit(state, now)
  const expected = forecast(state, typicalMs, now)
  const waiting = order
    .map((id) => byId.get(id))
    .filter((run): run is GateRun => run !== undefined && !isStep(run))
  const lineOf = (run: GateRun, position: number | null): WaitingLine => ({
    id: run.id,
    position,
    reasons: held.get(run.id) ?? [],
    expected: expected.get(run.id),
    note: run.hold?.note ?? null,
    changes: run.hold?.changes ?? [],
  })
  const approval = waiting.filter((run) => run.hold?.approval === true)
  const upNext = waiting
    .filter((run) => run.hold?.approval !== true)
    .map((run, index) => lineOf(run, index + 1))
  const ends = upNext.map((line) => {
    const run = byId.get(line.id)
    const typical = run === undefined ? null : typicalOf(typicalMs, run)
    return line.expected?._tag === "At" && typical !== null ? line.expected.at + typical : null
  })
  return {
    working: state.runs
      .filter((run) => working.has(run.id))
      .sort((a, b) => (a.startedAt ?? a.createdAt) - (b.startedAt ?? b.createdAt))
      .map((run) => ({
        id: run.id,
        status: run.status,
        startedAt: run.startedAt,
        steps: stepsOf(run.id),
        endsAt: isBusy(run) ? endOf(run, typicalMs, now) : null,
      })),
    taken: leaves.length,
    atOnce: state.limits.atOnce,
    approval: approval.map((run) => lineOf(run, null)),
    upNext,
    doneAt:
      ends.length === 0 || ends.some((end) => end === null)
        ? null
        : Math.max(...(ends as Array<number>)),
    paused: state.limits.paused,
    alonePaused: state.limits.alonePaused,
  }
}

/** Whether a reason is one I hold the run by: it then shows no time. */
export const heldByMe = (reasons: ReadonlyArray<HoldReason>): boolean =>
  reasons.some(
    (reason) =>
      reason._tag === "Approval" ||
      reason._tag === "Unreachable" ||
      (reason._tag === "Paused" && reason.only === "all"),
  )

/** A folder's key as a sentence shows it: `api · fix/login`. Pure. */
export const folderLabelOf = (folder: string): string => folder.replace("#", " · ")

/** What a reason says of the runs it names, as the page knows them. */
export interface ReasonContext {
  /** The label of the run `id` (its action's), `null` when the page does not know it. */
  readonly labelOf: (id: string) => string | null
  /** The label of the first target of the run `id`, `null` for none or unknown. */
  readonly targetOf: (id: string) => string | null
  /** Whether the run `id` was cut (`interrupted`): it holds its folder until I resume or stop it. */
  readonly cut: (id: string) => boolean
}

/** The label of the first target of `run`, or `null`. */
export const targetLabelOf = (run: RunSummary | undefined): string | null =>
  run === undefined ? null : (Object.values(run.targets).flat()[0]?.label ?? null)

/**
 * Why the run `id` waits, in a sentence (`web.runs`): the run a reason names by its label, its
 * folder as `api · fix/login`. Pure.
 */
export const reasonText = (reason: HoldReason, id: string, context: ReasonContext): Text => {
  const text = RunsWebMessages.text
  switch (reason._tag) {
    case "Approval":
      return reason.note ?? text("reason.approval")
    case "KindMissing":
      return text("reason.kindMissing")
    case "Reloading":
      return text("reason.reloading", { plugin: reason.plugin })
    case "Paused":
      return text(reason.only === "all" ? "reason.paused" : "reason.alonePaused")
    case "Unreachable": {
      const target = context.targetOf(id)
      return target === null
        ? text("reason.unreachableIts")
        : text("reason.unreachable", { target })
    }
    case "Later":
      return reason.note === null
        ? text("reason.later", { at: reason.at })
        : text("reason.tryAgain", { at: reason.at })
    case "Quota":
      return text("reason.quota", { at: reason.resetsAt })
    case "Target": {
      const action = context.labelOf(reason.run)
      const target = context.targetOf(reason.run) ?? context.targetOf(id)
      return action === null
        ? text("reason.targetAnother")
        : target === null
          ? text("reason.targetIts", { action })
          : text("reason.target", { action, target })
    }
    case "Folder": {
      const action = context.labelOf(reason.run)
      const folder = folderLabelOf(reason.folder)
      if (action === null) return text("reason.folderAnother", { folder })
      return context.cut(reason.run)
        ? text("reason.folderCut", { action, folder })
        : text("reason.folder", { action, folder })
    }
    case "Slot":
      return reason.alone
        ? text("reason.slotAlone", { n: reason.working })
        : text("reason.slot", { n: reason.atOnce })
  }
}

/** The run a reason names, which its sentence then links to; `null` for none. */
export const reasonRun = (reason: HoldReason): string | null =>
  reason._tag === "Target" || reason._tag === "Folder" ? reason.run : null

/** The runs a restart cut that still hold their folder: roots, interrupted, not paused by me. */
export const cutByRestartOf = (runs: ReadonlyArray<RunSummary>): ReadonlyArray<RunSummary> =>
  runs.filter(
    (run) =>
      run.parent === null && run.status === "interrupted" && !run.paused && run.startedAt !== null,
  )
