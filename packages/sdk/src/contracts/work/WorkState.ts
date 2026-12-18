import { Schema } from "effect"
import type { RunSummary } from "../runs/Run.ts"
import type { SessionStatusLook } from "../sessions/Session.ts"

/**
 * The state of a piece of work, the same for a session, a run and a step of either:
 * - `held`: not started yet (queued, or a session that never had a message);
 * - `working`: it works now;
 * - `needsMe`: it waits for my answer;
 * - `waiting`: it waits on the world (a delay, Claude's usage limit, my pause), not on me;
 * - `done`, `failed`;
 * - `stopped`: cut short, by me or by a restart.
 */
export const WorkState = Schema.Literals([
  "held",
  "working",
  "needsMe",
  "waiting",
  "done",
  "failed",
  "stopped",
])
export type WorkState = typeof WorkState.Type

/** What a piece of work is: its row's icon and the name it is read with. */
export const WorkKind = Schema.Literals([
  "run",
  "session",
  "agent",
  "shell",
  "workflow",
  "monitor",
  "step",
  "other",
])
export type WorkKind = typeof WorkKind.Type

/**
 * The state of a run, written once: its server and every row of the web read it. `queued` is
 * held; `waiting` needs me unless it waits on the world (`waitingForMe: false`); a run I paused
 * (`paused`, `interrupted`) waits; one cancelled or cut by a restart is stopped. Pure.
 */
export const runWorkState = (
  run: Pick<RunSummary, "status"> & {
    readonly waitingForMe?: boolean
    readonly paused?: boolean
  },
): WorkState => {
  switch (run.status) {
    case "queued":
      return "held"
    case "preparing":
    case "running":
      return "working"
    case "waiting":
      return run.waitingForMe === false ? "waiting" : "needsMe"
    case "succeeded":
      return "done"
    case "failed":
      return "failed"
    case "interrupted":
      return run.paused === true ? "waiting" : "stopped"
    case "cancelled":
      return "stopped"
  }
}

/**
 * The state of a session, by what its status tells (`sessionStatusLookOf`): a request waiting for
 * me (parked or not) needs me, a turn paused for Claude's limit waits, one that never had a
 * message is held, one asleep waits on the world. Pure.
 */
export const sessionWorkState = (look: SessionStatusLook): WorkState => {
  switch (look) {
    case "new":
      return "held"
    case "running":
      return "working"
    case "waiting":
    case "parked":
      return "needsMe"
    case "paused":
    case "asleep":
      return "waiting"
    case "idle":
      return "done"
    case "failed":
      return "failed"
    case "interrupted":
    case "stopped":
      return "stopped"
  }
}
