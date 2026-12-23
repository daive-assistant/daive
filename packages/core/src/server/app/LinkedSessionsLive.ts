import { Effect, Layer } from "effect"
import { CORE_OWNER } from "../catalog/index.ts"
import { LinkedSessions } from "../runs/index.ts"
import { HeldSessions, SessionInbox, SessionRequests, ToolRegistry } from "../sessions/index.ts"
import { ownSessionOf } from "./pluginSessions.ts"

/**
 * The runs' port to the sessions (`LinkedSessions`), wired on the core's `HeldSessions`: `runs/`
 * may not import `sessions/`, so the app hands over what the launcher, the runs' reads, a step's
 * closing, a stop and a pause use, the core's tools of the sessions I opened (`"mine"`) and the
 * answer of a launch card by launching it (`settle`), and the letters it owes them (`post`). The
 * session a run opens is its kind's (`own`), checked again at each call that it is still held.
 */
export const LinkedSessionsLive = Layer.effect(
  LinkedSessions,
  Effect.gen(function* () {
    const held = yield* HeldSessions
    const registry = yield* ToolRegistry
    const requests = yield* SessionRequests
    const inbox = yield* SessionInbox
    return LinkedSessions.of({
      list: held.list,
      changes: held.changes,
      get: held.get,
      create: held.create,
      take: held.take,
      events: held.events,
      interrupt: held.interrupt,
      halt: held.halt,
      close: held.close,
      own: (id) => ownSessionOf(held, id, held.get(id)),
      registerTool: (tool) => registry.register(CORE_OWNER, tool, "mine"),
      settle: requests.settle,
      post: inbox.post,
      withdraw: inbox.withdraw,
      sent: inbox.sent,
    })
  }),
)
