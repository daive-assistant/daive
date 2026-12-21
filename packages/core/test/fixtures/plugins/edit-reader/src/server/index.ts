import { defineServerPlugin, SessionEdits } from "@daive/sdk/server"
import { Effect } from "effect"
import { EditReader, EditReaderRpcs } from "../shared/plugin.ts"

/** Hands the test what `SessionEdits` gives it, as it gives it. */
export default defineServerPlugin(EditReader, {
  layer: EditReaderRpcs.toLayer(
    Effect.gen(function* () {
      const edits = yield* SessionEdits
      return EditReaderRpcs.of({ Edits: ({ session }) => edits.watch(session) })
    }),
  ),
})
