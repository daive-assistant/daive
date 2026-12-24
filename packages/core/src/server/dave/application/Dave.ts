import {
  CORE_SOURCE,
  DAVE_SESSION_KIND,
  DaveMessages,
  type DavePage,
  isDave,
  isUnderWay,
  ME_GRANT,
  Refused,
  SessionOrigin,
  SessionSpec,
} from "@daive/sdk/contracts"
import { sessionTool, WRITING_AUTHOR_DISALLOWED } from "@daive/sdk/server"
import { Context, Effect, Layer, Ref, Schema, Semaphore } from "effect"
import { Home } from "../../platform/index.ts"
import { HeldSessions, ToolRegistry } from "../../sessions/index.ts"
import { BORROWED_TOOLS, coreTool, DAVE_TOOLS, daveInstructions } from "../domain/instructions.ts"
import { onlyDave } from "./onlyDave.ts"

/** The folder of the home Dave runs in: what it writes is elsewhere, in the crafts' folders. */
const DAVE_FOLDER = "dave"

/**
 * Dave: the one conversation that changes my Daive with me. It is a session of mine like any other,
 * found again by its origin: there is never more than one held. It runs nothing on this machine by
 * itself (no `Bash`, no web); what it reaches beyond its folder is `SessionReach`'s to say.
 */
export class Dave extends Context.Service<
  Dave,
  {
    /** The session held, else a new one; `fresh`: a new one, the one before no longer held. */
    readonly open: (fresh: boolean) => Effect.Effect<{ readonly session: string }, Refused>
    /** I look at `page` now. */
    readonly show: (page: DavePage) => Effect.Effect<void>
  }
>()("@daive/core/server/dave/Dave") {
  static readonly layer = Layer.effect(
    Dave,
    Effect.gen(function* () {
      const sessions = yield* HeldSessions
      const home = yield* Home
      const registry = yield* ToolRegistry
      // Two tabs that open it at once get the same one.
      const opening = yield* Semaphore.make(1)

      const open = Effect.fn("dave.Dave.open")(function* (fresh: boolean) {
        const before = (yield* sessions.list)
          .filter(isDave)
          .toSorted((a, b) => b.updatedAt - a.updatedAt)
        const [latest] = before
        if (latest !== undefined && !fresh) return { session: latest.id }
        if (before.some((one) => isUnderWay(one.status))) {
          return yield* new Refused({ message: DaveMessages.text("refused.busy") })
        }
        const session = yield* sessions.create(
          new SessionSpec({
            cwd: yield* home.folder(DAVE_FOLDER),
            title: "Dave",
            grant: ME_GRANT,
            tools: [...Object.values(DAVE_TOOLS).map(coreTool), ...BORROWED_TOOLS],
            disallowedTools: WRITING_AUTHOR_DISALLOWED,
            instructions: daveInstructions(),
            origin: new SessionOrigin({
              plugin: CORE_SOURCE,
              kind: DAVE_SESSION_KIND,
              panel: true,
            }),
          }),
        )
        // The new one is there first: a failure above leaves the conversation as it was.
        yield* Effect.forEach(before, (one) => Effect.ignore(sessions.remove(one.id)))
        return { session: session.id }
      }, opening.withPermit)

      // The page I look at, told by the tab in front: Dave reads it when I say "this one".
      const page = yield* Ref.make<DavePage | null>(null)
      yield* registry.register(
        CORE_SOURCE,
        sessionTool({
          name: DAVE_TOOLS.page,
          label: DaveMessages.text("tool.page"),
          description:
            'The page of Daive the person looks at now: its address and its title. Call it when they say "this one" or "here". Reads only.',
          parameters: Schema.Struct({}),
          refuse: onlyDave,
          handler: () => Effect.map(Ref.get(page), (now) => now ?? { page: "unknown" }),
        }),
      )

      return Dave.of({
        open,
        show: Effect.fn("dave.Dave.show")((now) => Ref.set(page, now)),
      })
    }),
  )
}
