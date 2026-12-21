import { literal } from "@daive/sdk/contracts"
import { definePlugin } from "@daive/sdk/plugin"
import { Catalog, defineServerPlugin, targetKind } from "@daive/sdk/server"
import { Effect, Layer, Stream } from "effect"

const ADDRESS = /^https:\/\/things\.test\/thing\/(\d+)$/

interface Thing {
  readonly id: string
}

/**
 * Its things, whose addresses it recognizes: its kind registers a moment after it loads, so that
 * it comes after the links that name them.
 */
export default defineServerPlugin(definePlugin("link-parser", {}), {
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      const catalog = yield* Catalog
      const kind = targetKind<Thing>({
        kind: "thing",
        label: literal("Thing"),
        plural: literal("Things"),
        trust: "own",
        fields: {},
        identify: (thing) => ({
          id: thing.id,
          label: `thing ${thing.id}`,
          title: `Thing ${thing.id}`,
          url: `https://things.test/thing/${thing.id}`,
          href: null,
          name: thing.id,
        }),
        values: () => ({}),
        resolve: (id) => Effect.succeed({ id }),
        parse: (text) => {
          const id = ADDRESS.exec(text)?.[1]
          return Effect.succeed(id === undefined ? null : { kind: "link-parser.thing", id })
        },
        workspaceFor: () => ({ _tag: "Nowhere", reason: literal("nowhere") }),
      })
      yield* Effect.forkScoped(
        Effect.gen(function* () {
          yield* Effect.sleep("300 millis")
          yield* catalog.registerTargetKind(kind)
          yield* catalog.publish("thing", Stream.make([{ id: "7" }]))
        }),
      )
    }),
  ),
})
