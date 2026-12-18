import {
  admit,
  type Expected,
  forecast,
  type GateRun,
  type HoldReason,
  isEnded,
  isStepIn,
  type MoveTo,
  type PlanChange,
  placesOf,
  type QueueView,
  queuedRootsOf,
  type RunSummary,
  ranksFor,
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
  /** What starts alone is held until then, not paused; `null` otherwise. */
  readonly alonePausedUntil: number | null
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
    alonePausedUntil: state.limits.alonePausedUntil ?? null,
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
      if (reason.only === "all") return text("reason.paused")
      return reason.until === undefined
        ? text("reason.alonePaused")
        : text("reason.aloneHeld", { at: reason.until })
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
      return reason.yielding === null
        ? text("reason.quota", { at: reason.resetsAt })
        : text(
            reason.yielding.window === "session"
              ? "reason.quotaYieldSession"
              : "reason.quotaYieldWeek",
            {
              percent: Math.floor(reason.yielding.utilization),
              at: reason.resetsAt,
            },
          )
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

/**
 * The view as it would be once the queued roots `ids` went to `to`, their ranks written as the
 * gate writes them (`ranksFor`): what the forecast plays again while I drag. The same view when
 * `to` names a run that left. Pure.
 */
export const previewOf = (view: QueueView, ids: ReadonlyArray<string>, to: MoveTo): QueueView => {
  const ranks = ranksFor(queuedRootsOf(view.state.runs), ids, to)
  if (ranks === null || ranks.size === 0) return view
  return {
    ...view,
    state: {
      ...view.state,
      runs: view.state.runs.map((run) => {
        const rank = ranks.get(run.id)
        return rank === undefined || run.hold === null
          ? run
          : { ...run, hold: { ...run.hold, rank } }
      }),
    },
  }
}

/** Where moved rows of Up next go for the gate: after the row now above them, else at the top. */
export const moveToOf = (above: string | null): MoveTo =>
  above === null ? { _tag: "First" } : { _tag: "After", run: above }

/**
 * The move that turns the order `shown` into `order` (one row lifted to another place): the row and
 * where it goes, `null` when nothing moved. Two rows that swap places are the same move whichever
 * of them was lifted. Pure.
 */
export const moveOf = (
  shown: ReadonlyArray<string>,
  order: ReadonlyArray<string>,
): { readonly ids: ReadonlyArray<string>; readonly to: MoveTo } | null => {
  if (shown.length !== order.length || shown.every((id, place) => id === order[place])) return null
  for (const id of shown) {
    const rest = shown.filter((one) => one !== id)
    const other = order.filter((one) => one !== id)
    if (rest.length === other.length && rest.every((one, place) => one === other[place])) {
      const at = order.indexOf(id)
      return { ids: [id], to: moveToOf(at <= 0 ? null : (order[at - 1] as string)) }
    }
  }
  return null
}

/** How a line's time changes with a move: from, to, and which way (never by color alone). */
export interface Shift {
  readonly from: number
  readonly to: number
  readonly way: "sooner" | "later"
}

const MINUTE_MS = 60_000

/**
 * The lines whose time changes from `before` to `after` (two forecasts), as the page shows a time:
 * to the minute. A line with no time on either side is left out. Pure.
 */
export const shiftsOf = (
  before: ReadonlyMap<string, Expected>,
  after: ReadonlyMap<string, Expected>,
): ReadonlyMap<string, Shift> => {
  const shifts = new Map<string, Shift>()
  for (const [id, was] of before) {
    const now = after.get(id)
    if (was._tag !== "At" || now?._tag !== "At") continue
    const from = Math.floor(was.at / MINUTE_MS)
    const to = Math.floor(now.at / MINUTE_MS)
    if (from === to) continue
    shifts.set(id, { from: was.at, to: now.at, way: to < from ? "sooner" : "later" })
  }
  return shifts
}

/** What another family holds of a queued run: its folder, or the target of an `exclusive` action. */
export type HeldBy = Extract<HoldReason, { readonly _tag: "Folder" | "Target" }>

const isHeldBy = (reason: HoldReason): reason is HeldBy =>
  reason._tag === "Folder" || reason._tag === "Target"

/** What another family holds of a line, which Start now asks a second click for; `null`: none. */
export const startRiskOf = (reasons: ReadonlyArray<HoldReason>): HeldBy | null =>
  reasons.find(isHeldBy) ?? null

/** Whether Start now is offered on a line: not on one that waits for my yes, nor without its plugin. */
export const canStartNow = (reasons: ReadonlyArray<HoldReason>): boolean =>
  !reasons.some((reason) => reason._tag === "Approval" || reason._tag === "KindMissing")

/**
 * Why moving the run `id` changes nothing, as the moved view says it at `now`: another family
 * writes in its folder (or works on its target), until around when that family's root ends
 * (`null`: no idea). `null` when its time changes (`shift`), or when nothing of the kind holds it.
 * Pure.
 */
export const standstillOf = (
  moved: QueueView,
  id: string,
  shift: Shift | undefined,
  now: number,
): { readonly reason: HeldBy; readonly until: number | null } | null => {
  if (shift !== undefined) return null
  const reason = startRiskOf(admit(moved.state, now).held.get(id) ?? [])
  if (reason === null) return null
  const byId = new Map(moved.state.runs.map((run) => [run.id, run]))
  const { ancestorsOf } = placesOf(
    moved.state.runs.map((run) => ({ id: run.id, parent: run.parent, busy: isBusy(run) })),
  )
  const root = byId.get(ancestorsOf(reason.run).at(-1)?.id ?? reason.run)
  return {
    reason,
    until: root === undefined || !isBusy(root) ? null : endOf(root, moved.typicalMs, now),
  }
}

/**
 * Why moving a line changes nothing, in a sentence (`web.runs`): the run that holds it named by
 * `labelOf`, and until when. Pure.
 */
export const standstillText = (
  standstill: { readonly reason: HeldBy; readonly until: number | null },
  labelOf: (id: string) => string | null,
): Text => {
  const text = RunsWebMessages.text
  const action = labelOf(standstill.reason.run)
  const at = standstill.until
  if (action === null) return text("queue.standstill")
  if (standstill.reason._tag === "Folder") {
    return at === null
      ? text("queue.standstillFolderUnknown", { action })
      : text("queue.standstillFolder", { action, at })
  }
  return at === null
    ? text("queue.standstillTargetUnknown", { action })
    : text("queue.standstillTarget", { action, at })
}

/** More neighbours of one batch than this in Up next fold into one line. */
export const FOLD_AFTER = 3

/** How far a batch went: its runs ended, under way, still queued. */
export interface BatchCounts {
  readonly done: number
  readonly working: number
  readonly waiting: number
}

/** A line of Up next: one run, or the neighbours of one batch folded into one. */
export type UpNextEntry =
  | { readonly _tag: "Line"; readonly key: string; readonly line: WaitingLine }
  | {
      readonly _tag: "Batch"
      readonly key: string
      readonly group: string
      /** Its lines, in their order: what a move of the folded line moves. */
      readonly lines: ReadonlyArray<WaitingLine>
      readonly counts: BatchCounts
    }

/** What `groupsOf` reads of a run: its batch, and how far it went. */
export interface GroupMember {
  readonly id: string
  readonly group: string | null
  readonly status: RunSummary["status"]
}

/**
 * Up next as it shows: more than `FOLD_AFTER` neighbours launched in one batch (`Run.group`) fold
 * into one line, which tells how far the whole batch went (`members`, every run the page knows);
 * any other line stays as it is. Pure.
 */
export const groupsOf = (
  lines: ReadonlyArray<WaitingLine>,
  members: ReadonlyArray<GroupMember>,
): ReadonlyArray<UpNextEntry> => {
  const groupOf = new Map(members.map((run) => [run.id, run.group]))
  const countsOf = (group: string): BatchCounts => {
    const of = members.filter((run) => run.group === group)
    return {
      done: of.filter((run) => isEnded(run.status)).length,
      working: of.filter((run) => !isEnded(run.status) && run.status !== "queued").length,
      waiting: of.filter((run) => run.status === "queued").length,
    }
  }
  const entries: Array<UpNextEntry> = []
  let at = 0
  while (at < lines.length) {
    const first = lines[at] as WaitingLine
    const group = groupOf.get(first.id) ?? null
    let end = at + 1
    while (group !== null && end < lines.length) {
      const next = lines[end] as WaitingLine
      if (groupOf.get(next.id) !== group) break
      end += 1
    }
    if (group !== null && end - at > FOLD_AFTER) {
      entries.push({
        _tag: "Batch",
        key: `batch:${group}:${first.id}`,
        group,
        lines: lines.slice(at, end),
        counts: countsOf(group),
      })
      at = end
    } else {
      entries.push({ _tag: "Line", key: first.id, line: first })
      at += 1
    }
  }
  return entries
}

/** The runs an entry of Up next stands for, in their order. Pure. */
export const idsOfEntry = (entry: UpNextEntry): ReadonlyArray<string> =>
  entry._tag === "Line" ? [entry.line.id] : entry.lines.map((line) => line.id)

/** The runs of the entries `keys` (an order of Up next as it shows), in that order. Pure. */
export const idsOfKeys = (
  entries: ReadonlyArray<UpNextEntry>,
  keys: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const byKey = new Map(entries.map((entry) => [entry.key, entry]))
  return keys.flatMap((key) => {
    const entry = byKey.get(key)
    return entry === undefined ? [] : idsOfEntry(entry)
  })
}

/**
 * The move of runs the gate makes of a move of entries: the runs of `moving`, after the last run
 * of the entry above them (`above`), else at the top. Pure.
 */
export const entryMoveOf = (
  entries: ReadonlyArray<UpNextEntry>,
  moving: ReadonlyArray<string>,
  above: string | null,
): { readonly ids: ReadonlyArray<string>; readonly to: MoveTo } => {
  const last = above === null ? undefined : idsOfKeys(entries, [above]).at(-1)
  return { ids: idsOfKeys(entries, moving), to: moveToOf(last ?? null) }
}
