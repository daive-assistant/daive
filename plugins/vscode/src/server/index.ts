import { Refused } from "@daive/sdk/contracts"
import { defineServerPlugin } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { VsCodeMessages } from "../messages.ts"
import { VsCode, VsCodeRpcs } from "../shared/index.ts"
import { CompanionSocket } from "./adapters/CompanionSocket.ts"
import { BesideEditor } from "./application/BesideEditor.ts"
import { CompanionPackage } from "./application/CompanionPackage.ts"
import { Companions } from "./application/Companions.ts"
import { Editors } from "./application/Editors.ts"
import { MyEditor } from "./application/MyEditor.ts"
import { Programs } from "./ports/Programs.ts"

/**
 * The RPCs. What a later step brings answers as little as it can until then: my settings are
 * refused (`UseMySettings`).
 */
const Handlers = VsCodeRpcs.toLayer(
  Effect.gen(function* () {
    const editors = yield* Editors
    const companions = yield* Companions
    return {
      WatchEditors: () => editors.watch,
      OpenEditor: ({ folder, at, where }) => editors.open(folder, at, where),
      StopBeside: () => editors.stopBeside,
      CheckEditors: () => editors.check,
      AddCompanion: () => editors.addCompanion,
      UseMySettings: () =>
        Effect.fail(new Refused({ message: VsCodeMessages.text("refused.settingsLater") })),
      WatchEditorAsks: ({ client }) => editors.asks(client),
      Focused: ({ client }) => editors.focused(client),
      WatchProblems: ({ session }) => companions.problems(session),
    }
  }),
)

export default defineServerPlugin(VsCode, {
  layer: Handlers.pipe(
    Layer.provide(Editors.layer),
    Layer.provide(MyEditor.layer),
    Layer.provide(BesideEditor.layer),
    Layer.provide(Companions.layer),
    Layer.provide(CompanionSocket.layer),
    Layer.provide(CompanionPackage.layer),
    Layer.provide(Programs.layer),
  ),
})
