/**
 * The notices of the automations: one rule I let start alone no longer does, read once it starts
 * alone again or asks first; one rule that starts as a dry run made the dry runs I have to look
 * at, read once I looked or it went live. They name the rule (the person's own name for it), never
 * what its events said. What waits for my go-ahead is a run in the queue, told by the runs'
 * `run.waiting`.
 */
import {
  NewNotification,
  type NoticeKind,
  NotificationsMessages,
  type RuleStanding,
  TriggersMessages,
} from "@daive/sdk/contracts"

/** The kind of the core's notice that an automation I let start alone no longer does. */
export const AUTOMATION_CHANGED_KIND = "automation.changed"

/** The kind of the core's notice that an automation's dry runs wait for me to look at them. */
export const AUTOMATION_DRY_RUNS_KIND = "automation.dryRuns"

/**
 * The kind of the core's notice that a scheduled automation I let start alone failed alone too
 * many times in a row, and asks first again.
 */
export const AUTOMATION_FELL_BACK_KIND = "automation.fellBack"

/** The notice kinds the triggers send, as the core declares them (source `core`). */
export const AUTOMATION_NOTICE_KINDS: ReadonlyArray<NoticeKind> = [
  {
    kind: AUTOMATION_CHANGED_KIND,
    label: TriggersMessages.text("notice.changedLabel"),
    help: TriggersMessages.text("notice.changedHelp"),
    level: "attention",
  },
  {
    kind: AUTOMATION_DRY_RUNS_KIND,
    label: TriggersMessages.text("notice.dryRunsLabel"),
    help: TriggersMessages.text("notice.dryRunsHelp"),
    level: "attention",
  },
  {
    kind: AUTOMATION_FELL_BACK_KIND,
    label: TriggersMessages.text("notice.fellBackLabel"),
    help: TriggersMessages.text("notice.fellBackHelp"),
    level: "attention",
  },
]

/** The page of the automations. */
export const AUTOMATIONS_PAGE = "/automations"

/** The key of the notice that the rule `<owner>/<id>` no longer starts alone. */
export const changedNoticeKey = (rule: string): string => `rule:${rule}`

/** The page of the rule `<owner>/<id>` among the automations. */
export const rulePageOf = (rule: string): string =>
  `${AUTOMATIONS_PAGE}?rule=${encodeURIComponent(rule)}`

/** The notice that the rule `rule` (`<owner>/<id>`), named `name`, no longer starts alone. */
export const changedNoticeOf = (rule: string, name: string): NewNotification =>
  new NewNotification({
    kind: AUTOMATION_CHANGED_KIND,
    title: NotificationsMessages.text("notice.changed.title", { rule: name }),
    body: NotificationsMessages.text("notice.changed.body"),
    level: "attention",
    href: rulePageOf(rule),
    key: changedNoticeKey(rule),
  })

/** The key of the notice that the rule `<owner>/<id>` asks first again after its failures. */
export const fellBackNoticeKey = (rule: string): string => `fellBack:${rule}`

/**
 * The notice that the rule `rule` (`<owner>/<id>`), named `name`, failed alone too many times in a
 * row and asks first again. Its page is the rule's.
 */
export const fellBackNoticeOf = (rule: string, name: string): NewNotification =>
  new NewNotification({
    kind: AUTOMATION_FELL_BACK_KIND,
    title: NotificationsMessages.text("notice.fellBack.title", { rule: name }),
    body: NotificationsMessages.text("notice.fellBack.body"),
    level: "attention",
    href: rulePageOf(rule),
    key: fellBackNoticeKey(rule),
  })

/** The key of the notice that the dry runs of the rule `<owner>/<id>` wait for me. */
export const dryRunsNoticeKey = (rule: string): string => `dryRuns:${rule}`

/**
 * The notice that the rule `rule` (`<owner>/<id>`), named `name`, made `count` dry runs I have
 * not looked at, and skips what happens until I do. Its page is the rule's.
 */
export const dryRunsNoticeOf = (rule: string, name: string, count: number): NewNotification =>
  new NewNotification({
    kind: AUTOMATION_DRY_RUNS_KIND,
    title: NotificationsMessages.text("notice.dryRuns.title", { rule: name, count }),
    body: NotificationsMessages.text("notice.dryRuns.body"),
    level: "attention",
    href: rulePageOf(rule),
    key: dryRunsNoticeKey(rule),
  })

/**
 * What one move of the rules' dry runs tells, by rule (`ruleKeyOf`): `due` holds each rule whose
 * dry runs stopped it, as last known. A rule that stops now is told once; one that no longer does
 * (I looked, it went live, it is gone) ends its notice. What stood when the core started is the
 * base: nothing is told for it.
 */
export const dryRunsChanges = (
  due: ReadonlySet<string> | null,
  now: ReadonlyMap<
    string,
    { readonly due: boolean; readonly name: string; readonly count: number }
  >,
): {
  readonly due: ReadonlySet<string>
  readonly told: ReadonlyArray<{
    readonly rule: string
    readonly name: string
    readonly count: number
  }>
  readonly ended: ReadonlyArray<string>
} => {
  const next = new Set<string>()
  for (const [rule, one] of now) if (one.due) next.add(rule)
  if (due === null) return { due: next, told: [], ended: [] }
  const told = [...now]
    .filter(([rule, one]) => one.due && !due.has(rule))
    .map(([rule, one]) => ({ rule, name: one.name, count: one.count }))
  const ended = [...due].filter((rule) => !next.has(rule))
  return { due: next, told, ended }
}

/**
 * What one move of the rules' standings tells, by rule (`ruleKeyOf`): `told` holds each rule's
 * last known standing (`unknown` never replaces one: its action comes back as it was, or changed).
 * A rule that started alone and now is `changed` is told; one that is no longer `changed` (alone
 * again, or asking first) ends its notice, as does one first known alone or asking (a notice of an
 * earlier start of Daive is read). The first known standing of a rule is never news.
 */
export const standingChanges = (
  told: ReadonlyMap<string, RuleStanding>,
  now: ReadonlyMap<string, { readonly standing: RuleStanding; readonly name: string }>,
): {
  readonly told: ReadonlyMap<string, RuleStanding>
  readonly changed: ReadonlyArray<readonly [string, string]>
  readonly ended: ReadonlyArray<string>
} => {
  const next = new Map<string, RuleStanding>()
  const changed: Array<readonly [string, string]> = []
  const ended: Array<string> = []
  for (const [rule, { standing, name }] of now) {
    const before = told.get(rule)
    if (standing === "unknown") {
      if (before !== undefined) next.set(rule, before)
      continue
    }
    next.set(rule, standing)
    if (standing === "changed") {
      if (before === "alone") changed.push([rule, name])
    } else if (before !== standing && (before === undefined || before === "changed")) {
      ended.push(rule)
    }
  }
  // A rule gone: what said it changed is read.
  for (const [rule, standing] of told) {
    if (!now.has(rule) && standing === "changed") ended.push(rule)
  }
  return { told: next, changed, ended }
}
