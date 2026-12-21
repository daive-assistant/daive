import { Refused } from "@daive/sdk/contracts"
import { defineServerPlugin } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"
import { VsCodeMessages } from "../messages.ts"
import { VsCode, VsCodeRpcs } from "../shared/index.ts"
import { Editors } from "./application/Editors.ts"
import { MyEditor } from "./application/MyEditor.ts"
import { Programs } from "./ports/Programs.ts"

/**
 * The RPCs. What later steps bring answers as little as it can until then: nothing runs beside the
 * conversation to stop (`StopBeside`), no page is asked anything (`WatchEditorAsks`, `Focused`), no
 * window reports a problem (`WatchProblems`), and the extension and my settings are refused
 * (`AddCompanion`, `UseMySettings`).
 */
const Handlers = VsCodeRpcs.toLayer(
  Effect.gen(function* () {
    const editors = yield* Editors
    return {
      WatchEditors: () => editors.watch,
      OpenEditor: ({ folder, at, where }) => editors.open(folder, at, where),
      StopBeside: () => Effect.void,
      CheckEditors: () => editors.check,
      AddCompanion: () =>
        Effect.fail(new Refused({ message: VsCodeMessages.text("refused.companionLater") })),
      UseMySettings: () =>
        Effect.fail(new Refused({ message: VsCodeMessages.text("refused.settingsLater") })),
      WatchEditorAsks: () => Stream.never,
      Focused: () => Effect.void,
      WatchProblems: () => Stream.concat(Stream.make([]), Stream.never),
    }
  }),
)

export default defineServerPlugin(VsCode, {
  layer: Handlers.pipe(
    Layer.provide(Editors.layer),
    Layer.provide(MyEditor.layer),
    Layer.provide(Programs.layer),
  ),
})
