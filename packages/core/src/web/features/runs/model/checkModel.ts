import {
  attemptPassed,
  type CheckEnd,
  ChecksMessages,
  failedNamesOf,
  type Run,
  type RunChecks,
  type RunChecksEvent,
  type Text,
} from "@daive/sdk/contracts"

/** What the card holds of a run's checks: what they kept, and what the command under way prints. */
export interface HeldChecks {
  readonly kept: RunChecks | null
  readonly live: { readonly name: string; readonly stdout: string; readonly stderr: string } | null
}

export const NO_HELD_CHECKS: HeldChecks = { kept: null, live: null }

/** `held` once `event` came: a round kept ends what was printing. Pure. */
export const heldChecksWith = (held: HeldChecks, event: RunChecksEvent): HeldChecks =>
  event._tag === "Kept"
    ? { kept: event.checks, live: null }
    : { ...held, live: { name: event.name, stdout: event.stdout, stderr: event.stderr } }

/** The look of a state of the checks, the card's icon chosen by the component from it. */
export type CheckLook =
  | "checking"
  | "repairing"
  | "passed"
  | "flaky"
  | "failed"
  | "skipped"
  | "stopped"

/** How the card's first line says where the checks stand: its look, its tone and its words. */
export interface CheckStateLine {
  readonly look: CheckLook
  readonly tone: "neutral" | "success" | "warning" | "danger"
  readonly text: Text
}

/**
 * Where the checks of `run` stand, as the card's first line says it; `null` when it has none.
 * Checking or repairing in a run that no longer runs: stopped. `kept` names what the last round
 * failed or moved; `elapsed` formats a duration.
 * Pure.
 */
export const checkStateOf = (
  run: Pick<Run, "status" | "checked">,
  kept: RunChecks | null,
  now: number,
  elapsed: (ms: number) => string,
): CheckStateLine | null => {
  const checked = run.checked
  if (checked === null) return null
  const t = ChecksMessages.text
  const last = kept?.rounds.at(-1)
  const underWay = run.status === "running" || run.status === "waiting"
  switch (checked.state) {
    case "checking":
      if (!underWay) return { look: "stopped", tone: "neutral", text: t("state.stopped") }
      if (run.status === "waiting") {
        return { look: "checking", tone: "neutral", text: t("state.waiting") }
      }
      return {
        look: "checking",
        tone: "neutral",
        text:
          checked.current === null
            ? t("state.starting")
            : t("state.checking", {
                name: checked.current.name,
                elapsed: elapsed(Math.max(0, now - checked.current.since)),
              }),
      }
    case "repairing":
      if (!underWay) return { look: "stopped", tone: "neutral", text: t("state.stopped") }
      return {
        look: "repairing",
        tone: "neutral",
        text: t("state.repairing", {
          names: last === undefined ? "" : failedNamesOf(last).join(", "),
        }),
      }
    case "passed":
      return { look: "passed", tone: "success", text: t("state.passed") }
    case "repaired":
      return { look: "passed", tone: "success", text: t("state.repaired") }
    case "flaky":
      return { look: "flaky", tone: "warning", text: t("state.flaky") }
    case "unsettled":
      return {
        look: "flaky",
        tone: "warning",
        text: t("state.unsettled", { files: last?.moved.join(", ") ?? "" }),
      }
    case "failed":
      return {
        look: "failed",
        tone: "danger",
        text: t(checked.repairAsked ? "state.failedAfterRepair" : "state.failed"),
      }
    case "skipped":
      return {
        look: "skipped",
        tone: "neutral",
        text: t("state.skipped", { why: checked.why ?? t("why.byMe") }),
      }
  }
}

/** How a command ended, in a few words: `exit 1`, `Command not found`, `Stopped after 10 min`. */
export const endTextOf = (end: CheckEnd, minutes: (n: number) => string): Text => {
  const t = ChecksMessages.text
  switch (end._tag) {
    case "Exited":
      return end.code === 127 ? t("end.notFound") : t("end.exit", { code: end.code })
    case "TimedOut":
      return t("end.timedOut", { minutes: minutes(end.seconds / 60) })
    case "NotStarted":
      return t("end.notStarted", { reason: end.reason })
  }
}

/** The key of a command of a round, for what unfolds. */
export const attemptKey = (round: number, name: string): string => `${round}:${name}`

/**
 * What unfolds at first: the first command that did not pass in the last round; `null` when every
 * one passed. Pure.
 */
export const openAtFirst = (checks: RunChecks | null): string | null => {
  const last = checks?.rounds.at(-1)
  if (last === undefined) return null
  const failed = last.attempts.find((attempt) => !attemptPassed(attempt))
  return failed === undefined ? null : attemptKey(last.n, failed.name)
}

/**
 * Control characters but the line break and the tab, and the characters that turn the direction of
 * text: what a command printed shows as it is, never reordered nor hidden. Built from code points
 * so that the source holds none of them.
 */
const UNSHOWN = new RegExp(
  `[${[
    "\\u0000-\\u0008",
    "\\u000B-\\u001F",
    "\\u007F-\\u009F",
    "\\u061C",
    "\\u200E\\u200F",
    "\\u202A-\\u202E",
    "\\u2066-\\u2069",
  ].join("")}]`,
  "gu",
)

/** What a command printed, as the card shows it: plain text, without what would hide or reorder it. */
export const shownOutput = (text: string): string => text.replace(UNSHOWN, "")
