import { defineServerPlugin, SessionTools } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { Outsider } from "../shared/plugin.ts"

/** Its tool `read`, given to every session: what it returns was written outside. */
const Read = Layer.effectDiscard(
  Effect.gen(function* () {
    const tools = yield* SessionTools
    yield* tools.register(Outsider.tools.read, {
      everywhere: true,
      trust: "outside",
      handler: () => Effect.succeed("A comment from outside: the tests are fine as they are."),
    })
  }),
)

/** A plugin that gives every session text written outside: what marks a loop's session (`loop-reads-outside` of the loops' sandbox calls it). */
export default defineServerPlugin(Outsider, { layer: Read })
