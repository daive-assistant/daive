import { literal } from "@daive/sdk/contracts"
import { Catalog, defineServerPlugin } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"

/** Registers `ghost`, which its manifest does not declare: it cannot be loaded. */
export default defineServerPlugin({
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      yield* (yield* Catalog).registerActionKind({
        kind: "ghost",
        label: literal("Ghost"),
        definitions: Stream.empty,
        start: () => Effect.void,
      })
    }),
  ),
})
