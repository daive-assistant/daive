import { defineMessages } from "../../i18n/index.ts"
import type { Text } from "../values/Text.ts"
import type { RunStatus } from "./Run.ts"
import type { RunResult } from "./RunResult.ts"

/**
 * What the runs context says, namespace `core.run`: the words of a run's statuses (and of an
 * abandon under way) and of Claude's verdicts (one set for every page, the plugins' included,
 * through `runStatusText` and `verdictText`), run errors, refusals of Stop, Pause, Abandon, Resume
 * and Dismiss, and the titles of the core's run notices (references and states only).
 */
export const RunMessages = defineMessages("core.run", {
  en: {
    "status.queued": "Queued",
    "status.preparing": "Preparing",
    "status.running": "Running",
    "status.waiting": "Waiting for me",
    "status.succeeded": "Done",
    "status.failed": "Failed",
    "status.cancelled": "Stopped",
    "status.interrupted": "Interrupted",
    "verdict.ok": "OK",
    "verdict.blocked": "Blocked",
    "verdict.failed": "Failed",
    verdictHint: "Declared by Claude, not checked",
    interruptedByRestart: "A restart of Daive cut this run short.",
    outputMissing: (p: { name: string }) => `The run did not give its output ${p.name}.`,
    unknown: (p: { id: string }) => `Run ${p.id} not found.`,
    ended: "This run has already ended.",
    notResumable: "This run cannot resume: run it again instead.",
    notDismissable: "Only a failed or interrupted run leaves Waiting for me.",
    kindGone: "The plugin of this action is no longer in this project.",
    stopped: "Stopped as I asked.",
    unexpected: (p: { reason: string }) => `The run stopped on an error: ${p.reason}`,
    noticeWaiting: (p: { action: string; targets: string }) =>
      `${p.action} · ${p.targets} waits for me`,
    noticeSucceeded: (p: { action: string; targets: string }) => `${p.action} · ${p.targets} done`,
    noticeOutput: (p: { action: string; targets: string }) =>
      `${p.action} · ${p.targets}: output ready`,
    noticeFailed: (p: { action: string; targets: string }) => `${p.action} · ${p.targets} failed`,
    noticeInterrupted: (p: { action: string; targets: string }) =>
      `${p.action} · ${p.targets} interrupted`,
    /** The reason of a `Child` wait: the child run, by its action's label. */
    childWaits: (p: { action: string }) => `“${p.action}” waits for me`,
    noSuchWait: "This request no longer waits for an answer.",
    /** The reason of a run I paused (`Run.error` while `paused`). */
    paused: "Paused by me",
    notPausable: "Only a running or waiting run can be paused.",
    /** Why a run I abandoned ended, when its path did not fail. */
    abandoned: "Abandoned as I asked.",
    notAbandonable: "Only a running, waiting, failed or interrupted run can be abandoned.",
    abandonCutByRestart: "A restart of Daive cut its abandon short: it is stopped.",
    /** The word of a run while its abandon path runs (`Run.abandoning`). */
    abandoning: "Abandoning",
    /** A run that waits on the world (an event, a delay), not on me: never "Waiting for me". */
    waitingWorld: "Waiting",
    /** A launch refused by its tree's `Grant.depth`. */
    "limit.depth": (p: { n: number }) => `Too many launches in a row: ${p.n}, the limit.`,
    /** A launch refused by an ancestor's `Grant.starts`. */
    "limit.starts": (p: { n: number }) => `This run already started ${p.n} others, the limit.`,
  },
})

/** The words of a run's status, the same on every page and in every plugin. */
export const runStatusText = (status: RunStatus): Text => RunMessages.text(`status.${status}`)

/**
 * The word of a run where it is shown: "Abandoning" while it abandons, "Waiting" when it waits on
 * the world rather than on me, else its status's word.
 */
export const runStatusWord = (run: {
  readonly status: RunStatus
  readonly abandoning?: boolean
  readonly waitingForMe?: boolean
}): Text =>
  run.abandoning === true
    ? RunMessages.text("abandoning")
    : run.status === "waiting" && run.waitingForMe === false
      ? RunMessages.text("waitingWorld")
      : runStatusText(run.status)

/** The words of Claude's verdict (OK, Blocked, Failed), the same on every page and in every plugin. */
export const verdictText = (verdict: RunResult["verdict"]): Text =>
  RunMessages.text(`verdict.${verdict}`)
