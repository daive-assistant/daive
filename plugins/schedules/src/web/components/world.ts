import {
  type ActionKindInfo,
  type Launchable,
  type RuleView,
  subjectKey,
  type Workspace,
} from "@daive/sdk/contracts"
import { useNow } from "@daive/sdk/ui"
import { automationsAtom, browserZone, catalogValueAtom, workspacesAtom } from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { AsyncResult } from "effect/reactivity"
import { workspaceOfEntry } from "../../shared/entry.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { PLUGIN_ID } from "../data/atoms.ts"
import { type ScheduleState, type StateContext, stateOf } from "../model/state.ts"

/** What the page reads besides the schedules: rules, catalog, workspaces, now and the zone. */
export interface ScheduleWorld {
  readonly now: number
  /** The machine's zone, in which midnight and every time shown are read. */
  readonly zone: string
  /** Every workspace, `null` while read. */
  readonly workspaces: ReadonlyArray<Workspace> | null
  /** The kinds of action, `null` while the catalog is read. */
  readonly kinds: ReadonlyArray<ActionKindInfo> | null
  readonly launchables: ReadonlyArray<Launchable> | null
  /** The rule of the schedule `name`; `undefined` while the automations are read. */
  readonly ruleOf: (name: string) => RuleView | null | undefined
  /** The action `action` (a `subjectKey`); `null` when the catalog lacks it, `undefined` while read. */
  readonly launchableOf: (action: string) => Launchable | null | undefined
  /** The kind of the action `action`, `null` when unknown or while read. */
  readonly kindOf: (action: string) => ActionKindInfo | null
  /** What `stateOf` reads for `entry`. */
  readonly contextOf: (entry: ScheduleEntry) => StateContext
  readonly stateOf: (entry: ScheduleEntry) => ScheduleState
}

/** What the schedules' page reads of the core, followed live, and the state of each schedule. */
export const useScheduleWorld = (): ScheduleWorld => {
  const now = useNow()
  const automations = useAtomValue(automationsAtom)
  const catalog = useAtomValue(catalogValueAtom)
  const workspacesResult = useAtomValue(workspacesAtom)
  const zone = browserZone()
  const workspaces = AsyncResult.isSuccess(workspacesResult) ? workspacesResult.value : null
  const rules = AsyncResult.isSuccess(automations)
    ? automations.value.rules.filter((rule) => rule.owner === PLUGIN_ID)
    : null
  const launchables = catalog?.launchables ?? null
  const kinds = catalog?.actionKinds ?? null
  const ruleOf = (name: string) =>
    rules === null ? undefined : (rules.find((rule) => rule.id === name) ?? null)
  const launchableOf = (action: string) =>
    launchables === null
      ? undefined
      : (launchables.find((one) => subjectKey(one.subject) === action) ?? null)
  const kindOf = (action: string) => {
    const kind = action.split(":")[0]
    return kinds?.find((one) => one.kind === kind) ?? null
  }
  const contextOf = (entry: ScheduleEntry): StateContext => ({
    rule: ruleOf(entry.name),
    launchable: entry.document === null ? undefined : launchableOf(entry.document.action),
    workspace: workspaces === null ? undefined : workspaceOfEntry(entry, workspaces),
    now,
  })
  return {
    now,
    zone,
    workspaces,
    kinds,
    launchables,
    ruleOf,
    launchableOf,
    kindOf,
    contextOf,
    stateOf: (entry) => stateOf(entry, contextOf(entry)),
  }
}
