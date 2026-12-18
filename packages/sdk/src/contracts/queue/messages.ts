import { defineMessages, type Formatters } from "../../i18n/index.ts"

/**
 * What the queue's gate says, namespace `core.queue`: why a run waits for me or tries again later,
 * why a run that was planned again did not start, and the refusals of its RPCs.
 */
export const QueueMessages = defineMessages("core.queue", {
  en: {
    /** `Hold.note` of a run of mine whose plan changed while it waited. */
    planChanged: "What would run changed since I confirmed it.",
    /** The error of a run that could not be planned again at its start. */
    notPlannedAgain: (p: { why: string }) => `Could not be planned again: ${p.why}`,
    notQueued: "This run is no longer in the queue.",
    moveChanged: "The queue changed. Nothing moved.",
    /** Start now on a run that waits for my go-ahead: Approve is the way. */
    approveFirst: "This run waits for my go-ahead: approve it instead.",
    kindMissing: "The plugin of this action is not here.",
    /** `LaunchMany` past `LAUNCH_MANY_AT_MOST`. */
    tooMany: (p: { max: number }, f: Formatters) =>
      `A batch launches ${f.number(p.max)} runs at most. Nothing was launched.`,
    /** The second click of Start now, when another family holds the folder. */
    folderRisk: (p: { action: string; folder: string }) =>
      `"${p.action}" writes in ${p.folder}. Both would change the same files.`,
    /** The second click of Start now, when another family holds the target. */
    targetRisk: (p: { action: string }) =>
      `"${p.action}" already works on this target. Both would act on it.`,
  },
})
