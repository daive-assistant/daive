import { defineServerPlugin } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { ToolsPlugin } from "../shared/plugin.ts"
import { ToolsRpcs } from "../shared/rpcs.ts"
import { ToolCraft } from "./application/craft.ts"
import { ToolPermissions } from "./application/permissions.ts"
import { Registration } from "./application/Registration.ts"
import { Tools } from "./application/Tools.ts"

/** The calls of the pages: a hand over to `Tools`. */
const Handlers = ToolsRpcs.toLayer(
  Effect.gen(function* () {
    const tools = yield* Tools
    return ToolsRpcs.of({
      WatchTools: () => tools.changes,
      SaveTool: (input) => tools.save(input),
      AcceptTool: ({ name, sight }) => tools.accept(name, sight),
      DeleteTool: ({ name, base }) => tools.remove(name, base),
    })
  }),
)

/**
 * The server side of MCP Tools: the files of my tools and which I accepted here (`Tools`), given to
 * the sessions as tools (`Registration`) whose calls each launch a script through Scripts' own
 * action, and the calls of the pages.
 */
export default defineServerPlugin(ToolsPlugin, {
  layer: Layer.mergeAll(Handlers, Registration, ToolCraft, ToolPermissions).pipe(
    Layer.provide(Tools.layer),
  ),
})
