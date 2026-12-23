import { Schema } from "effect"
import { Text } from "../values/Text.ts"
import { SpaceDraft } from "./Space.ts"

/**
 * A space I am making, as its draft's file holds it (`space.json`): what I write, or what Claude
 * writes with me. It makes nothing by itself: I create the space, and nothing of it leaves nor is
 * let start alone before.
 */
export const SpaceDraftDocument = Schema.Struct({
  version: Schema.Literal(1),
  ...SpaceDraft.fields,
  /** What Buddy gets first, once I create the space; empty: nothing leaves. */
  message: Schema.String,
  /**
   * The actions Claude thinks Buddy could start alone, by their whole name (`workflow:fix`): shown
   * to me beside each, never granted by this file.
   */
  suggested: Schema.Array(Schema.String),
})
export type SpaceDraftDocument = typeof SpaceDraftDocument.Type

export const EMPTY_SPACE_DRAFT: SpaceDraftDocument = {
  version: 1,
  name: "",
  note: "",
  follows: [],
  message: "",
  suggested: [],
}

const decodeText = Schema.decodeUnknownResult(Schema.fromJsonString(SpaceDraftDocument))

/** The draft the text of a file holds, or why it does not read. */
export const readSpaceDraft = (text: string) => decodeText(text)

/** The text of a draft's file. */
export const spaceDraftText = (document: SpaceDraftDocument): string =>
  `${JSON.stringify(document, null, 2)}\n`

/** A draft's file as it stands. */
export const SpaceDraftEntry = Schema.Struct({
  /** `null` when the file does not read: `problem` says why. */
  document: Schema.NullOr(SpaceDraftDocument),
  problem: Schema.NullOr(Text),
  /** The fingerprint of its text, which a write names as what it read. */
  digest: Schema.String,
  file: Schema.String,
})
export type SpaceDraftEntry = typeof SpaceDraftEntry.Type

/** A draft as the assistant follows it, or gone: made into the space `savedAs`, or thrown away. */
export const SpaceDraftState = Schema.TaggedUnion({
  Draft: { id: Schema.String, entry: SpaceDraftEntry },
  Gone: { savedAs: Schema.NullOr(Schema.String) },
})
export type SpaceDraftState = typeof SpaceDraftState.Type

/** What `SessionOrigin.kind` says of the sessions that write a space with me. */
export const SPACE_AUTHOR_KIND = "space-author"
