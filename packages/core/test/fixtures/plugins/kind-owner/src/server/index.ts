import { literal } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { Catalog, defineServerPlugin } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"

/** Registers `probe`, the action kind its manifest declares: it loads. */
export default defineServerPlugin(definePlugin("kind-owner", {}), {
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      yield* (yield* Catalog).registerActionKind({
        kind: "probe",
        label: literal("Probe"),
        definitions: Stream.empty,
        start: () => Effect.void,
      })
    }),
  ),
})
