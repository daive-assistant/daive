import { defineCue, defineSandboxPlugin, FakeStore, SandboxControl } from "@daive/sdk/sandbox"
import { Effect, Layer, Schema, SubscriptionRef } from "effect"
import { HttpRouter, HttpServerResponse } from "effect/http"

const Item = Schema.Struct({ id: Schema.String, title: Schema.String })
const World = Schema.Struct({ items: Schema.Array(Item) })

/** The fake service's world, made on first use, kept by the sandbox across its restarts. */
const world = Effect.gen(function* () {
  return yield* (yield* FakeStore).ref("world", World, () => ({
    items: [{ id: "1", title: "First" }],
  }))
})

/** The fake service: its items, and whether it is up. */
const routes = Layer.unwrap(
  Effect.gen(function* () {
    const held = yield* world
    return Layer.mergeAll(
      HttpRouter.add("GET", "/items", () =>
        Effect.map(SubscriptionRef.get(held), (now) => HttpServerResponse.jsonUnsafe(now.items)),
      ),
      HttpRouter.add("GET", "/health", () => Effect.succeed(HttpServerResponse.text("up"))),
    )
  }),
)

export default defineSandboxPlugin({
  remote: { routes },
  seed: (seed) =>
    seed.remoteUrl === null ? Effect.void : seed.settings.save({ address: seed.remoteUrl }),
  cues: [
    defineCue({
      name: "item-added",
      description: "The service gets a new item",
      args: Schema.Struct({ title: Schema.String }),
      run: ({ title }) =>
        Effect.gen(function* () {
          yield* SubscriptionRef.update(yield* world, (now) => ({
            items: [...now.items, { id: String(now.items.length + 1), title }],
          }))
          yield* (yield* SandboxControl).refreshSources("relay")
        }),
    }),
  ],
})
