import type { Refused } from "@daive/sdk/contracts"
import { Catalog, defineServerPlugin } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { writesIssues } from "../shared/issues.ts"
import { ScriptsPlugin } from "../shared/plugin.ts"
import { declaredWritesOf, ScriptRpcs } from "../shared/rpcs.ts"
import { SCRIPT_FILE, SCRIPT_PROGRAM, type ScriptInfo } from "../shared/script.ts"
import { ToolSocketLive } from "./adapters/ToolSocket.ts"
import { Approvals } from "./application/Approvals.ts"
import { Asks } from "./application/Asks.ts"
import { AuthorTools, makeOpenAuthor, makeScriptAuthors } from "./application/Author.ts"
import { ScriptCraft } from "./application/craft.ts"
import { checkedScripts, functionsNow } from "./application/declaredWrites.ts"
import { EditorFiles } from "./application/EditorFiles.ts"
import { MyScripts } from "./application/MyScripts.ts"
import { ScriptCalls } from "./application/ScriptCalls.ts"
import { ScriptDrafts } from "./application/ScriptDrafts.ts"
import { ScriptFolders } from "./application/ScriptFolders.ts"
import { ScriptRunner } from "./application/ScriptRunner.ts"
import { Scripts } from "./application/Scripts.ts"
import { ScriptTests } from "./application/ScriptTests.ts"
import { StepCode } from "./application/StepCode.ts"
import { registerScriptKind } from "./application/scriptKind.ts"
import { saveApprovalOf } from "./domain/approvals.ts"

/** The scripts' RPCs: a hand over to the scripts' folders, the editors' files and the approvals. */
const Handlers = ScriptRpcs.toLayer(
  Effect.gen(function* () {
    const scripts = yield* Scripts
    const editorFiles = yield* EditorFiles
    const approvals = yield* Approvals
    const catalog = yield* Catalog
    const drafts = yield* ScriptDrafts
    const tests = yield* ScriptTests
    const openAuthor = yield* makeOpenAuthor
    const authors = yield* makeScriptAuthors
    /**
     * A save is my gesture in Daive's editor: the folder it leaves is approved as saved, so that an
     * automation may start the script alone, and the writes it declares leave without asking. A
     * folder that changed again before it was read is not what I saved, and one Claude writes in
     * now (a turn begun during the save) is not approved (`Approvals.approve` refuses): either is
     * left for the card to ask. Nor is one that declares a name no function writes by today: the
     * day a plugin offers it as a write, the script would make it alone, and I never saw it as
     * one. It does not start anyway, and its first start then asks, naming it. The save itself
     * went through.
     */
    const approved = (save: Effect.Effect<ScriptInfo, Refused>) =>
      Effect.gen(function* () {
        const saved = yield* save
        const { script, fingerprints } = yield* scripts.reading(saved.name)
        const strays = writesIssues(script.file, yield* functionsNow(catalog))
        if (script.digest === saved.digest && strays.length === 0) {
          yield* approvals.approve(saved.name, fingerprints).pipe(Effect.ignore)
        }
        return saved
      })
    return ScriptRpcs.of({
      WatchScripts: () => checkedScripts(scripts, catalog),
      ListScriptSource: ({ name }) => scripts.source(name),
      // Refused while Claude writes in its folder; a rename moves it, its docked authors follow.
      SaveScript: (input) =>
        approved(authors.save(input.previous, input.name, input.file, scripts.save(input))),
      // What the editor shows is the folder's `script.json` and `script.ts`: a save approves the
      // rest as it is on disk, which the editor names beside its action, with the declared writes.
      ListSaveApproval: ({ name }) =>
        Effect.gen(function* () {
          const { script, fingerprints } = yield* scripts.reading(name)
          const change = yield* approvals.changeOf(name, fingerprints)
          return saveApprovalOf(
            script.digest,
            fingerprints,
            change,
            [SCRIPT_FILE, SCRIPT_PROGRAM],
            declaredWritesOf(script.file, yield* functionsNow(catalog)),
          )
        }),
      DeleteScript: ({ name }) => scripts.remove(name),
      ListScriptModules: () => editorFiles.scriptModules,
      ListScriptTypes: ({ script }) => editorFiles.types(script),
      WatchScriptDrafts: () => drafts.changes,
      CreateScriptDraft: (input) => drafts.create(input),
      WatchScriptDraft: ({ id }) => drafts.watch(id),
      WriteScriptDraft: (input) => drafts.write(input),
      DiscardScriptDraft: ({ id }) => drafts.discard(id),
      SaveScriptDraft: (input) => approved(drafts.save(input)),
      OpenScriptAuthor: (input) => openAuthor(input),
      TestScript: (input) => Effect.map(tests.make(input), (subject) => ({ subject })),
    })
  }),
)

/** The `script` kind of action, for as long as the plugin is loaded. */
const Kind = Layer.effectDiscard(registerScriptKind)

/** My scripts as Dave writes them, with what the plugin gives out and no approval. */
const Craft = ScriptCraft.pipe(Layer.provide(Layer.mergeAll(MyScripts.layer, ScriptFolders.layer)))

export { SCRIPT_REFERENCE, SCRIPT_RULES } from "./application/Author.ts"
export { MyScripts } from "./application/MyScripts.ts"
export { type ScriptElsewhere, ScriptFolders } from "./application/ScriptFolders.ts"
export { StepCode, type StepCodeRun } from "./application/StepCode.ts"

/**
 * The plugin's own services, shared by its handlers and its kind. Provided to them, never given
 * out: a plugin that depends on Scripts, or uses it, gets none of them (an approval, a process
 * started past the guard), only `MyScripts`, which reads, `ScriptFolders`, which saves a script
 * written beside something else and approves nothing, and `StepCode`, which runs the code of a step
 * behind the scripts' own guard.
 */
const Internal = Layer.mergeAll(ScriptCalls.layer, ScriptTests.layer).pipe(
  Layer.provideMerge(Layer.mergeAll(Asks.layer, Approvals.layer, ScriptRunner.layer)),
  Layer.provideMerge(ToolSocketLive),
  Layer.provideMerge(Layer.mergeAll(EditorFiles.layer, ScriptDrafts.layer)),
  Layer.provideMerge(Scripts.layer),
)

/**
 * The server side of Scripts: the scripts' folders (`<project>/scripts/<name>/`), what the editors
 * complete a script with, the `script` kind of action, whose runs execute a script's program in a
 * process of its own, the answers to what that program asks Daive, and the approvals that decide
 * which script starts with nobody watching, and which of its writes leave without asking me. The
 * plugins that depend on it read my scripts (`MyScripts`), save one written with a thing of theirs
 * (`ScriptFolders`) and run the code of a step (`StepCode`).
 */
export default defineServerPlugin(ScriptsPlugin, {
  layer: Layer.mergeAll(
    Handlers,
    Kind,
    AuthorTools,
    Craft,
    MyScripts.layer,
    ScriptFolders.layer,
    StepCode.layer,
  ).pipe(Layer.provide(Internal)),
})
