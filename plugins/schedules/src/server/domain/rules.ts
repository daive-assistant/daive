import {
  DEFAULT_LATE,
  fingerprint,
  type OnSchedule,
  parseSubjectKey,
  type Rule,
  type RuleSpec,
  type Value,
  type Workspace,
} from "@daive/sdk/contracts"
import { NAME_PATTERN } from "../../shared/document.ts"
import { workspaceOfEntry } from "../../shared/entry.ts"
import { scheduleRoute } from "../../shared/routes.ts"
import type { ScheduleEntry } from "../../shared/rpcs.ts"

/** What a schedule's rule is made of, besides the entry: the workspaces, and its action as the catalog has it now. */
export interface RuleContext {
  readonly workspaces: ReadonlyArray<Workspace>
  /** Its action needs no workspace (`runsAnywhere`): its rule names none. */
  readonly anywhere: boolean
  /** `ActionKindInfo.dryRuns` of the action's kind (21); read only when the rule is created. */
  readonly dryRuns: boolean
}

/** What `rulesOf` reads for every schedule at once: the workspaces, and the catalog's words on actions. */
export interface RulesContext {
  readonly workspaces: ReadonlyArray<Workspace>
  /**
   * Whether the action `action` (a `subjectKey`) needs no workspace; `null` when the catalog does
   * not have it now: its rule then keeps none if it had none.
   */
  readonly anywhereOf: (action: string) => boolean | null
  /** `ActionKindInfo.dryRuns` of the kind `kind` (21), as the catalog says it now. */
  readonly dryRunsOf: (kind: string) => boolean
}

export { workspaceOfEntry }

/** The page of a schedule: its rule's `editor`. */
export const editorOf = scheduleRoute

/** A rule's moment, its pause kept only when there is one, as the core keeps it. */
const scheduleOf = (schedule: OnSchedule): OnSchedule => ({
  when: schedule.when,
  late: schedule.late,
  ...(typeof schedule.notBefore === "number" ? { notBefore: schedule.notBefore } : {}),
})

/** The rule of a schedule; `null` when it has none here (never turned on, unreadable, no folder). */
export const ruleOf = (entry: ScheduleEntry, context: RuleContext): RuleSpec | null => {
  const { document, here } = entry
  if (entry.state !== "kept" || document === null || here === null) return null
  if (!NAME_PATTERN.test(entry.name) || document.when._tag === "Once") return null
  const subject = parseSubjectKey(document.action)
  if (subject === null) return null
  const workspace = context.anywhere ? null : workspaceOfEntry(entry, context.workspaces)
  if (workspace === null && !context.anywhere) return null
  return {
    id: entry.name,
    name: document.label.trim() === "" ? entry.name : document.label,
    enabled: here.on && here.from !== null,
    start: context.dryRuns ? "shadow" : "ask",
    on: [],
    where: {},
    schedule: scheduleOf({
      when: document.when,
      late: document.late ?? DEFAULT_LATE,
      notBefore: here.from,
    }),
    subject,
    inputs: document.inputs,
    ...(workspace === null ? {} : { workspace: workspace.id }),
    editor: editorOf(entry.name),
  }
}

/** What is saved of `rule`, as a spec: what `Rules.replace` is given to keep it as it is. */
export const specOfRule = (rule: Rule): RuleSpec => ({
  id: rule.id,
  name: rule.name,
  enabled: rule.enabled,
  on: rule.on,
  where: rule.where,
  ...(rule.whereOn === undefined ? {} : { whereOn: rule.whereOn }),
  subject: rule.subject,
  inputs: rule.inputs,
  ...(rule.workspace === undefined ? {} : { workspace: rule.workspace }),
  ...(rule.editor === undefined ? {} : { editor: rule.editor }),
  ...(rule.schedule === undefined ? {} : { schedule: scheduleOf(rule.schedule) }),
})

/** What `Rules.replace` is given. A schedule this machine knows but cannot make a rule of now keeps its last one, disabled. */
export const rulesOf = (
  entries: ReadonlyArray<ScheduleEntry>,
  saved: ReadonlyArray<Rule>,
  context: RulesContext,
): ReadonlyArray<RuleSpec> =>
  entries
    .toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap((entry): ReadonlyArray<RuleSpec> => {
      const kind = entry.document === null ? null : parseSubjectKey(entry.document.action)?.kind
      const last = saved.find((rule) => rule.id === entry.name)
      const known = entry.document === null ? null : context.anywhereOf(entry.document.action)
      const made = ruleOf(entry, {
        workspaces: context.workspaces,
        anywhere: known ?? (last !== undefined && last.workspace === undefined),
        dryRuns: kind !== null && kind !== undefined && context.dryRunsOf(kind),
      })
      if (made !== null) return [made]
      if (entry.here === null) return []
      return last === undefined ? [] : [{ ...specOfRule(last), enabled: false }]
    })

/** A spec as compared: without `start`, which the core reads only when a rule is new. */
const comparable = (spec: RuleSpec): Value => {
  const { start: _, ...rest } = spec
  return rest as unknown as Value
}

/** Whether `specs` are what the plugin's rules `saved` already say: then nothing is replaced. */
export const sameRules = (specs: ReadonlyArray<RuleSpec>, saved: ReadonlyArray<Rule>): boolean => {
  const byId = (list: ReadonlyArray<RuleSpec>) =>
    list.toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map(comparable)
  return fingerprint(byId(specs)) === fingerprint(byId(saved.map(specOfRule)))
}
