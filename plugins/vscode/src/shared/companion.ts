import { SessionEdit } from "@daive/sdk/contracts"
import { Schema } from "effect"
import { OpenAt } from "./index.ts"

/**
 * What the extension and Daive say to each other: one line of JSON a message, on a Unix socket of
 * the rendezvous. A message of a kind the reader does not know is ignored; a `Hello` of a protocol
 * it does not speak is answered `Bye`. The extension's runtime says the same shapes again as plain
 * types (`runtime/wire.ts`): a test decodes each with these schemas, and the other way round.
 */

/** The protocol both sides speak. */
export const COMPANION_PROTOCOL = 1

/** The most a line may weigh, in bytes: a longer one closes the connection. */
export const COMPANION_LINE_MAX = 1024 * 1024

export const FromEditor = Schema.TaggedUnion({
  Hello: {
    v: Schema.Literal(1),
    /** The content hash of the extension's package. */
    companion: Schema.String,
    window: Schema.String,
    beside: Schema.Boolean,
    folders: Schema.Array(Schema.String),
    app: Schema.String,
  },
  /** 200 ms after the last change. `busy`: a command runs in one of its terminals, or a debugger does. */
  At: { file: Schema.NullOr(Schema.String), unsaved: Schema.Int, busy: Schema.Boolean },
  Mention: {
    file: Schema.String,
    from: Schema.Int,
    to: Schema.Int,
    turn: Schema.NullOr(Schema.Int),
  },
  Back: {},
  Show: { session: Schema.String, seq: Schema.Int },
  Opened: { n: Schema.Int, ok: Schema.Boolean, gone: Schema.Boolean },
  /** Errors on lines Claude wrote, per file (step 7). */
  Problems: {
    file: Schema.String,
    items: Schema.Array(
      Schema.Struct({
        line: Schema.Int,
        message: Schema.String.check(Schema.isMaxLength(300)),
        source: Schema.NullOr(Schema.String),
      }),
    ),
  },
})
export type FromEditor = typeof FromEditor.Type

export const ToEditor = Schema.TaggedUnion({
  Welcome: { v: Schema.Literal(1), project: Schema.String },
  /** Not a folder this Daive holds, or a protocol it does not speak. */
  Bye: { reason: Schema.Literals(["folder", "version"]) },
  Open: { n: Schema.Int, at: OpenAt, focus: Schema.Boolean },
  /** 512 KiB per message at most; `reset` on the first message of a session only. */
  Trail: {
    session: Schema.String,
    title: Schema.String,
    reset: Schema.Boolean,
    edits: Schema.Array(SessionEdit),
  },
  /** One line of the status bar, 4 s: a key of `vscode.companion`, its parameters as text. */
  Say: { key: Schema.String, params: Schema.Record(Schema.String, Schema.String) },
})
export type ToEditor = typeof ToEditor.Type
