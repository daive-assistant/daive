/**
 * The line « Now » above a session's composer: one sentence that changes its words, never its
 * place, and the tasks under way under it. Pure.
 */
import {
  isPaused,
  type PermissionRequest,
  type Receipt,
  type Session,
  type SessionHoldup,
  type SessionTask,
  type Text,
} from "@daive/sdk/contracts"
import { SessionsWebMessages } from "../messages.ts"
import { type Item, lastEndOf, runningCallOf, type ToolItem } from "./conversationModel.ts"
import { firstWaiting } from "./requests.ts"
import { pausedUntilOf } from "./sessionsModel.ts"

/** How long a refusal of the server stays on the line before it leaves by itself. */
export const REFUSED_MS = 6_000

/** How long a call stays open before the line says Claude waits on it: an `ls` never blinks. */
export const HOLDUP_AFTER_MS = 2_000

/** What the line says, the first that holds of « La ligne Now ». */
export type Now =
  | { readonly _tag: "Lost"; readonly since: number }
  | { readonly _tag: "Refused"; readonly text: Text }
  | {
      readonly _tag: "NeedsMe"
      readonly request: PermissionRequest
      readonly count: number
      /** Its card is out of view: `Go there` brings it. */
      readonly away: boolean
      /** The label of the subagent that asks; `null`: Claude itself. */
      readonly asker: string | null
    }
  | { readonly _tag: "Holdup"; readonly holdup: SessionHoldup }
  | { readonly _tag: "Paused"; readonly until: number }
  | {
      readonly _tag: "Retrying"
      readonly attempt: number
      readonly of: number
      readonly at: number
    }
  | { readonly _tag: "Compacting"; readonly since: number }
  | {
      readonly _tag: "Held"
      readonly working: number
      readonly atOnce: number
      readonly since: number
    }
  | { readonly _tag: "Interrupted" }
  | { readonly _tag: "Failed"; readonly reason: string | null }
  | {
      readonly _tag: "Working"
      readonly on: ToolItem | "writing" | "thinking" | null
      /** When the turn started, epoch ms: its seconds on the right. */
      readonly since: number | null
    }
  | { readonly _tag: "Background"; readonly count: number }
  | { readonly _tag: "Stopped"; readonly at: number; readonly receipt: Receipt | null }
  | { readonly _tag: "Ready"; readonly receipt: Receipt | null }
  | { readonly _tag: "New" }

export interface NowInput {
  readonly session: Session
  readonly items: ReadonlyArray<Item>
  readonly tasks: ReadonlyArray<SessionTask>
  /** What Claude waits on, once it waited `HOLDUP_AFTER_MS` (`holdupAtom`). */
  readonly holdup: SessionHoldup | null
  readonly writing: "text" | "thinking" | null
  /** Since when the server is out of reach; `null` while it is reached. */
  readonly lostSince: number | null
  readonly refused: Text | null
  readonly requestOutOfView: boolean
  /** The receipt of the last turn (18), once it ended. */
  readonly receipt: Receipt | null
  /** When the turn under way started, epoch ms; `null` when it is not known. */
  readonly turnSince?: number | null | undefined
}

/** Whether `task` still goes on. */
export const isLive = (task: Pick<SessionTask, "state">): boolean =>
  task.state === "working" || task.state === "paused"

/** The table of « La ligne Now »: the first that holds wins. */
export const nowOf = (input: NowInput): Now => {
  const { session, items, tasks } = input
  if (input.lostSince !== null) return { _tag: "Lost", since: input.lostSince }
  if (input.refused !== null) return { _tag: "Refused", text: input.refused }
  const waiting = firstWaiting(session)
  if (waiting !== null) {
    const asker =
      waiting.task === undefined ? null : (tasks.find((one) => one.id === waiting.task) ?? null)
    return {
      _tag: "NeedsMe",
      request: waiting,
      count: session.pending.length,
      away: input.requestOutOfView,
      asker: asker?.label ?? null,
    }
  }
  if (input.holdup !== null) return { _tag: "Holdup", holdup: input.holdup }
  const until = isPaused(session) ? pausedUntilOf(session) : null
  if (until !== null) return { _tag: "Paused", until }
  const delay = session.delay ?? null
  if (delay?._tag === "Retrying") {
    return { _tag: "Retrying", attempt: delay.attempt, of: delay.of, at: delay.at }
  }
  if (delay?._tag === "Compacting") return { _tag: "Compacting", since: delay.since }
  const awaits = session.awaitsPlace ?? null
  if (awaits !== null) {
    return { _tag: "Held", working: awaits.working, atOnce: awaits.atOnce, since: awaits.since }
  }
  if (session.status === "interrupted") return { _tag: "Interrupted" }
  if (session.status === "failed")
    return { _tag: "Failed", reason: lastEndOf(items)?.error ?? null }
  if (session.status === "running" || session.status === "waiting") {
    const call = runningCallOf(items, true)
    return {
      _tag: "Working",
      on:
        call !== null
          ? call
          : input.writing === "text"
            ? "writing"
            : input.writing === "thinking"
              ? "thinking"
              : null,
      since: input.turnSince ?? null,
    }
  }
  const live = tasks.filter((task) => task.parent === null && isLive(task)).length
  // After a restart the tasks are gone; the session still counts those that run.
  const count = live > 0 ? live : (session.background ?? 0)
  if (count > 0) return { _tag: "Background", count }
  if (session.stoppedAt !== undefined && session.stoppedAt !== null) {
    return { _tag: "Stopped", at: session.stoppedAt, receipt: input.receipt }
  }
  if (session.started) return { _tag: "Ready", receipt: input.receipt }
  return { _tag: "New" }
}

/**
 * The word the tab's title starts with: `Needs me`, `Working`, `Ready`, `Failed`, `Stopped`. The
 * connection and a refusal say nothing of the session: the title is read without them.
 */
export const nowTitleOf = (now: Now): Text => {
  switch (now._tag) {
    case "NeedsMe":
      return SessionsWebMessages.text("titleNeedsMe")
    case "Failed":
      return SessionsWebMessages.text("titleFailed")
    case "Stopped":
    case "Interrupted":
      return SessionsWebMessages.text("titleStopped")
    case "Ready":
    case "New":
      return SessionsWebMessages.text("titleReady")
    case "Lost":
    case "Refused":
    case "Holdup":
    case "Paused":
    case "Retrying":
    case "Compacting":
    case "Held":
    case "Working":
    case "Background":
      return SessionsWebMessages.text("titleWorking")
  }
}

/**
 * The rows under the line: the live tasks without a parent whose call is in the conversation
 * (`calls`, the ids of its calls), in order of birth; those whose call is elsewhere (inside a
 * workflow, a peer agent's) are only counted.
 */
export const nowRowsOf = (
  tasks: ReadonlyArray<SessionTask>,
  calls: ReadonlySet<string>,
): { readonly rows: ReadonlyArray<SessionTask>; readonly elsewhere: number } => {
  const top = tasks.filter((task) => task.parent === null && isLive(task))
  const rows = top
    .filter((task) => task.toolUse !== null && calls.has(task.toolUse))
    .toSorted((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return { rows, elsewhere: top.length - rows.length }
}

/** What the rows under the line show, at most `max` of them: rows, the elsewhere's, `+ N more`. */
export interface NowRowsShown {
  readonly rows: ReadonlyArray<SessionTask>
  /** The row of the tasks started elsewhere, how many; 0: no such row. */
  readonly elsewhere: number
  /** The row `+ N more`, how many it stands for; 0: no such row. */
  readonly more: number
}

/**
 * At most `max` rows: all of them when they fit, else `max - 1` and `+ N more` (N counts every
 * task left out, those started elsewhere too).
 */
export const shownRowsOf = (
  all: { readonly rows: ReadonlyArray<SessionTask>; readonly elsewhere: number },
  max: number,
): NowRowsShown => {
  const count = all.rows.length + (all.elsewhere > 0 ? 1 : 0)
  if (count <= max) return { rows: all.rows, elsewhere: all.elsewhere, more: 0 }
  const kept = Math.max(0, max - 1)
  const rows = all.rows.slice(0, kept)
  return { rows, elsewhere: 0, more: all.rows.length - rows.length + all.elsewhere }
}
