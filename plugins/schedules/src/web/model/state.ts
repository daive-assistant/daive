import {
  type Launchable,
  type RuleView,
  subjectKey,
  upcoming,
  type Workspace,
} from "@daive/sdk/contracts"
import { runsAnywhere } from "../../shared/actions.ts"
import { workspaceOfEntry } from "../../shared/entry.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"

/**
 * Where a schedule stands, as the list and its pane show it (screen 4): the first of these that
 * holds wins, in this order.
 */
export const SCHEDULE_STATES = [
  "unreadable",
  "gone",
  "actionGone",
  "needsFolder",
  "offHere",
  "paused",
  "needsApproval",
  "fellBack",
  "changed",
  "dryRun",
  "asksFirst",
  "alone",
] as const
export type ScheduleState = (typeof SCHEDULE_STATES)[number]

/** What `stateOf` reads besides the entry. `undefined`: not read yet, so not held against it. */
export interface StateContext {
  /** Its rule as the core keeps it; `null` when it has none. */
  readonly rule: RuleView | null | undefined
  /** Its action as the catalog has it now; `null` when the catalog does not have it. */
  readonly launchable: Launchable | null | undefined
  /** The workspace it runs in here; `null` when none is found. */
  readonly workspace: Workspace | null | undefined
  readonly now: number
}

/** Where `entry` stands now: the first state of `SCHEDULE_STATES` that holds. Pure. */
export const stateOf = (entry: ScheduleEntry, context: StateContext): ScheduleState => {
  if (entry.state === "unreadable") return "unreadable"
  if (entry.state === "gone" || entry.document === null) return "gone"
  if (context.launchable === null) return "actionGone"
  if (context.workspace === null && !runsAnywhere(context.launchable)) return "needsFolder"
  const here = entry.here
  if (here === null || !here.on) return "offHere"
  if (here.from === null || here.from > context.now) return "paused"
  if (context.launchable?.waitsAlone !== undefined) return "needsApproval"
  const rule = context.rule
  if (rule != null && rule.fellBack != null) return "fellBack"
  if (rule?.standing === "changed") return "changed"
  if (rule?.standing === "shadow") return "dryRun"
  if (rule?.standing === "alone") return "alone"
  return "asksFirst"
}

/** Whether `entry` runs on this machine: listed under « All schedules ». */
export const isOnHere = (entry: ScheduleEntry): boolean => entry.here?.on === true

/** The states in which a schedule rings nothing here, whatever it says. */
const SILENT: ReadonlySet<ScheduleState> = new Set([
  "unreadable",
  "gone",
  "actionGone",
  "needsFolder",
  "offHere",
])

/** From when `entry` rings on this machine; `null`: never as it stands (off, broken, paused). */
export const ringsFrom = (entry: ScheduleEntry, state: ScheduleState): number | null =>
  SILENT.has(state) ? null : (entry.here?.from ?? null)

/** The next `count` times `entry` rings here, none when it does not. Pure. */
export const nextTimesOf = (
  entry: ScheduleEntry,
  state: ScheduleState,
  now: number,
  zone: string,
  count: number,
): ReadonlyArray<number> => {
  const from = ringsFrom(entry, state)
  const when = entry.document?.when
  if (from === null || when === undefined || when._tag === "Once") return []
  return upcoming(when, Math.max(now, from), count, zone)
}

/** What the page reads of the core, each `null` while it is read. */
export interface StateSources {
  /** The rules of this plugin. */
  readonly rules: ReadonlyArray<RuleView> | null
  /** `CatalogSnapshot.launchables`. */
  readonly launchables: ReadonlyArray<Launchable> | null
  readonly workspaces: ReadonlyArray<Workspace> | null
  readonly now: number
}

/** What `stateOf` reads for `entry`, from what the page reads of the core. Pure. */
export const stateContextOf = (entry: ScheduleEntry, sources: StateSources): StateContext => {
  const action = entry.document?.action
  return {
    rule:
      sources.rules === null
        ? undefined
        : (sources.rules.find((rule) => rule.id === entry.name) ?? null),
    launchable:
      sources.launchables === null || action === undefined
        ? undefined
        : (sources.launchables.find((one) => subjectKey(one.subject) === action) ?? null),
    workspace:
      sources.workspaces === null ? undefined : workspaceOfEntry(entry, sources.workspaces),
    now: sources.now,
  }
}

/** Whether `state` waits for me: what the badge of the menu counts. */
export const waitsForMe = (state: ScheduleState): boolean =>
  state === "fellBack" || state === "needsApproval"
