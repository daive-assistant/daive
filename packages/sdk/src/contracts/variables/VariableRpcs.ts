import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Issue } from "../values/Issue.ts"
import { Refused } from "../values/Refused.ts"
import { Value } from "../values/Value.ts"
import { VariableDocument } from "./VariableDocument.ts"

/** A variable as Daive holds it: its file, its document when the file reads, my approval of it. */
export const VariableEntry = Schema.Struct({
  /** The file's name without `.json`: the variable's name. */
  name: Schema.String,
  /** `null` when the file does not read (its issue says why). */
  document: Schema.NullOr(VariableDocument),
  /** `variableIssues` of the document, or the file's own problem. */
  issues: Schema.Array(Issue),
  /** The fingerprint of the file as read: a save and an approval name it as their `base`. */
  digest: Schema.String,
  /** The file on disk. */
  file: Schema.String,
  /** Its type and value are as I saved or approved them on this machine. */
  approved: Schema.Boolean,
  /** The value I last saved or approved here; `null` when I never did. */
  approvedValue: Schema.NullOr(Value),
})
export type VariableEntry = typeof VariableEntry.Type

/** The variables of the project (Settings › Variables): their files, and my approval of each. */
export class VariableRpcs extends RpcGroup.make(
  /** Every variable, by name, at once and on every change (a save, a `git pull`, an approval). */
  Rpc.make("WatchVariables", { success: Schema.Array(VariableEntry), stream: true }),
  /**
   * Saves `document` as `<name>.json`, approved: I wrote it. `previous` is the name it had (a
   * rename removes the old file); `base` the digest the editor read, refused when the file changed
   * since. Refused with its issues, by field, when the document has any.
   */
  Rpc.make("SaveVariable", {
    payload: {
      document: VariableDocument,
      previous: Schema.NullOr(Schema.String),
      base: Schema.NullOr(Schema.String),
    },
    success: VariableEntry,
    error: Refused,
  }),
  /** Removes the variable `name`: what uses it no longer starts. */
  Rpc.make("DeleteVariable", { payload: { name: Schema.String }, error: Refused }),
  /** My yes to the variable `name` as its file `base` holds it, on this machine. */
  Rpc.make("ApproveVariable", {
    payload: { name: Schema.String, base: Schema.String },
    error: Refused,
  }),
) {}
