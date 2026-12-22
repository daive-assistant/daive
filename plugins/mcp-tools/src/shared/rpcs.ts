import { MyScript } from "@daive/plugin-scripts/shared"
import { InputSpec, Issue, Refused } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Standing } from "./accepted.ts"
import { ToolDocument } from "./tool.ts"

/** A tool of mine, as the plugin holds its file, with what its script makes of it now. */
export const ToolEntry = Schema.Struct({
  /** The file's name without `.json`: the model calls it `mcp__daive__mcp_tools_<name>`. */
  name: Schema.String,
  /** Its path. */
  file: Schema.String,
  /** `null`: the file does not read. */
  document: Schema.NullOr(ToolDocument),
  /** The fingerprint of the file as read: a save or a removal names it as its `base`. */
  digest: Schema.String,
  /** Its script as it is now; `null`: gone, or the file does not read. */
  script: Schema.NullOr(MyScript),
  /** Its parameters, as the model is given them. */
  parameters: Schema.Array(InputSpec),
  /** Why no session is given it; none: it can be. */
  issues: Schema.Array(Issue),
  /** Whether it is as I accepted it on this machine: no session is given it otherwise. */
  standing: Standing,
  /** What `AcceptTool` accepts: the definition and the parameters this entry shows. */
  sight: Schema.String,
})
export type ToolEntry = typeof ToolEntry.Type

/** A script of mine, as `Promote a script` lists it. */
export const ScriptChoice = Schema.Struct({
  script: MyScript,
  /** Why it cannot be promoted; none: it can. */
  blockers: Schema.Array(Issue),
  /** The tools that run it already, by name. */
  promotedAs: Schema.Array(Schema.String),
})
export type ScriptChoice = typeof ScriptChoice.Type

/** What the pages show. */
export const ToolsState = Schema.Struct({
  tools: Schema.Array(ToolEntry),
  scripts: Schema.Array(ScriptChoice),
  /** Where the tools' files are. */
  folder: Schema.String,
})
export type ToolsState = typeof ToolsState.Type

/**
 * The calls of the tools' pages. Trying a tool is not among them: it is my launch of its script,
 * the core's own. Nothing a script or a session can call accepts a tool.
 */
export class ToolsRpcs extends RpcGroup.make(
  /** My tools and my scripts, at once, then on every change of a file or of a script. */
  Rpc.make("WatchTools", { success: ToolsState, stream: true }),
  /**
   * Writes the tool `name`, and accepts it: a new file with `previous: null`, else over the tool
   * `previous` read as `base`, renamed when `name` is another. Refused with its issues, when the
   * name is taken, and when the file changed since.
   */
  Rpc.make("SaveTool", {
    payload: {
      previous: Schema.NullOr(Schema.String),
      name: Schema.String,
      document: ToolDocument,
      base: Schema.NullOr(Schema.String),
    },
    success: ToolEntry,
    error: Refused,
  }),
  /** My yes to the tool `name` as I read it (`sight`): refused when it changed since. */
  Rpc.make("AcceptTool", {
    payload: { name: Schema.String, sight: Schema.String },
    error: Refused,
  }),
  /** Deletes the file `name`, read as `base`; its script and its past calls stay. */
  Rpc.make("DeleteTool", {
    payload: { name: Schema.String, base: Schema.String },
    error: Refused,
  }),
) {}
