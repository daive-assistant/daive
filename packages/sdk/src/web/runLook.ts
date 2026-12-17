import {
  type RunResult,
  type RunStatus,
  type RunSummary,
  runStatusText,
  runStatusWord,
  type Text,
  verdictText,
} from "../contracts/index.ts"

/** The tones a run takes. */
export type RunTone = "neutral" | "working" | "waiting" | "success" | "danger"

/** The icon a run's status takes, by name. */
export type RunIcon = "clock" | "loader" | "hand" | "check" | "x" | "ban" | "pause"

/**
 * How a run's status shows: tone, icon, words (`core.run`), the same on every page and
 * in every plugin. Pure.
 */
export const STATUS_LOOK: Readonly<
  Record<RunStatus, { readonly tone: RunTone; readonly icon: RunIcon; readonly label: Text }>
> = {
  queued: { tone: "neutral", icon: "clock", label: runStatusText("queued") },
  preparing: { tone: "working", icon: "loader", label: runStatusText("preparing") },
  running: { tone: "working", icon: "loader", label: runStatusText("running") },
  waiting: { tone: "waiting", icon: "hand", label: runStatusText("waiting") },
  succeeded: { tone: "success", icon: "check", label: runStatusText("succeeded") },
  failed: { tone: "danger", icon: "x", label: runStatusText("failed") },
  cancelled: { tone: "neutral", icon: "ban", label: runStatusText("cancelled") },
  interrupted: { tone: "waiting", icon: "pause", label: runStatusText("interrupted") },
}

/**
 * How a run shows: its status, "Abandoning" in its status's tone while it abandons, or, waiting on the world
 * rather than on me, "Waiting" in a neutral tone. Pure.
 */
export const runLookOf = (
  run: Pick<RunSummary, "status"> & {
    readonly abandoning?: boolean
    readonly waitingForMe?: boolean
  },
): { readonly tone: RunTone; readonly icon: RunIcon; readonly label: Text } =>
  run.abandoning === true
    ? { ...STATUS_LOOK[run.status], label: runStatusWord(run) }
    : run.status === "waiting" && run.waitingForMe === false
      ? { tone: "neutral", icon: "clock", label: runStatusWord(run) }
      : STATUS_LOOK[run.status]

/** How a declared verdict shows. Pure. */
export const VERDICT_LOOK: Readonly<
  Record<RunResult["verdict"], { readonly tone: RunTone; readonly label: Text }>
> = {
  ok: { tone: "success", label: verdictText("ok") },
  blocked: { tone: "waiting", label: verdictText("blocked") },
  failed: { tone: "danger", label: verdictText("failed") },
}
