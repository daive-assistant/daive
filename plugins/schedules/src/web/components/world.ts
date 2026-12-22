import {
  type ActionKindInfo,
  type Launchable,
  parseSubjectKey,
  type RuleView,
  subjectKey,
  type Workspace,
} from "@daive/sdk/contracts"
import { useNow } from "@daive/sdk/ui"
import {
  automationsAtom,
  browserZone,
  catalogValueAtom,
  type LaunchInput,
  workspacesAtom,
} from "@daive/sdk/web"
import { useAtomValue } from "@effect/atom-react"
import { Option } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { ScheduleEntry } from "../../shared/rpcs.ts"
import { PLUGIN_ID, schedulesAtom } from "../data/atoms.ts"
import { type ScheduleState, type StateContext, stateContextOf, stateOf } from "../model/state.ts"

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
  /**
   * What Run now opens the launch dialog with: its action, workspace and inputs. `null`: it cannot
   * be launched now (its file does not read, its action is not in the catalog).
   */
  readonly launchInputOf: (entry: ScheduleEntry) => LaunchInput | null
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
  const contextOf = (entry: ScheduleEntry): StateContext =>
    stateContextOf(entry, { rules, launchables, workspaces, now })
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
    launchInputOf: (entry) => {
      const document = entry.document
      const subject = document === null ? null : parseSubjectKey(document.action)
      if (document === null || subject === null) return null
      const context = contextOf(entry)
      if (context.launchable == null) return null
      return {
        targets: [],
        subject,
        prefill: { inputs: document.inputs, workspace: context.workspace?.id ?? null },
      }
    },
  }
}

/** The schedules as last read, kept through a failure. */
export const useSchedules = () => {
  const result = useAtomValue(schedulesAtom)
  return { result, all: Option.getOrNull(AsyncResult.value(result)) }
}
