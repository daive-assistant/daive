/**
 * The notice that an automation waits for my go-ahead: one per rule while it has firings that
 * wait, read once none does. It names the rule (the person's own name for it) and a count, never
 * what its events said.
 */
import {
  type Firing,
  NewNotification,
  type NoticeKind,
  ruleKeyOf,
  TriggersMessages,
} from "@daive/sdk/contracts"

/** The kind of the core's notice that an automation waits. */
export const AUTOMATION_WAITING_KIND = "automation.waiting"

/** The notice kinds the triggers send, as the core declares them (source `core`). */
export const AUTOMATION_NOTICE_KINDS: ReadonlyArray<NoticeKind> = [
  {
    kind: AUTOMATION_WAITING_KIND,
    label: TriggersMessages.text("notice.waitingLabel"),
    help: TriggersMessages.text("notice.waitingHelp"),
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
