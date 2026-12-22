import {
  aloneHeldUntil,
  type Claims,
  type GateLimits,
  type GateRun,
  type GateState,
  isEnded,
  isLiteral,
  type PlanChange,
  type Preferences,
  type QuotaYield,
  type ResolvedInput,
  type Run,
  readsAsTarget,
  subjectKey,
  type Text,
  type Value,
} from "@daive/sdk/contracts"
import { startedAlone } from "./grants.ts"

/** What the quota says to the gate: until when Claude's limit is reached, and what leaves room. */
export interface QuotaLimits {
  readonly quotaUntil: number | null
  readonly quotaYield: QuotaYield | null
}

/** Nothing known of Claude's limit: everything starts. */
export const NO_QUOTA_LIMITS: QuotaLimits = { quotaUntil: null, quotaYield: null }

/** The root of the run `id` in `runs`: itself when it has no parent kept. A loop ends the climb. */
export const rootOf = (runs: ReadonlyMap<string, Run>, id: string): Run | undefined => {
  let current = runs.get(id)
  const seen = new Set<string>()
  while (current !== undefined && current.parent !== null && !seen.has(current.id)) {
    seen.add(current.id)
    const parent = runs.get(current.parent)
    if (parent === undefined) break
    current = parent
  }
  return current
}

/** The runs above the run `id` in `runs`, its parent first: never itself. A loop ends the climb. */
export const ancestorRunsOf = (runs: ReadonlyMap<string, Run>, id: string): ReadonlyArray<Run> => {
  const chain: Array<Run> = []
  const seen = new Set<string>([id])
  let parent = runs.get(id)?.parent ?? null
  while (parent !== null && !seen.has(parent)) {
    seen.add(parent)
    const run = runs.get(parent)
    if (run === undefined) break
    chain.push(run)
    parent = run.parent
  }
  return chain
}

/**
 * `run` as the gate sees it: facts only. `leaving`: elected, its start under way. `parent`: the run
 * it is a step of for the gate, its own parent unless said.
 */
export const gateRunOf = (
  run: Run,
  leaving: boolean,
  parent: string | null = run.parent,
): GateRun => ({
  id: run.id,
  parent,
  kind: run.subject.kind,
  subject: subjectKey(run.subject),
  status: leaving && run.status === "queued" ? "preparing" : run.status,
  createdAt: run.createdAt,
  startedAt: run.startedAt,
  updatedAt: run.updatedAt,
  alone: startedAlone(run),
  claims: run.claims,
  hold: run.hold,
})

/**
 * The gate's limits at `now`, from my preferences and what the quota says (`quotaLimitsOf`): what
 * starts alone is held while the automations are paused, and until `pausedUntil` while it is to
 * come.
 */
export const limitsOf = (preferences: Preferences, quota: QuotaLimits, now: number): GateLimits => {
  const held = aloneHeldUntil(preferences.automations, now)
  return {
    atOnce: preferences.runs.atOnce,
    aloneAtOnce: preferences.automations.atOnce,
    paused: preferences.runs.paused,
    alonePaused: held !== null,
    alonePausedUntil: held === null || held === Number.POSITIVE_INFINITY ? null : held,
    quotaUntil: quota.quotaUntil,
    quotaYield: quota.quotaYield,
  }
}

/**
 * The parent of `run` for the gate: its own; for a root a session launched, the live run (preparing,
 * running or waiting) that session belongs to (S1), so that it is a step of it and takes the place
 * its parent lends while it waits for it.
 */
const gateParentOf = (run: Run, liveOfSession: ReadonlyMap<string, string>): string | null => {
  if (run.parent !== null || run.launchedBy._tag !== "Session") return run.parent
  const live = liveOfSession.get(run.launchedBy.session)
  return live === undefined || live === run.id ? null : live
}

/**
 * What the gate decides on: every run not ended, and every ended run whose root has not ended (its
 * folder and target stay its family's); the runs in `leaving` as `preparing`; a run a session of a
 * live run launched, as a step of that run.
 */
export const gateStateOf = (
  runs: ReadonlyMap<string, Run>,
  leaving: ReadonlySet<string>,
  kinds: ReadonlyArray<string>,
  preferences: Preferences,
  now: number,
  quota: QuotaLimits = NO_QUOTA_LIMITS,
): GateState => {
  const liveOfSession = new Map<string, string>()
  for (const run of runs.values()) {
    if (run.status !== "preparing" && run.status !== "running" && run.status !== "waiting") continue
    for (const session of run.sessions) liveOfSession.set(session, run.id)
  }
  return {
    runs: [...runs.values()]
      .filter((run) => {
        if (!isEnded(run.status)) return true
        const root = rootOf(runs, run.id)
        return root !== undefined && !isEnded(root.status)
      })
      .map((run) => gateRunOf(run, leaving.has(run.id), gateParentOf(run, liveOfSession))),
    kinds: [...kinds],
    limits: limitsOf(preferences, quota, now),
  }
}

/** The queued roots of the gate's runs, in the order of their ranks: the page moves the same. */
export { queuedRootsOf } from "@daive/sdk/contracts"

/** How many of an action's last roots that succeeded give its typical duration. */
export const TYPICAL_OF_LAST = 20
/** Under this many, an action has no typical duration of its own. */
export const TYPICAL_FROM = 3

const median = (values: ReadonlyArray<number>): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2
}

/**
 * The typical durations, in ms: by `subjectKey`, the median of the last `TYPICAL_OF_LAST` roots of
 * that action that succeeded, from `TYPICAL_FROM` of them; by kind (`agent:`), the same over all its
 * actions.
 */
export const typicalMsOf = (runs: Iterable<Run>): Record<string, number> => {
  const done = [...runs]
    .filter(
      (run) =>
        run.parent === null &&
        run.status === "succeeded" &&
        run.startedAt !== null &&
        run.endedAt !== null,
    )
    .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
  const groups = new Map<string, Array<number>>()
  for (const run of done) {
    const took = (run.endedAt ?? 0) - (run.startedAt ?? 0)
    for (const key of [subjectKey(run.subject), `${run.subject.kind}:`]) {
      const group = groups.get(key) ?? []
      if (group.length < TYPICAL_OF_LAST) group.push(took)
      groups.set(key, group)
    }
  }
  return Object.fromEntries(
    [...groups].flatMap(([key, took]) =>
      took.length >= TYPICAL_FROM ? [[key, median(took)] as const] : [],
    ),
  )
}

/** The characters of a value a plan's change shows. */
export const CHANGE_MAX = 60
/** The lines of a plan's change shown. */
export const CHANGES_AT_MOST = 5

/** `text` cut to `max` characters, an ellipsis last when it was longer. */
export const cutTo = (text: string, max: number): string => {
  const chars = Array.from(text)
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : text
}

/** `text` cut to `CHANGE_MAX` characters, an ellipsis last when it was longer. */
export const cutChange = (text: string): string => cutTo(text, CHANGE_MAX)

/** The characters a hold's note keeps of a text from outside (a `literal`). */
export const NOTE_MAX = 200

/** A hold's note: a text from outside cut to `NOTE_MAX` characters; a key as it is. */
export const cutNote = (note: Text): Text =>
  isLiteral(note) && Array.from(note.literal).length > NOTE_MAX
    ? { literal: cutTo(note.literal, NOTE_MAX) }
    : note

/** Whether two plans take the same folder, target and Claude. */
export const sameClaims = (a: Claims, b: Claims): boolean =>
  a.folder === b.folder && a.target === b.target && a.claude === b.claude

const shown = (value: Value | undefined): string =>
  value === undefined || value === null
    ? ""
    : typeof value === "string"
      ? value
      : readsAsTarget(value)
        ? value.label
        : JSON.stringify(value)

type Planned = Pick<Run, "inputs" | "placement">

/**
 * What changed in a run's plan between `before` and `after`: its inputs by name, then where it
 * would run; `CHANGES_AT_MOST` lines at most. Values are cut by the store, once scrubbed.
 */
export const planChangesOf = (before: Planned, after: Planned): ReadonlyArray<PlanChange> => {
  const changes: Array<PlanChange> = []
  const inputOf = (inputs: ReadonlyArray<ResolvedInput>, name: string) =>
    inputs.find((input) => input.name === name)?.value
  const names = [...before.inputs, ...after.inputs]
    .map((input) => input.name)
    .filter((name, i, all) => all.indexOf(name) === i)
  for (const name of names) {
    const was = shown(inputOf(before.inputs, name))
    const is = shown(inputOf(after.inputs, name))
    if (was !== is) changes.push({ what: name, before: was, after: is })
  }
  const branchOf = (placement: Planned["placement"]) =>
    placement.checkout._tag === "Main" ? "" : placement.checkout.branch
  if (before.placement.workspace !== after.placement.workspace) {
    changes.push({
      what: "workspace",
      before: before.placement.workspace,
      after: after.placement.workspace,
    })
  }
  if (branchOf(before.placement) !== branchOf(after.placement)) {
    changes.push({
      what: "branch",
      before: branchOf(before.placement),
      after: branchOf(after.placement),
    })
  }
  return changes.slice(0, CHANGES_AT_MOST)
}

/** How long a target that did not answer waits before it is tried again: 1, 5, then 15 minutes. */
export const UNREACHABLE_BACKOFF_MS: ReadonlyArray<number> = [60_000, 5 * 60_000, 15 * 60_000]

/** When a target that did not answer `tries` times is tried again, from `now`. */
export const retryAt = (tries: number, now: number): number =>
  now +
  (UNREACHABLE_BACKOFF_MS[Math.min(Math.max(tries, 1), UNREACHABLE_BACKOFF_MS.length) - 1] ?? 0)

/** A folder's key as a sentence shows it: `api · fix/login`. */
export const folderLabelOf = (folder: string): string => folder.replace("#", " · ")
