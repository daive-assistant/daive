/** What I do on the page while I drive: a mouse or a key, in page pixels. */

import { Schema } from "effect"

export const PanelInput = Schema.TaggedUnion({
  Mouse: {
    type: Schema.Literals(["down", "up", "move", "wheel"]),
    x: Schema.Number,
    y: Schema.Number,
    button: Schema.Literals(["none", "left", "middle", "right"]),
    clicks: Schema.Int,
    dx: Schema.Number,
    dy: Schema.Number,
    /** Alt 1, Control 2, Meta 4, Shift 8, as a browser counts them. */
    modifiers: Schema.Int,
  },
  Key: {
    type: Schema.Literals(["down", "up"]),
    key: Schema.String.check(Schema.isMaxLength(40)),
    code: Schema.String.check(Schema.isMaxLength(40)),
    /** The character it writes, empty for a key that writes none. */
    text: Schema.String.check(Schema.isMaxLength(2)),
    modifiers: Schema.Int,
  },
})
export type PanelInput = typeof PanelInput.Type
