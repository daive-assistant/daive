import { defineServerPlugin } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { ScriptMessages } from "../messages.ts"
import { ScriptRpcs } from "../shared/rpcs.ts"
import { SCRIPT_FILE, SCRIPT_PROGRAM } from "../shared/script.ts"
import { ToolSocketLive } from "./adapters/ToolSocket.ts"
import { Approvals } from "./application/Approvals.ts"
import { Asks } from "./application/Asks.ts"
import { EditorFiles } from "./application/EditorFiles.ts"
import { digestOfFingerprints } from "./application/folderFiles.ts"
import { ScriptCalls } from "./application/ScriptCalls.ts"
import { ScriptRunner } from "./application/ScriptRunner.ts"
import { Scripts } from "./application/Scripts.ts"
import { registerScriptKind } from "./application/scriptKind.ts"
import { saveApprovalOf } from "./domain/approvals.ts"
import { MESSAGE_NOTICE } from "./domain/calls.ts"

/** The scripts' RPCs: a hand over to the scripts' folders, the editors' files and the approvals. */
const Handlers = ScriptRpcs.toLayer(
  Effect.gen(function* () {
    const scripts = yield* Scripts
    const editorFiles = yield* EditorFiles
    const approvals = yield* Approvals
    return ScriptRpcs.of({
      WatchScripts: () => scripts.changes,
      ListScriptSource: ({ name }) => scripts.source(name),
      // A save is my gesture in Daive's editor: the folder it leaves is approved as saved, so that
      // an automation may start the script alone. A folder that changed again before it was read
      // is not what I saved: it is left for the card to ask.
      SaveScript: (input) =>
        Effect.gen(function* () {
          const saved = yield* scripts.save(input)
          const fingerprints = yield* scripts.fingerprints(saved.name)
          if (digestOfFingerprints(fingerprints) === saved.digest) {
            yield* approvals.approve(saved.name, fingerprints)
          }
          return saved
        }),
      // What the editor shows is the folder's `script.json` and `script.ts`: a save approves the
      // rest as it is on disk, which the editor names beside its action.
      ListSaveApproval: ({ name }) =>
        Effect.gen(function* () {
          const fingerprints = yield* scripts.fingerprints(name)
          const change = yield* approvals.changeOf(name, fingerprints)
          return saveApprovalOf(digestOfFingerprints(fingerprints), fingerprints, change, [
            SCRIPT_FILE,
            SCRIPT_PROGRAM,
          ])
        }),
      DeleteScript: ({ name }) => scripts.remove(name),
      ListScriptModules: () => editorFiles.scriptModules,
      ListScriptTypes: ({ script }) => editorFiles.types(script),
    })
  }),
)

/** The `script` kind of action, for as long as the plugin is loaded. */
const Kind = Layer.effectDiscard(registerScriptKind)

/**
 * The plugin's own services, shared by its handlers and its kind. Provided to them, never given
 * out: a plugin that uses Scripts gets none of them (an approval, a process started past the
 * guard), only what the core gives every plugin.
 */
const Internal = ScriptCalls.layer.pipe(
  Layer.provideMerge(Layer.mergeAll(Asks.layer, Approvals.layer, ScriptRunner.layer)),
  Layer.provideMerge(ToolSocketLive),
  Layer.provideMerge(EditorFiles.layer),
  Layer.provideMerge(Scripts.layer),
)

/**
 * The server side of Scripts: the scripts' folders (`<project>/scripts/<name>/`), what the editors
 * complete a script with, the `script` kind of action, whose runs execute a script's program in a
 * process of its own, the answers to what that program asks Daive, and the approvals that decide
 * which script a rule may start alone.
 */
export default defineServerPlugin({
  rpcs: ScriptRpcs,
  layer: Layer.mergeAll(Handlers, Kind).pipe(Layer.provide(Internal)),
  notices: [
    {
      kind: MESSAGE_NOTICE,
      label: ScriptMessages.text("notice.message"),
      help: ScriptMessages.text("notice.messageHelp"),
      level: "info",
    },
  ],
})
