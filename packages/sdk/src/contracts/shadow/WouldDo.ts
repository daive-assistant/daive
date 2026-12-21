import { Schema } from "effect"
import { OperationPreview } from "../actions/OperationPreview.ts"

/**
 * What a dry run (`Grant.shadow`) held at one of the doors a write leaves Daive by, instead of
 * sending it: kept for me to read, never sent.
 * - `function`: a function that writes, called by a body (`RunScope.call`);
 * - `tool`: a tool of Daive that `writes`, called in a session of the run;
 * - `claude`: what Claude Code asked permission for (a command, an edit, a question): Daive said no.
 */
export const WouldDoDoor = Schema.Literals(["function", "tool", "claude"])
export type WouldDoDoor = typeof WouldDoDoor.Type

export const WouldDo = Schema.Struct({
  /** `<run>#<n>`, `n` from 1, in the order held. */
  id: Schema.String,
  /** The run it was held for: the dry run itself, or one of its steps. */
  run: Schema.String,
  /** The session it was asked from; `null` for a body's call. */
  session: Schema.NullOr(Schema.String),
  door: WouldDoDoor,
  /** A function's or tool's whole id (`gitlab.post_review`), or Claude Code's tool (`Bash`). */
  name: Schema.String,
  /** The card a live run would have shown; `null` when the door has none. */
  preview: Schema.NullOr(OperationPreview),
  /** Without a preview: what was asked, as JSON, scrubbed and cut. */
  asked: Schema.NullOr(Schema.Struct({ input: Schema.String, cut: Schema.Boolean })),
  /** When it was held, epoch milliseconds. */
  at: Schema.Number,
})
export type WouldDo = typeof WouldDo.Type

/** What a run held, and how many more it held past what is kept (`WOULD_KEPT`). */
export const WouldDos = Schema.Struct({ items: Schema.Array(WouldDo), dropped: Schema.Int })
export type WouldDos = typeof WouldDos.Type

/** How many held writes a run keeps; past it, only counted (`dropped`). */
export const WOULD_KEPT = 100
/** What a request's input keeps, in characters, once written as JSON. */
export const WOULD_INPUT_CHARS = 4_096
/** What a preview's text keeps, in characters: cut past it, and said so. */
export const WOULD_TEXT_CHARS = 16_384

export const NO_WOULD_DOS: WouldDos = { items: [], dropped: 0 }
