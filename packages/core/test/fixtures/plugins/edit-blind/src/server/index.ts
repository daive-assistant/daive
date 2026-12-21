import { defineServerPlugin, SessionEdits } from "@daive/sdk/server"
import { Effect } from "effect"
import { EditBlind, EditBlindRpcs } from "../shared/plugin.ts"

/** Hands the test what `SessionEdits` gives it, as it gives it. */
export default defineServerPlugin(EditBlind, {
  layer: EditBlindRpcs.toLayer(
    Effect.gen(function* () {
      const edits = yield* SessionEdits
      return EditBlindRpcs.of({ Edits: ({ session }) => edits.watch(session) })
    }),
  ),
})
