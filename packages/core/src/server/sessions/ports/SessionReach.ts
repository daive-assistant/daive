import type { Session } from "@daive/sdk/contracts"
import { Context, type Effect } from "effect"

/** What a session of the core's own reaches beyond the folder it runs in. */
export interface Reach {
  /** The folders it reads without a card, absolute. */
  readonly reads: ReadonlyArray<string>
  /** The folders it edits without a card; `null`: it edits nothing, Claude Code's tools for it off. */
  readonly edits: ReadonlyArray<string> | null
  /** Tools it gets beside those its spec names, by their full names: those there are now. */
  readonly tools: ReadonlyArray<string>
}

/**
 * The sessions that reach beyond their folder: Buddy reads across my workspaces and edits none,
 * Dave reads and writes what I make in Daive. Which ones they are, and what they reach, only the
 * app sees: its adapter is in `app/` (`SessionReachLive.ts`).
 *
 * Claude Code is never told of these folders (`--add-dir`): it would load their skills, agents and
 * plugins, and in `acceptEdits` run `rm` or `sed` there without a card. Each call is let through
 * one by one instead (`reachHookOf`), and nothing else is.
 */
export class SessionReach extends Context.Service<
  SessionReach,
  {
    /** What `session` reaches now; `null` for a session like any other. */
    readonly of: (session: Session) => Effect.Effect<Reach | null>
  }
>()("@daive/core/server/sessions/SessionReach") {}

/** Claude Code's own tools that change a file. */
export const EDITING_TOOLS: ReadonlyArray<string> = ["Write", "Edit", "MultiEdit", "NotebookEdit"]
