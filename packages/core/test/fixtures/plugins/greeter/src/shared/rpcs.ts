import { PermissionMode, Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

/** What the plugin says of itself, from what the core gave it. */
export const About = Schema.Struct({
  id: Schema.String,
  mode: Schema.String,
  dataDirectory: Schema.String,
  authoredDirectory: Schema.String,
  claudeDirectory: Schema.NullOr(Schema.String),
  /** The ids of the plugins of the project, as its `Plugins` facet says them. */
  plugins: Schema.Array(Schema.String),
})

/** The plugin's own RPCs, which the tests call on its WebSocket. */
export class GreeterRpcs extends RpcGroup.make(
  /** Greets `name`, and counts the greetings in a file of its own. */
  Rpc.make("Greet", { payload: { name: Schema.String }, success: Schema.String }),
  Rpc.make("About", { success: About }),
  /** Opens a session of its own in `cwd`, in the mode given if any; its id. */
  Rpc.make("OpenSession", {
    payload: { cwd: Schema.String, permissionMode: Schema.optionalKey(PermissionMode) },
    success: Schema.String,
    error: Refused,
  }),
) {}
