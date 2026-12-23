import { defineMessages, type Formatters } from "../../i18n/index.ts"

/**
 * What the firing engine says, namespace `core.triggers`: why a rule is refused, why a firing did
 * not launch or why its run waits for my go-ahead (its `note`, a whole sentence: it shows on its
 * own), and why a plugin's Resume is refused.
 */
export const TriggersMessages = defineMessages("core.triggers", {
  en: {
    "refused.id": (p: { id: string }) => `“${p.id}” is not a rule id: letters, digits and dashes.`,
    "refused.twice": (p: { id: string }) => `The rule “${p.id}” is given twice.`,
    "refused.seenChanged": "It changed while I was looking. I read it again, then decide.",
    "refused.actionUnknown": "Its action is not known to Daive now: it cannot start alone.",
    "refused.scheduleWorkspace": "A scheduled rule needs a workspace.",
    /** A rule on events that names the event of a due time, which only a scheduled rule matches. */
    "refused.dueOnEvents": "Only a scheduled rule starts at a due time: pick “At a time” instead.",
    /** What only a rule on events has, given to one that starts at a time. */
    "refused.gatherSchedule": "A scheduled rule neither gathers events nor has a cap of its own.",
    "refused.gather":
      "Its quiet and its longest wait go from 10 seconds to 1 hour, the quiet never the longer.",
    "refused.perDay": (p: { min: number; max: number }) =>
      `A rule's own cap of a day goes from ${p.min} to ${p.max}.`,
    /** A due time of a rule that starts at a time, skipped: its run before had not ended. */
    "note.lastRunNotEnded": "Its last run had not ended.",
    /** Why a run of a rule that starts at a time, waiting for my go-ahead, was cancelled. */
    "note.replaced": (p: { at: number }, f: Formatters) =>
      `Replaced by the one due at ${f.time(p.at)}.`,
    /** Why the run of a rule that asks first waits for my go-ahead: the rule's name is mine. */
    "note.asks": (p: { rule: string }) => `The automation “${p.rule}” asks first.`,
    "note.changed": "Did not start alone: it changed since my yes.",
    /** Why the run of a rule turned off while it waited in the queue waits for my go-ahead. */
    "note.off": "Did not start alone: its automation is off.",
    "note.actionUnknown": "Not launched: its action was not known to Daive at that moment.",
    /** A plugin's Resume of a run launched alone, refused while automations are paused. */
    "note.paused": "Did not start alone: automations are paused.",
    /** Why the run of a rule (or a trigger) past the cap of its day waits for my go-ahead. */
    "note.capReached": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "This automation started 1 run today.",
        other: `This automation started ${p.count} runs today.`,
      }),
    /** A plugin's Resume of a run launched alone, refused past the places it may take at once. */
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
    /** Why a run started for several events at once, past one of the two above, waits for me. */
    "note.perRunWaits": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Did not start alone: it already started alone once for the same run, the cap.",
        other: `Did not start alone: it already started alone ${p.count} times for the same run, the cap.`,
      }),
    "note.depthWaits": (p: { depth: number }) =>
      `Did not start alone: ${p.depth} automations in a row, the limit.`,
    "note.busy": "Not launched: the same action already runs on this target.",
    /** A dry run of a rule skipped: its dry runs of the day reached the cap. */
    "note.dryRunCap": (p: { count: number }, f: Formatters) =>
      f.plural(p.count, {
        one: "Not launched: this automation made 1 dry run today, the cap.",
        other: `Not launched: this automation made ${p.count} dry runs today, the cap.`,
      }),
    /** A dry run of a rule skipped: the dry runs before it still wait for me to look. */
    "note.dryRunsToReview": (p: { count: number }) =>
      `Not launched: ${p.count} dry runs wait for me to look at them.`,
    "note.crowded": (p: { count: number }, f: Formatters) =>
      `Not launched: ${f.number(p.count)} runs of this automation already wait.`,
    "note.workspace": "Not launched: the workspace it runs in must be chosen.",
    "note.input": (p: { name: string }) => `Not launched: the input ${p.name} is missing.`,
    "note.targetGone": "Not launched: its target could not be read again.",
    "note.elsewhere": (p: { workspaces: string }) =>
      `Not launched: its action only runs in ${p.workspaces}.`,
    "note.issues": "Not launched: the action has problems to fix.",
    "note.launchFailed": "Not launched: its launch failed unexpectedly.",
    "note.ruleGone": "Not launched: its rule no longer exists.",
    /** A rule whose owner, a plugin, is not loaded now: it does not start. */
    "note.ownerGone": "Not launched: the plugin of this automation is not here.",
    "note.eventGone": "Not launched: its event is no longer kept (30 days).",
    /** Why a run of a rule that waited in the queue was cancelled. */
    "note.ruleDeleted": "This automation was deleted.",
    /** Why a run of a plugin's rule that waited in the queue was cancelled by the plugin. */
    "note.withdrawn": "Its automation withdrew it.",
    /** `Rules.withdraw` on a run that is not a queued run of the plugin's rules. */
    "refused.notTheirs": "This run is not one of this plugin's automations waiting in the queue.",
    "release.ruleGone": "Its rule no longer exists.",
    /** The notice kind `automation.changed`, in Settings › Notifications. */
    "notice.changedLabel": "Automation no longer alone",
    "notice.changedHelp":
      "An automation I let start alone changed since my yes, and asks me again.",
    /** The notice kind `automation.fellBack`, in Settings › Notifications. */
    "notice.fellBackLabel": "Automation asks first again",
    "notice.fellBackHelp":
      "A scheduled automation I let start alone failed 3 times in a row, and asks me first again.",
    /** The notice kind `automation.dryRuns`, in Settings › Notifications. */
    "notice.dryRunsLabel": "Dry runs to look at",
    "notice.dryRunsHelp":
      "An automation that starts as a dry run made 5 I have not looked at, and skips what happens until I do.",
  },
})
