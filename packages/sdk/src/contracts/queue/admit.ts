import { placesOf } from "./places.ts"
import type { GateRun, GateState, HoldReason } from "./Queue.ts"

/** A loop of families waiting for each other's folders, still this long: one step goes. */
export const STUCK_MS = 60_000

/** A target that did not answer this many times waits for me to try again. */
export const UNREACHABLE_TRIES = 3

/** What the gate decides now. */
export interface Admission {
  /** The one to start now; the caller starts it, then asks again. */
  readonly start: string | null
  /** Everything queued, in the order it is considered. */
  readonly order: ReadonlyArray<string>
  /** Why each queued run that cannot start waits, the first reason first. */
  readonly held: ReadonlyMap<string, ReadonlyArray<HoldReason>>
}

interface Blocker {
  readonly family: string
  readonly reason: HoldReason
}

const isBusy = (run: GateRun) => run.status === "preparing" || run.status === "running"

const isLive = (run: GateRun | undefined) =>
  run !== undefined && (isBusy(run) || run.status === "waiting")

/** It took its folder and target: started, or placing its checkout. Kept until its root ends. */
const holds = (run: GateRun) => run.startedAt !== null || isBusy(run)

/** A lower rank goes first; a run with no hold (an old file) at its creation. */
export const rankOf = (run: GateRun): number => run.hold?.rank ?? run.createdAt

/** A step: its parent lives. One whose parent ended goes as a root, at the rank it was given. */
export const isStepIn =
  (byId: ReadonlyMap<string, GateRun>) =>
  (run: GateRun): boolean =>
    run.parent !== null && isLive(byId.get(run.parent))

/**
 * The places taken now among `runs`: every busy leaf (`placesOf`), and those of the families that
 * started alone (their root's `alone`), what `automations.atOnce` holds. What `admit` counts, and
 * what holds a plugin's Resume of a run launched alone.
 */
export const workingOf = (
  runs: ReadonlyArray<GateRun>,
): { readonly working: number; readonly alone: number } => {
  const byId = new Map(runs.map((run) => [run.id, run]))
  const { ancestorsOf, leaves } = placesOf(
    runs.map((run) => ({ id: run.id, parent: run.parent, busy: isBusy(run) })),
  )
  const familyOf = (run: { readonly id: string }) => ancestorsOf(run.id).at(-1)?.id ?? run.id
  return {
    working: leaves.length,
    alone: leaves.filter((leaf) => byId.get(familyOf(leaf))?.alone === true).length,
  }
}

/**
 * The gate, a pure function: which queued run starts now, in what order they are considered, and
 * why each other one waits. The server, the page and the pill call it on the same `GateState`.
 *
 * - The order: the steps that start in a place their tree already has, then the roots as I ranked
 *   them, then the steps that would take one more place (the trees that hold fewest first).
 * - A family (a root and its steps) takes as many places as it has busy leaves; a parent that
 *   waits lends its own. A started tree always has a place: no step waits for its first one.
 * - A folder or a target belongs to the family that took it until its root ends.
 * - A loop of families whose busy runs all wait for a step held by the next one's folder, and
 *   nothing changed in any of them for `STUCK_MS`: the folders of the loop are lifted for its steps.
 *   Targets are never lifted.
 */
export const admit = (
  { runs, kinds, reloading = {}, limits }: GateState,
  now: number,
): Admission => {
  const byId = new Map(runs.map((run) => [run.id, run]))
  const { ancestorsOf, leaves, lent } = placesOf(
    runs.map((run) => ({ id: run.id, parent: run.parent, busy: isBusy(run) })),
  )
  const familyOf = (run: { readonly id: string }) => ancestorsOf(run.id).at(-1)?.id ?? run.id
  const isStep = isStepIn(byId)
  const places = new Map<string, number>()
  for (const leaf of leaves) places.set(familyOf(leaf), (places.get(familyOf(leaf)) ?? 0) + 1)
  const placesHeld = (run: GateRun) => places.get(familyOf(run)) ?? 0
  const aloneOf = (run: GateRun) => byId.get(familyOf(run))?.alone ?? run.alone
  const { working, alone: aloneWorking } = workingOf(runs)
  /** A started tree always has a place: no step waits for its first one. */
  const isFree = (run: GateRun) => isStep(run) && (lent(run.id) || placesHeld(run) === 0)
  // --- order: finish what started, then the roots as I ranked them, then the extra steps.
  const tier = (run: GateRun) => (isStep(run) ? (isFree(run) ? 0 : 2) : 1)
  const queued = runs
    .filter((run) => run.status === "queued")
    .map((run) => ({ run, tier: tier(run) }))
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        (a.tier === 2 ? placesHeld(a.run) - placesHeld(b.run) : 0) ||
        rankOf(a.run) - rankOf(b.run) ||
        a.run.createdAt - b.run.createdAt ||
        (a.run.id < b.run.id ? -1 : a.run.id > b.run.id ? 1 : 0),
    )
    .map((one) => one.run)
  // --- claims: what another family took, until its root ends.
  // By id, so that the reasons never depend on the order of `runs`.
  const holders = runs.filter(holds).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const blockersOf = (run: GateRun): ReadonlyArray<Blocker> =>
    holders
      .filter((one) => familyOf(one) !== familyOf(run))
      .flatMap(
        (one): ReadonlyArray<Blocker> => [
          ...(run.claims.target !== null && one.claims.target === run.claims.target
            ? [{ family: familyOf(one), reason: { _tag: "Target", run: one.id } } as const]
            : []),
          ...(run.claims.folder !== null && one.claims.folder === run.claims.folder
            ? [
                {
                  family: familyOf(one),
                  reason: { _tag: "Folder", folder: run.claims.folder, run: one.id },
                } as const,
              ]
            : []),
        ],
      )
  // --- a loop of folders: families whose busy runs all wait for a queued step of their own, held
  // by the next family's folder, nothing changed in any of them for STUCK_MS.
  const asked = new Set(
    queued.filter(isStep).flatMap((run) => ancestorsOf(run.id).map((one) => one.id)),
  )
  const moving = new Set(leaves.filter((leaf) => !asked.has(leaf.id)).map(familyOf))
  const changed = new Map<string, number>()
  for (const run of runs) {
    changed.set(familyOf(run), Math.max(changed.get(familyOf(run)) ?? 0, run.updatedAt))
  }
  const still = (family: string) =>
    !moving.has(family) && now - (changed.get(family) ?? now) >= STUCK_MS
  const waitsOn = new Map<string, Set<string>>()
  for (const run of queued.filter((one) => isStep(one) && still(familyOf(one)))) {
    const on = waitsOn.get(familyOf(run)) ?? new Set<string>()
    for (const one of blockersOf(run)) if (one.reason._tag === "Folder") on.add(one.family)
    waitsOn.set(familyOf(run), on)
  }
  const reaches = (from: string, to: string): boolean => {
    const next = [from]
    const seen = new Set(next)
    for (const one of next) {
      // `next` grows while it is walked
      if (one === to) return true
      for (const on of waitsOn.get(one) ?? []) {
        if (!seen.has(on)) {
          seen.add(on)
          next.push(on)
        }
      }
    }
    return false
  }
  const lifted = (run: GateRun, blocker: Blocker) =>
    blocker.reason._tag === "Folder" &&
    isStep(run) &&
    waitsOn.has(familyOf(run)) &&
    reaches(blocker.family, familyOf(run))
  const reasonsOf = (run: GateRun): ReadonlyArray<HoldReason> => {
    const reasons: Array<HoldReason> = []
    const { hold } = run
    if (hold?.approval === true) reasons.push({ _tag: "Approval", note: hold.note })
    // Its plugin is swapped: its kind is gone a moment, or its code would wait in the plugin's gate.
    const swapped = Object.hasOwn(reloading, run.kind) ? reloading[run.kind] : undefined
    if (swapped !== undefined) reasons.push({ _tag: "Reloading", plugin: swapped })
    else if (!kinds.includes(run.kind)) reasons.push({ _tag: "KindMissing", kind: run.kind })
    // A pause starts nothing new: what started goes on, its steps included.
    if (!isStep(run) && limits.paused) reasons.push({ _tag: "Paused", only: "all" })
    else if (!isStep(run) && run.alone && limits.alonePaused) {
      const until = limits.alonePausedUntil ?? null
      reasons.push(
        until === null
          ? { _tag: "Paused", only: "alone" }
          : { _tag: "Paused", only: "alone", until },
      )
    }
    if (hold !== null && hold.tries >= UNREACHABLE_TRIES) {
      reasons.push({ _tag: "Unreachable", note: hold.note })
    } else if (hold !== null && hold.notBefore !== null && hold.notBefore > now) {
      reasons.push({ _tag: "Later", at: hold.notBefore, note: hold.note })
    }
    if (run.claims.claude && limits.quotaUntil !== null && limits.quotaUntil > now) {
      reasons.push({ _tag: "Quota", resetsAt: limits.quotaUntil, yielding: null })
    } else if (
      !isStep(run) &&
      run.alone &&
      run.claims.claude &&
      limits.quotaYield !== null &&
      limits.quotaYield.until > now
    ) {
      // What starts alone leaves the room to my own work; what I launch goes.
      reasons.push({
        _tag: "Quota",
        resetsAt: limits.quotaYield.until,
        yielding: { window: limits.quotaYield.window, utilization: limits.quotaYield.utilization },
      })
    }
    reasons.push(
      ...blockersOf(run)
        .filter((one) => !lifted(run, one))
        .map((one) => one.reason),
    )
    if (!isFree(run)) {
      if (working >= limits.atOnce) {
        reasons.push({ _tag: "Slot", working, atOnce: limits.atOnce, alone: false })
      } else if (aloneOf(run) && aloneWorking >= limits.aloneAtOnce) {
        reasons.push({
          _tag: "Slot",
          working: aloneWorking,
          atOnce: limits.aloneAtOnce,
          alone: true,
        })
      }
    }
    return reasons
  }
  const held = new Map<string, ReadonlyArray<HoldReason>>()
  let start: string | null = null
  for (const run of queued) {
    const reasons = reasonsOf(run)
    if (reasons.length > 0) held.set(run.id, reasons)
    else start ??= run.id
  }
  return { start, order: queued.map((run) => run.id), held }
}
