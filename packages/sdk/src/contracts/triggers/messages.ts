import { defineMessages, type Formatters } from "../../i18n/index.ts"

/**
 * What the firing engine says, namespace `core.triggers`: why a rule is refused, why a firing did
 * not launch (its `note`, a whole sentence: it shows on its own), why my go-ahead is refused, and
 * the notice of what waits for it (references and counts only).
 */
export const TriggersMessages = defineMessages("core.triggers", {
  en: {
    "refused.id": (p: { id: string }) => `“${p.id}” is not a rule id: letters, digits and dashes.`,
    "refused.twice": (p: { id: string }) => `The rule “${p.id}” is given twice.`,
    "refused.seenChanged": "It changed while I was looking. I read it again, then decide.",
    "refused.actionUnknown": "Its action is not known to Daive now: it cannot start alone.",
    "note.changed": "Did not start alone: it changed since my yes.",
    "note.actionUnknown": "Did not start alone: its action was not known to Daive at that moment.",
    "note.paused": "Did not start alone: automations are paused.",
    "note.capReached": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Did not start alone: it already started alone once today, the day's cap.",
        other: `Did not start alone: it already started alone ${p.count} times today, the day's cap.`,
      }),
    "note.atOnce": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Did not start alone: 1 run launched alone is already under way, the cap.",
        other: `Did not start alone: ${p.count} runs launched alone are already under way, the cap.`,
      }),
    "note.perRun": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Not launched: it already started alone once for the same run, the cap.",
        other: `Not launched: it already started alone ${p.count} times for the same run, the cap.`,
      }),
    "note.depth": (p: { depth: number }) =>
      `Not launched: ${p.depth} automations in a row, the limit.`,
    "note.busy": "Not launched: the same action already runs on this target.",
    "note.interrupted": "Did not start alone: Daive stopped while launching it.",
    "note.dismissed": "Not launched: I dismissed it.",
    "note.workspace": "Did not start alone: the workspace it runs in must be chosen.",
    "note.input": (p: { name: string }) => `Did not start alone: the input ${p.name} is missing.`,
    "note.targetGone": "Did not start alone: its target could not be read again.",
    "note.issues": "Did not start alone: the action has problems to fix.",
    "note.launchFailed": "Did not start: its launch failed unexpectedly.",
    "release.gone": "This firing is no longer kept.",
    "release.notWaiting": "This firing no longer waits for my go-ahead.",
    "release.ruleGone": "Its rule no longer exists.",
    "release.ruleOff": "Its rule is turned off: turn it on again to launch what it left waiting.",
    "release.eventGone": "Its event is no longer kept (30 days): there is nothing left to give it.",
    /** The notice kind `automation.waiting`, in Settings › Notifications. */
    "notice.waitingLabel": "Automation waiting",
    "notice.waitingHelp": "An automation waits for my go-ahead before it launches.",
    /** The notice kind `automation.changed`, in Settings › Notifications. */
    "notice.changedLabel": "Automation no longer alone",
    "notice.changedHelp":
      "An automation I let start alone changed since my yes, and asks me again.",
    /** One notice per rule while it has firings that wait: the rule's name is the person's own. */
    "notice.waiting": (p: { rule: string; count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: `${p.rule}: 1 launch waits for my go-ahead`,
        other: `${p.rule}: ${p.count} launches wait for my go-ahead`,
      }),
  },
})
