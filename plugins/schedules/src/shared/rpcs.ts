import { Issue, Refused, WorkspaceId } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { ScheduleDocument } from "./document.ts"
import { Here } from "./machine.ts"

/**
 * A schedule as the plugin holds it: its file and what this machine knows of it. A file that does
 * not decode is listed, with why; a schedule this machine knows whose file is gone is listed too.
 */
export const ScheduleEntry = Schema.Struct({
  /** The file's name without `.json`: the schedule's key, its rule's id. */
  name: Schema.String,
  /** `null`: the file does not decode, or is gone. */
  document: Schema.NullOr(ScheduleDocument),
  issues: Schema.Array(Issue),
  /** The fingerprint of the file as read: a save names it as its `base`. `""` when gone. */
  digest: Schema.String,
  file: Schema.String,
  state: Schema.Literals(["kept", "unreadable", "gone"]),
  here: Schema.NullOr(Here),
  /**
   * The folder is in a git working tree (a `.git` beside it or above): its file goes to everyone
   * at their next pull. Absent: it is not, as in the sandbox, whose folder is under its home.
   */
  inGit: Schema.optionalKey(Schema.Literal(true)),
})
export type ScheduleEntry = typeof ScheduleEntry.Type

export class ScheduleRpcs extends RpcGroup.make(
  /** Every schedule, by name: at once, then on every change of a file or of this machine. */
  Rpc.make("WatchSchedules", { success: Schema.Array(ScheduleEntry), stream: true }),
  /** Writes a new file named after its label, turns it on here, and gives its rule the start its kind allows. */
  Rpc.make("CreateSchedule", {
    payload: { document: ScheduleDocument },
    success: ScheduleEntry,
    error: Refused,
  }),
  /** `base`: the digest read. Refused when the file changed since. */
  Rpc.make("SaveSchedule", {
    payload: { name: Schema.String, document: ScheduleDocument, base: Schema.String },
    success: ScheduleEntry,
    error: Refused,
  }),
  /** `from`: `"now"`, a date to come (a pause that ends), or `null` (until I resume). */
  Rpc.make("SetScheduleHere", {
    payload: {
      name: Schema.String,
      on: Schema.Boolean,
      from: Schema.NullOr(Schema.Union([Schema.Literal("now"), Schema.Number])),
      workspace: Schema.optionalKey(WorkspaceId),
    },
    error: Refused,
  }),
  /** Deletes its file, then forgets its rule and what this machine knows; its runs stay. `forget`: the file is already gone. */
  Rpc.make("DeleteSchedule", {
    payload: { name: Schema.String, base: Schema.String, forget: Schema.Boolean },
    error: Refused,
  }),
) {}
