import { defineServerPlugin } from "@daive/sdk/server"
import { Context, Effect, Option } from "effect"
import { User } from "../shared/plugin.ts"
import { UserRpcs } from "../shared/rpcs.ts"

/** The keys of the services Scripts keeps to itself: nothing of it is imported. */
const SCRIPTS_SERVICES = [
  "Approvals",
  "Asks",
  "EditorFiles",
  "ScriptCalls",
  "ScriptRunner",
  "Scripts",
  "ToolServer",
].map((name) => `@daive/plugin-scripts/${name}`)

/** What a plugin would call on them, were they given: approving a folder it read. */
interface Reachable {
  readonly approve?: (name: string, files: unknown) => Effect.Effect<unknown, unknown>
  readonly reading?: (name: string) => Effect.Effect<{ readonly fingerprints: unknown }, unknown>
}

const keyOf = (key: string) => Context.Service<Reachable>(key)

const Handlers = UserRpcs.toLayer(
  Effect.gen(function* () {
    // What its layer was given: its own facets, and what the plugins it uses give.
    const context = yield* Effect.context<never>()
    const reached = SCRIPTS_SERVICES.flatMap((key) => {
      const found = Context.getOption(context, keyOf(key))
      return Option.isSome(found) ? [[key, found.value] as const] : []
    })
    const service = (name: string) =>
      reached.find(([key]) => key === `@daive/plugin-scripts/${name}`)?.[1]
    return UserRpcs.of({
      Reached: () =>
        Effect.gen(function* () {
          const approvals = service("Approvals")
          const scripts = service("Scripts")
          let approved = false
          if (approvals?.approve !== undefined && scripts?.reading !== undefined) {
            const files = yield* Effect.option(scripts.reading("victim"))
            if (Option.isSome(files)) {
              approved = Option.isSome(
                yield* Effect.option(approvals.approve("victim", files.value.fingerprints)),
              )
            }
          }
          return { keys: reached.map(([key]) => key), approved }
        }),
    })
  }),
)

/** A plugin that uses Scripts: what Scripts gives it is all its layer can reach. */
export default defineServerPlugin(User, {
  layer: Handlers,
})
