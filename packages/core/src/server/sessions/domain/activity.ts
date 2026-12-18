import {
  isUnderWay,
  type PermissionRequest,
  type SessionStatus,
  worksInBackground,
} from "@daive/sdk/contracts"

/**
 * The rules of a session's status at rest and of the pool of processes. What a session shows (its
 * one derived state) is the web's (`features/sessions/model`).
 */

/**
 * The status of a session whose turn ended (or that comes back after a restart): it still waits
 * for me while a request is parked, else `ended`.
 */
export const restingStatus = (
  pending: ReadonlyArray<PermissionRequest>,
  ended: "idle" | "failed" | "interrupted",
): SessionStatus => (ended === "idle" && pending.length > 0 ? "waiting" : ended)

/**
 * The status of a session as the last Daive saved it, for this one: a turn it was in was cut by the
 * restart, unless it was `paused` for Claude's usage limit (it still waits for the reset, and goes
 * on by itself); it still waits for the person when it kept requests parked.
 */
export const statusAfterRestart = (
  status: SessionStatus,
  parked: ReadonlyArray<PermissionRequest>,
  paused = false,
): SessionStatus => {
  if (!isUnderWay(status)) return status
  if (parked.length > 0) return "waiting"
  return paused ? "running" : "interrupted"
}

/**
 * Why a session cannot be closed now, if it cannot: it works, in a turn or on tasks of its
 * background (closing its process would end them), or waits in a live turn.
 */
export const closeRefusal = (session: {
  readonly status: SessionStatus
  readonly pending: ReadonlyArray<PermissionRequest>
  readonly background?: number
}): "working" | null =>
  session.status === "running" ||
  worksInBackground(session) ||
  (session.status === "waiting" &&
    session.pending.some((request) => request.parkedAt === undefined))
    ? "working"
    : null

/**
 * The processes of Claude Code that may work at once, whatever the turns that never wait for a
 * place (a run's, Start now): each takes about 250 MB. Beyond, a new one is refused.
 */
export const PROCESSES_AT_MOST = 12

/** How long a process that works on nothing stays open, for the next message. */
export const IDLE_MS = 10 * 60_000

/** Whether a process idle since `idleSince` is closed at `now`. */
export const idleTooLong = (idleSince: number, now: number): boolean => now - idleSince > IDLE_MS

/**
 * Whether a process works: on a turn (the person's or one Claude Code started by itself), or on
 * tasks it runs in the background, which closing it would end. One that works is never closed.
 */
export const processWorks = (process: {
  readonly turn: boolean
  readonly background: number
}): boolean => process.turn || process.background > 0

/** Whether the process of a session is closed at `now`: it works on nothing, for too long. */
export const reapable = (
  process: { readonly turn: boolean; readonly background: number; readonly idleSince: number },
  now: number,
): boolean => !processWorks(process) && idleTooLong(process.idleSince, now)

/**
 * Whether a session takes a place (`Preferences.sessions.atOnce`): its process works, on a turn
 * that is not paused for Claude's usage limit (unless it is resuming), or on tasks of its
 * background. A turn being opened counts from the moment it was let through.
 */
export const takesPlace = (session: {
  readonly turn: boolean
  readonly paused: boolean
  readonly resuming: boolean
  readonly background: number
}): boolean =>
  processWorks({
    turn: session.turn && (!session.paused || session.resuming),
    background: session.background,
  })

/**
 * Which open process to close for a new one when `Preferences.sessions.atOnce` are open: the one
 * idle the longest; never one that works (`null`: all work).
 */
export const idlest = <A extends { readonly working: boolean; readonly idleSince: number }>(
  open: ReadonlyArray<A>,
): A | null =>
  open.filter((one) => !one.working).toSorted((a, b) => a.idleSince - b.idleSince)[0] ?? null
