/**
 * The notices of the automations: one rule waits for my go-ahead, one per rule while it has
 * firings that wait, read once none does; one rule I let start alone no longer does, read once it
 * starts alone again or asks first. They name the rule (the person's own name for it) and a
 * count, never what its events said.
 */
import {
  type Firing,
  NewNotification,
  type NoticeKind,
  NotificationsMessages,
  type RuleStanding,
  ruleKeyOf,
  TriggersMessages,
} from "@daive/sdk/contracts"

/** The kind of the core's notice that an automation waits. */
export const AUTOMATION_WAITING_KIND = "automation.waiting"

/** The kind of the core's notice that an automation I let start alone no longer does. */
export const AUTOMATION_CHANGED_KIND = "automation.changed"

/** The notice kinds the triggers send, as the core declares them (source `core`). */
export const AUTOMATION_NOTICE_KINDS: ReadonlyArray<NoticeKind> = [
  {
    kind: AUTOMATION_WAITING_KIND,
    label: TriggersMessages.text("notice.waitingLabel"),
    help: TriggersMessages.text("notice.waitingHelp"),
    level: "attention",
  },
  {
    kind: AUTOMATION_CHANGED_KIND,
    label: TriggersMessages.text("notice.changedLabel"),
    help: TriggersMessages.text("notice.changedHelp"),
    level: "attention",
  },
]

/** The page where what waits is run or dismissed. */
export const AUTOMATIONS_PAGE = "/automations"

/** The key of the notices about the rule `<owner>/<id>`: one per rule, its latest count. */
export const automationNoticeKey = (rule: string): string => `automation:${rule}`

/** What waits for my go-ahead, by rule (`ruleKeyOf`): how many firings, and the rule's latest name. */
export interface Waiting {
  readonly count: number
  readonly name: string
}

/** The firings that wait for my go-ahead, counted by rule. */
export const waitingByRule = (firings: ReadonlyArray<Firing>): ReadonlyMap<string, Waiting> => {
  const by = new Map<string, Waiting>()
  // The newest first: the first seen gives the name.
  for (const firing of firings) {
    if (firing.status !== "queued") continue
    const key = ruleKeyOf({ owner: firing.owner, id: firing.rule })
    const held = by.get(key)
    by.set(key, { count: (held?.count ?? 0) + 1, name: held?.name ?? firing.ruleName })
  }
  return by
}

/**
 * What changed between two counts: the rules with more firings waiting than before (told again,
 * with their count), and the rules with none waiting any more (their notice is read).
 */
export const waitingChanges = (
  before: ReadonlyMap<string, Waiting>,
  after: ReadonlyMap<string, Waiting>,
): {
  readonly grew: ReadonlyArray<readonly [string, Waiting]>
  readonly emptied: ReadonlyArray<string>
} => ({
  grew: [...after].filter(([rule, waiting]) => waiting.count > (before.get(rule)?.count ?? 0)),
  emptied: [...before.keys()].filter((rule) => !after.has(rule)),
})

/** The notice that the rule `rule` has `waiting` firings waiting for my go-ahead. */
export const waitingNoticeOf = (rule: string, waiting: Waiting): NewNotification =>
  new NewNotification({
    kind: AUTOMATION_WAITING_KIND,
    title: TriggersMessages.text("notice.waiting", { rule: waiting.name, count: waiting.count }),
    level: "attention",
    href: AUTOMATIONS_PAGE,
    key: automationNoticeKey(rule),
  })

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
