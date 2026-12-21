import { defineServerPlugin } from "@daive/sdk/server"
import { Effect, Layer } from "effect"
import { VsCode, VsCodeRpcs } from "../shared/index.ts"
import { CompanionSocket } from "./adapters/CompanionSocket.ts"
import { BesideEditor } from "./application/BesideEditor.ts"
import { CompanionPackage } from "./application/CompanionPackage.ts"
import { Companions } from "./application/Companions.ts"
import { Editors } from "./application/Editors.ts"
import { MyEditor } from "./application/MyEditor.ts"
import { MySettings } from "./application/MySettings.ts"
import { Programs } from "./ports/Programs.ts"

/** The RPCs: each hands over to a service. */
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
      UseMySettings: () => Effect.map(editors.useMySettings, (copied) => ({ copied })),
      WatchEditorAsks: ({ client }) => editors.asks(client),
      Focused: ({ client }) => editors.focused(client),
      WatchProblems: ({ session }) => companions.problems(session),
    }
  }),
)

export default defineServerPlugin(VsCode, {
  layer: Handlers.pipe(
    Layer.provide(Editors.layer),
    Layer.provide(BesideEditor.layer),
    Layer.provide(MyEditor.layer),
    Layer.provide(MySettings.layer),
    Layer.provide(Companions.layer),
    Layer.provide(CompanionSocket.layer),
    Layer.provide(CompanionPackage.layer),
    Layer.provide(Programs.layer),
  ),
})
