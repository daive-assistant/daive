import type {
  OfferSight,
  Refused,
  Session,
  SessionListen,
  SessionSpec,
  SubagentInfo,
  Subject,
} from "@daive/sdk/contracts"
import type { SubagentLook } from "@daive/sdk/server"
import { Context, type Effect } from "effect"

/** One of my actions a session is offered as a subagent, with how Claude Code is to know it. */
export type OfferedSubagent = SubagentInfo & { readonly look: SubagentLook }

/**
 * My actions as subagents of the sessions: which ones a session is offered now, what one is told
 * when called, and what I look at when I let an offer start alone. The sessions know neither the
 * catalog nor the runs: its adapter is in `app/` (`SessionSubagentsLive`).
 */
export class SessionSubagents extends Context.Service<
  SessionSubagents,
  {
    /**
     * Those `session`, opened with `spec`, is offered now: 20 at most, each under its key. None
     * for a session that has no subagents (`SessionSpec.subagents`) or that nobody is behind.
     */
    readonly offered: (
      session: Session,
      spec: SessionSpec,
    ) => Effect.Effect<ReadonlyArray<OfferedSubagent>>
    /**
     * What `key` is told now; `outside` when an input of trust `outside` was rendered;
     * `foreground` while the run of the session is not over, so that it ends before the run's
     * verdict.
     */
    readonly brief: (
      session: Session,
      spec: SessionSpec,
      key: string,
    ) => Effect.Effect<
      { readonly text: string; readonly outside: boolean; readonly foreground: boolean },
      Refused
    >
    /** What I look at when I let the offer of `listen` start alone; `null`: an unknown action. */
    readonly sightOf: (listener: Subject, listen: SessionListen) => Effect.Effect<OfferSight | null>
  }
>()("@daive/core/server/sessions/SessionSubagents") {}
