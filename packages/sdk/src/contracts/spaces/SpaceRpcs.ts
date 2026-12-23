import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Subject } from "../actions/Action.ts"
import { DraftId, DraftSummary } from "../drafts/Draft.ts"
import { Refused } from "../values/Refused.ts"
import { Text } from "../values/Text.ts"
import {
  AloneAsked,
  Space,
  SpaceDraft,
  SpaceFollow,
  SpacePreview,
  SpaceSummary,
  SpaceView,
} from "./Space.ts"
import { SpaceDraftDocument, SpaceDraftEntry, SpaceDraftState } from "./SpaceDrafts.ts"

/** The spaces of the Focus mode. */
export class SpaceRpcs extends RpcGroup.make(
  /** Every space, in my order, at once and on every change. */
  Rpc.make("WatchSpaces", { success: Schema.Array(SpaceSummary), stream: true }),
  /** What the space `id` shows, at once and on every change. */
  Rpc.make("WatchSpace", {
    payload: { id: Schema.String },
    success: SpaceView,
    error: Refused,
    stream: true,
  }),
  /**
   * What a space that followed `follows` would hold, at once and on every change: while I look, the
   * plugins read it as they would for a space. It only reads.
   */
  Rpc.make("WatchSpacePreview", {
    payload: { follows: Schema.Array(SpaceFollow) },
    success: SpacePreview,
    error: Refused,
    stream: true,
  }),
  /**
   * Makes a space, with what I let Buddy start alone in it (`alone`, each as I saw it: refused, and
   * nothing made, when one changed since). A `message` that is not empty opens Buddy and leaves at
   * once; `unsent` says why when it could not, the space being made all the same. `from`: the draft
   * it is made of, which goes.
   */
  Rpc.make("CreateSpace", {
    payload: {
      draft: SpaceDraft,
      alone: Schema.Array(AloneAsked),
      message: Schema.String,
      from: Schema.NullOr(Schema.String),
    },
    success: Schema.Struct({ space: Space, unsent: Schema.NullOr(Text) }),
    error: Refused,
  }),
  /** The spaces I am making, the latest change first, at once and on every change. */
  Rpc.make("WatchSpaceDrafts", { success: Schema.Array(DraftSummary), stream: true }),
  /**
   * My first change of a new space, or my first message to Claude about it: its draft on disk.
   * Asked again with the same `id`, it gives the draft already there, as it is.
   */
  Rpc.make("CreateSpaceDraft", {
    payload: { id: DraftId, document: SpaceDraftDocument },
    success: SpaceDraftEntry,
    error: Refused,
  }),
  /** The draft `id`, at once and on every change (Claude writes in it); `Gone` last. */
  Rpc.make("WatchSpaceDraft", {
    payload: { id: Schema.String },
    success: SpaceDraftState,
    error: Refused,
    stream: true,
  }),
  /** Writes the draft `id`; `base` is the digest I read, refused when the file changed since. */
  Rpc.make("WriteSpaceDraft", {
    payload: {
      id: Schema.String,
      document: SpaceDraftDocument,
      base: Schema.NullOr(Schema.String),
    },
    success: SpaceDraftEntry,
    error: Refused,
  }),
  Rpc.make("DiscardSpaceDraft", { payload: { id: Schema.String }, error: Refused }),
  /** Opens the session that writes the draft `draft` with me. */
  Rpc.make("OpenSpaceAuthor", {
    payload: {
      draft: Schema.String,
      /** The session's name, in my words. */
      title: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(120))),
      /** A new conversation, instead of the latest one held about the same draft. */
      fresh: Schema.optionalKey(Schema.Boolean),
    },
    success: Schema.Struct({ session: Schema.String }),
    error: Refused,
  }),
  /** Saves what I wrote of the space `id`. */
  Rpc.make("SaveSpace", {
    payload: { id: Schema.String, draft: SpaceDraft },
    success: Space,
    error: Refused,
  }),
  /** Removes the space `id`: its targets, its runs and Buddy's session stay where they are. */
  Rpc.make("RemoveSpace", { payload: { id: Schema.String }, error: Refused }),
  /** Puts the space `id` aside, or brings it back. */
  Rpc.make("ParkSpace", {
    payload: { id: Schema.String, parked: Schema.Boolean },
    error: Refused,
  }),
  /** The run `run` was launched from the space `id`: it belongs to it, whatever it works on. */
  Rpc.make("KeepSpaceRun", {
    payload: { id: Schema.String, run: Schema.String },
    error: Refused,
  }),
  /** Buddy's session of the space `id`: the one it has, else a new one (always, when `fresh`). */
  Rpc.make("OpenSpaceBuddy", {
    payload: { id: Schema.String, fresh: Schema.optionalKey(Schema.Boolean) },
    success: Schema.Struct({ session: Schema.String }),
    error: Refused,
  }),
  /**
   * Lets Buddy start `subject` alone in the space `id`, as the action is now (`digest`, what I
   * saw), or makes it ask again (`digest: null`). Refused when the action changed since I saw it.
   */
  Rpc.make("LetSpaceAlone", {
    payload: {
      id: Schema.String,
      subject: Subject,
      digest: Schema.NullOr(Schema.String),
    },
    error: Refused,
  }),
  /** How free Buddy is in the space `id`: whether news wakes it, how many runs a day alone. */
  Rpc.make("SetSpaceBuddy", {
    payload: { id: Schema.String, awake: Schema.Boolean, alonePerDay: Schema.Int },
    error: Refused,
  }),
) {}
