/** What the panel is shown of a session's browser. */

import { Text } from "@daive/sdk/contracts"
import { Schema } from "effect"

/** A gesture a card asks me about: what, on what, and where that is, in page pixels. */
export const Asking = Schema.Struct({
  label: Text,
  element: Schema.String,
  box: Schema.NullOr(
    Schema.Struct({
      x: Schema.Number,
      y: Schema.Number,
      width: Schema.Number,
      height: Schema.Number,
    }),
  ),
})
export type Asking = typeof Asking.Type

/** A box of the page that blocks it until it is answered. */
export const Dialog = Schema.Struct({
  kind: Schema.Literals(["alert", "confirm", "prompt", "beforeunload"]),
  text: Schema.String,
})
export type Dialog = typeof Dialog.Type

export const BrowserState = Schema.TaggedUnion({
  /** `last`: the address it was on, to open again. */
  Closed: {
    why: Schema.NullOr(Schema.Literals(["idle", "me", "crash"])),
    last: Schema.NullOr(Schema.String),
  },
  Starting: {},
  Live: {
    url: Schema.String,
    title: Schema.String,
    place: Schema.Literals(["local", "trusted", "outside"]),
    asking: Schema.NullOr(Asking),
    hand: Schema.Literals(["claude", "me"]),
    dialog: Schema.NullOr(Dialog),
  },
  /** `message`: what did not work, in the program's words. */
  Failed: { message: Schema.String },
})
export type BrowserState = typeof BrowserState.Type

export const CLOSED: BrowserState = { _tag: "Closed", why: null, last: null }

/** One picture of the page: base64 (a JPEG), its size in page pixels. */
export const Frame = Schema.Struct({
  seq: Schema.Number,
  image: Schema.String,
  width: Schema.Number,
  height: Schema.Number,
})
export type Frame = typeof Frame.Type
