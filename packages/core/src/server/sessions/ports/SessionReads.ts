import type { Session } from "@daive/sdk/contracts"
import { Context, type Effect } from "effect"

/**
 * The sessions that read across my workspaces and edit none (Buddy's): Claude Code's editing tools
 * are off in them, and their folders are read without a card. Which ones they are, and what they
 * read, only the app sees: its adapter is in `app/` (`SessionReads.ts`), on the spaces.
 *
 * Claude Code is never told of these folders (`--add-dir`): it would load their skills, agents and
 * plugins, and in `acceptEdits` run `rm` or `sed` there without a card. Each read is let through
 * one by one instead (`readHookOf`), and nothing else is.
 */
export class SessionReads extends Context.Service<
  SessionReads,
  {
    /** The folders `session` reads now, absolute; `null` for a session like any other. */
    readonly foldersOf: (session: Session) => Effect.Effect<ReadonlyArray<string> | null>
  }
>()("@daive/core/server/sessions/SessionReads") {}

/** Claude Code's own tools that change a file: off in a session that reads across my workspaces. */
export const EDITING_TOOLS: ReadonlyArray<string> = ["Write", "Edit", "MultiEdit", "NotebookEdit"]
