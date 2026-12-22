import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { DraftId, DraftSummary } from "../drafts/Draft.ts"
import { Issue } from "../values/Issue.ts"
import { Refused } from "../values/Refused.ts"
import { SchemaDocument } from "./SchemaDocument.ts"

/** A schema I write as Daive holds it: its file, and its document when the file reads. */
export const SchemaEntry = Schema.Struct({
  /** The file's name without `.json`: the schema's key. */
  name: Schema.String,
  /** `null` when the file does not read (its issue says why). */
  document: Schema.NullOr(SchemaDocument),
  /** `schemaIssues` of the document, or the file's own problem. */
  issues: Schema.Array(Issue),
  /** The fingerprint of the file as read: a save names it as its `base`. */
  digest: Schema.String,
  /** The file on disk. */
  file: Schema.String,
})
export type SchemaEntry = typeof SchemaEntry.Type

/** A draft of a new schema as its editor follows it, or gone: saved as `savedAs`, or thrown away. */
export const SchemaDraftState = Schema.TaggedUnion({
  Draft: { id: Schema.String, entry: SchemaEntry },
  Gone: { savedAs: Schema.NullOr(Schema.String) },
})
export type SchemaDraftState = typeof SchemaDraftState.Type

/** The schemas I write (Settings › Schemas): their files, the drafts of new ones, their author. */
export class SchemaRpcs extends RpcGroup.make(
  /** Every schema of mine, by name, at once and on every change (a save, a file edited by hand). */
  Rpc.make("WatchSchemas", { success: Schema.Array(SchemaEntry), stream: true }),
  /**
   * Saves `document` as `<name>.json`. `previous` is the name it had (a rename removes the old
   * file); `base` the digest the editor read, refused when the file changed since. Refused with
   * its issues, by field, when the document has any. What holds a copy of it does not change.
   */
  Rpc.make("SaveSchema", {
    payload: {
      document: SchemaDocument,
      previous: Schema.NullOr(Schema.String),
      base: Schema.NullOr(Schema.String),
    },
    success: SchemaEntry,
    error: Refused,
  }),
  /** Removes the schema `name`: what holds a copy of it keeps it. */
  Rpc.make("DeleteSchema", { payload: { name: Schema.String }, error: Refused }),
  /** My drafts of new schemas, the latest change first, at once and on every change. */
  Rpc.make("WatchSchemaDrafts", { success: Schema.Array(DraftSummary), stream: true }),
  /**
   * My first change of a new schema, or my first message to Claude about it: its draft on disk.
   * Asked again with the same `id`, it gives the draft already there, as it is.
   */
  Rpc.make("CreateSchemaDraft", {
    payload: { id: DraftId, document: SchemaDocument, origin: Schema.NullOr(Schema.String) },
    success: Schema.Struct({ id: DraftId, entry: SchemaEntry }),
    error: Refused,
  }),
  /** The draft `id`, at once and on every change (Claude writes in it); `Gone` last. */
  Rpc.make("WatchSchemaDraft", {
    payload: { id: Schema.String },
    success: SchemaDraftState,
    error: Refused,
    stream: true,
  }),
  /** Writes `document` in the draft `id`; `base` as in `SaveSchema`, `null` writes over it. */
  Rpc.make("WriteSchemaDraft", {
    payload: { id: Schema.String, document: SchemaDocument, base: Schema.NullOr(Schema.String) },
    success: SchemaEntry,
    error: Refused,
  }),
  Rpc.make("DiscardSchemaDraft", { payload: { id: Schema.String }, error: Refused }),
  /** The first save: `document` goes in my schemas, the draft goes, its author's sessions follow. */
  Rpc.make("PromoteSchemaDraft", {
    payload: { id: Schema.String, document: SchemaDocument },
    success: SchemaEntry,
    error: Refused,
  }),
  /** Opens a session of the author beside the editor of a draft or of a schema: it writes its file. */
  Rpc.make("OpenSchemaAuthor", {
    payload: {
      about: Schema.TaggedUnion({
        Draft: { id: Schema.String },
        Schema: { name: Schema.String },
      }),
      /** The session's name, in my words. */
      title: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(120))),
      /** A new conversation, instead of the latest one held about the same schema. */
      fresh: Schema.optionalKey(Schema.Boolean),
    },
    success: Schema.Struct({ session: Schema.String }),
    error: Refused,
  }),
) {}
