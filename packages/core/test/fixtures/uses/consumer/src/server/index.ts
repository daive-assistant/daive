import { defineServerPlugin } from "@daive/sdk/server"
import { Effect, Layer, Option } from "effect"
import { seen, Word } from "../../../seen.ts"

export default defineServerPlugin({
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      const word = yield* Effect.serviceOption(Word)
      seen.push(Option.match(word, { onNone: () => null, onSome: (one) => one.word }))
    }),
  ),
})
