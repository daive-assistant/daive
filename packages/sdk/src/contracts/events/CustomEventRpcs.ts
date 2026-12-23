import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { DraftId, DraftSummary } from "../drafts/Draft.ts"
import { Issue } from "../values/Issue.ts"
import { Refused } from "../values/Refused.ts"
import { CustomEventDocument } from "./CustomEventDocument.ts"

/** An event I write as Daive holds it: its file, and its document when the file reads. */
export const CustomEventEntry = Schema.Struct({
  /** The file's name without `.json`: the event's key. */
  name: Schema.String,
  /** `null` when the file does not read (its issue says why). */
  document: Schema.NullOr(CustomEventDocument),
  /** `customEventIssues` of the document, or the file's own problem. */
  issues: Schema.Array(Issue),
  /** The fingerprint of the file as read: a save names it as its `base`. */
  digest: Schema.String,
  /** The file on disk. */
  file: Schema.String,
})
export type CustomEventEntry = typeof CustomEventEntry.Type

/** A draft of a new event as its editor follows it, or gone: saved as `savedAs`, or thrown away. */
export const CustomEventDraftState = Schema.TaggedUnion({
  Draft: { id: Schema.String, entry: CustomEventEntry },
  Gone: { savedAs: Schema.NullOr(Schema.String) },
})
export type CustomEventDraftState = typeof CustomEventDraftState.Type

/** The events I write (Tooling › Events): their files, the drafts of new ones, their author. */
export class CustomEventRpcs extends RpcGroup.make(
  /** Every event of mine, by name, at once and on every change (a save, a file edited by hand). */
  Rpc.make("WatchCustomEvents", { success: Schema.Array(CustomEventEntry), stream: true }),
  /**
   * Saves `document` as `<name>.json`. `previous` is the name it had (a rename removes the old
   * file); `base` the digest the editor read, refused when the file changed since. Refused with
   * its issues, by field, when the document has any. What is recorded next follows it.
   */
  Rpc.make("SaveCustomEvent", {
    payload: {
      document: CustomEventDocument,
      previous: Schema.NullOr(Schema.String),
      base: Schema.NullOr(Schema.String),
    },
    success: CustomEventEntry,
    error: Refused,
  }),
  /** Removes the event `name`: it can no longer be recorded; those recorded stay. */
  Rpc.make("DeleteCustomEvent", { payload: { name: Schema.String }, error: Refused }),
  /** My drafts of new events, the latest change first, at once and on every change. */
  Rpc.make("WatchCustomEventDrafts", { success: Schema.Array(DraftSummary), stream: true }),
  /**
   * My first change of a new event, or my first message to Claude about it: its draft on disk.
   * Asked again with the same `id`, it gives the draft already there, as it is.
   */
  Rpc.make("CreateCustomEventDraft", {
    payload: { id: DraftId, document: CustomEventDocument, origin: Schema.NullOr(Schema.String) },
    success: Schema.Struct({ id: DraftId, entry: CustomEventEntry }),
    error: Refused,
  }),
  /** The draft `id`, at once and on every change (Claude writes in it); `Gone` last. */
  Rpc.make("WatchCustomEventDraft", {
    payload: { id: Schema.String },
    success: CustomEventDraftState,
    error: Refused,
    stream: true,
  }),
  /** Writes `document` in the draft `id`; `base` as in `SaveCustomEvent`, `null` writes over it. */
  Rpc.make("WriteCustomEventDraft", {
    payload: {
      id: Schema.String,
      document: CustomEventDocument,
      base: Schema.NullOr(Schema.String),
    },
    success: CustomEventEntry,
    error: Refused,
  }),
  Rpc.make("DiscardCustomEventDraft", { payload: { id: Schema.String }, error: Refused }),
  /** The first save: `document` goes in my events, the draft goes, its author's sessions follow. */
  Rpc.make("PromoteCustomEventDraft", {
    payload: { id: Schema.String, document: CustomEventDocument },
    success: CustomEventEntry,
    error: Refused,
  }),
  /** Opens a session of the author beside the editor of a draft or of an event: it writes its file. */
  Rpc.make("OpenCustomEventAuthor", {
    payload: {
      about: Schema.TaggedUnion({
        Draft: { id: Schema.String },
        Event: { name: Schema.String },
      }),
      /** The session's name, in my words. */
      title: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(120))),
      /** A new conversation, instead of the latest one held about the same event. */
      fresh: Schema.optionalKey(Schema.Boolean),
    },
    success: Schema.Struct({ session: Schema.String }),
    error: Refused,
  }),
) {}
