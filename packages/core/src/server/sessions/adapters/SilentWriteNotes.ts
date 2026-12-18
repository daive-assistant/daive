import { Effect, Layer } from "effect"
import { WriteNotes } from "../ports/WriteNotes.ts"

/**
 * The `WriteNotes` that says nothing of any write: what the sessions are given where no plugin is
 * swapped (a test of the context alone). The adapter that reads the swaps is the app's
 * (`app/WriteNotes.ts`).
 */
export const SilentWriteNotes = {
  layer: Layer.succeed(
    WriteNotes,
    WriteNotes.of({
      noteOf: Effect.fn("sessions.WriteNotes.noteOf")((_file: string, _at: number) =>
        Effect.succeed(null),
      ),
    }),
  ),
}
