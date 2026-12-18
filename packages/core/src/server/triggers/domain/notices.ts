/**
 * The notices of the automations: one rule I let start alone no longer does, read once it starts
 * alone again or asks first. They name the rule (the person's own name for it), never what its
 * events said. What waits for my go-ahead is a run in the queue, told by the runs' `run.waiting`.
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

/** The notice kinds the triggers send, as the core declares them (source `core`). */
export const AUTOMATION_NOTICE_KINDS: ReadonlyArray<NoticeKind> = [
  {
    kind: AUTOMATION_CHANGED_KIND,
    label: TriggersMessages.text("notice.changedLabel"),
    help: TriggersMessages.text("notice.changedHelp"),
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
