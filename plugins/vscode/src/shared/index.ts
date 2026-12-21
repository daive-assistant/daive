import { Refused, Text } from "@daive/sdk/contracts"
import { definePlugin, setting } from "@daive/sdk/plugin"
import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { VsCodeMessages } from "../messages.ts"

export const PLUGIN_ID = "vscode"
/** code-server 4.N ships Code 1.N. To confirm with `code-server --help` before `args.ts` (« Risques »). */
export const MIN_CODE_SERVER = "4.100.0"

/** The programs looked for on the `PATH`, in this order: VS Code and its cousins. */
export const PROGRAMS = ["code", "cursor", "code-insiders", "codium"] as const
export type Program = (typeof PROGRAMS)[number]

const Line = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1))

/** Where to look once a folder is open. Mirrors `SideOpen` (with its `find`), plus `endLine`. */
export const OpenAt = Schema.Struct({
  /** Absolute, or relative to the folder. */
  file: Schema.String.check(Schema.isMaxLength(4096)),
  line: Schema.NullOr(Line),
  column: Schema.NullOr(Line),
  endLine: Schema.NullOr(Line),
  /** Text the file holds there (an edit's `new_string`): found once on disk, it gives the line. */
  find: Schema.NullOr(
    Schema.Struct({
      text: Schema.String.check(Schema.isMaxLength(2000)),
      /** Its first lines equal to `old_string`. */
      offset: Schema.Int,
    }),
  ),
  /** A git revision, "HEAD"; needs the extension. */
  diffWith: Schema.NullOr(Schema.String),
  /** Where that edit's lines are now; needs the extension. */
  toolUse: Schema.NullOr(Schema.String),
})
export type OpenAt = typeof OpenAt.Type

export const EditorWindow = Schema.Struct({
  id: Schema.String,
  beside: Schema.Boolean,
  /** Resolved, links followed. */
  folder: Schema.String,
  /** Held in this folder, latest first, 4 at most. */
  sessions: Schema.Array(Schema.String),
  file: Schema.NullOr(Schema.String),
  unsaved: Schema.Int,
  /** Its extension has this Daive's hash. */
  current: Schema.Boolean,
})
export type EditorWindow = typeof EditorWindow.Type

export const Beside = Schema.TaggedUnion({
  Missing: {},
  TooOld: { found: Schema.String, needed: Schema.String },
  Stopped: { at: Schema.NullOr(Schema.Number), idle: Schema.Boolean },
  Starting: { since: Schema.Number },
  /** A new `run` at each start. */
  Ready: { since: Schema.Number, run: Schema.String },
  Failed: { message: Text, detail: Schema.NullOr(Schema.String) },
})
export type Beside = typeof Beside.Type

export const EditorsState = Schema.Struct({
  beside: Beside,
  mine: Schema.NullOr(
    Schema.Struct({
      program: Schema.Literals(PROGRAMS),
      name: Schema.String,
      version: Schema.NullOr(Schema.String),
      companion: Schema.Literals(["missing", "old", "current", "unknown"]),
    }),
  ),
  /** The programs looked for, in order. */
  looked: Schema.Array(Schema.String),
  windows: Schema.Array(EditorWindow),
  /** What the setting resolves to now. */
  where: Schema.Literals(["beside", "window"]),
  copied: Schema.NullOr(Schema.Struct({ from: Schema.String, at: Schema.Number })),
  /** Shown outside production only. */
  rendezvous: Schema.NullOr(Schema.String),
})
export type EditorsState = typeof EditorsState.Type

/** What an editor asks of a page of Daive. Only the page that last had the focus receives it. */
export const EditorAsk = Schema.TaggedUnion({
  Mention: { id: Schema.String, sessions: Schema.Array(Schema.String), text: Schema.String },
  Back: { id: Schema.String, folder: Schema.String },
  Show: { id: Schema.String, session: Schema.String, seq: Schema.Int },
})
export type EditorAsk = typeof EditorAsk.Type

/** Errors on lines Claude wrote in a session's files, as an open window sees them now (step 7). */
export const Problems = Schema.Array(
  Schema.Struct({
    file: Schema.String,
    line: Line,
    message: Schema.String,
    source: Schema.NullOr(Schema.String),
  }),
)
export type Problems = typeof Problems.Type

/** The one setting: where VS Code opens. */
export const WHERE = setting.select({
  label: VsCodeMessages.text("where.label"),
  options: [
    { value: "auto", label: VsCodeMessages.text("where.auto") },
    { value: "beside", label: VsCodeMessages.text("where.beside") },
    { value: "window", label: VsCodeMessages.text("where.window") },
  ],
  default: "auto",
})

export class VsCodeRpcs extends RpcGroup.make(
  Rpc.make("WatchEditors", { success: EditorsState, stream: true }),
  /** Opens `folder`, starting code-server if needed. `frame`: what the page builds the frame's address from. */
  Rpc.make("OpenEditor", {
    payload: {
      folder: Schema.String,
      at: Schema.NullOr(OpenAt),
      where: Schema.Literals(["beside", "window"]),
    },
    success: Schema.Struct({
      folder: Schema.String,
      frame: Schema.NullOr(Schema.Struct({ port: Schema.Int, path: Schema.String })),
    }),
    error: Refused,
  }),
  Rpc.make("StopBeside", {}),
  /** Looks for the programs again. */
  Rpc.make("CheckEditors", {}),
  /** Into my own editor; only my click calls it. */
  Rpc.make("AddCompanion", { error: Refused }),
  Rpc.make("UseMySettings", { success: Schema.Struct({ copied: Schema.Int }), error: Refused }),
  Rpc.make("WatchEditorAsks", {
    payload: { client: Schema.String },
    success: EditorAsk,
    stream: true,
  }),
  /** Sent by a page when it gets the focus or becomes visible. */
  Rpc.make("Focused", { payload: { client: Schema.String } }),
  /** Step 7. */
  Rpc.make("WatchProblems", {
    payload: { session: Schema.String },
    success: Problems,
    stream: true,
  }),
) {}

/** The handle: the server, the web, the sandbox and the tests import it. */
export const VsCode = definePlugin(PLUGIN_ID, { rpcs: VsCodeRpcs, settings: { where: WHERE } })
