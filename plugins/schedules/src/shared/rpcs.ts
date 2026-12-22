import { DraftId, DraftSummary, Issue, Refused, WorkspaceId } from "@daive/sdk/contracts"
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

/** A draft of a new schedule as its editor follows it: its file, or gone (`savedAs` what it became). */
export const ScheduleDraftState = Schema.TaggedUnion({
  Draft: { entry: ScheduleEntry },
  Gone: { savedAs: Schema.NullOr(Schema.String) },
})
export type ScheduleDraftState = typeof ScheduleDraftState.Type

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
  /** My drafts of new schedules, the latest change first, at once and on every change. */
  Rpc.make("WatchScheduleDrafts", { success: Schema.Array(DraftSummary), stream: true }),
  /**
   * My first change of a new schedule, or my first message to Claude about it: its draft on disk
   * (`<data>/drafts/<id>/schedule.json`). Asked again with the same `id`, it gives the draft already
   * there, as it is. A draft runs nothing. `origin` says what it was made from.
   */
  Rpc.make("CreateScheduleDraft", {
    payload: { id: DraftId, document: ScheduleDocument, origin: Schema.NullOr(Schema.String) },
    success: ScheduleEntry,
    error: Refused,
  }),
  /** The draft `id`, at once and on every change (Claude writes in it); `Gone` last. */
  Rpc.make("WatchScheduleDraft", {
    payload: { id: Schema.String },
    success: ScheduleDraftState,
    error: Refused,
    stream: true,
  }),
  /**
   * Writes `document` in the draft `id` (the editor's autosave). `base`: the digest of the file the
   * editor read, refused when it changed since; `null` writes over it (« Keep mine »).
   */
  Rpc.make("WriteScheduleDraft", {
    payload: { id: Schema.String, document: ScheduleDocument, base: Schema.NullOr(Schema.String) },
    success: ScheduleEntry,
    error: Refused,
  }),
  Rpc.make("DiscardScheduleDraft", { payload: { id: Schema.String }, error: Refused }),
  /**
   * « Create the schedule »: `CreateSchedule` with `document`, what I see in the form, then the
   * draft goes. Refused while Claude is writing in it.
   */
  Rpc.make("PromoteScheduleDraft", {
    payload: { id: Schema.String, document: ScheduleDocument },
    success: ScheduleEntry,
    error: Refused,
  }),
  /**
   * Opens the author docked beside the editor of the draft `draft`: it writes that draft's file.
   * `title`: the session's name, in the person's words. `fresh`: a new conversation.
   */
  Rpc.make("OpenAuthor", {
    payload: {
      draft: Schema.String,
      title: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(120))),
      fresh: Schema.optionalKey(Schema.Boolean),
    },
    success: Schema.Struct({ session: Schema.String }),
    error: Refused,
  }),
) {}
