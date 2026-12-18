import {
  defineCue,
  defineSandboxPlugin,
  FakeStore,
  FakeWrites,
  SandboxControl,
} from "@daive/sdk/sandbox"
import { Effect, Layer, Schema, SubscriptionRef } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { Relay } from "../shared/plugin.ts"

const Item = Schema.Struct({ id: Schema.String, title: Schema.String })
const World = Schema.Struct({ items: Schema.Array(Item) })

/** The fake service's world, made on first use, kept by the sandbox across its restarts. */
const world = Effect.gen(function* () {
  return yield* (yield* FakeStore).ref("world", World, () => ({
    items: [{ id: "1", title: "First" }],
  }))
})

/** The fake service: its items, a new one, and whether it is up. */
const routes = Layer.unwrap(
  Effect.gen(function* () {
    const held = yield* world
    const writes = yield* FakeWrites
    return Layer.mergeAll(
      // A write it takes: the world changes, and the sandbox records what the plugin sent.
      HttpRouter.add("POST", "/items", () =>
        Effect.gen(function* () {
          const { title } = yield* HttpServerRequest.schemaBodyJson(
            Schema.Struct({ title: Schema.String }),
          )
          const now = yield* SubscriptionRef.updateAndGet(held, (was) => ({
            items: [...was.items, { id: String(was.items.length + 1), title }],
          }))
          const item = now.items[now.items.length - 1] ?? { id: "", title }
          yield* writes.record({
            kind: "item.create",
            entity: { kind: "relay.item", id: item.id },
            body: { title },
          })
          return HttpServerResponse.jsonUnsafe(item, { status: 201 })
        }).pipe(Effect.catch(() => Effect.succeed(HttpServerResponse.empty({ status: 400 })))),
      ),
      HttpRouter.add("GET", "/items", () =>
        Effect.map(SubscriptionRef.get(held), (now) => HttpServerResponse.jsonUnsafe(now.items)),
      ),
      HttpRouter.add("GET", "/health", () => Effect.succeed(HttpServerResponse.text("up"))),
    )
  }),
)

export default defineSandboxPlugin(Relay, {
  remote: { routes },
  seed: (seed) =>
    seed.remoteUrl === null ? Effect.void : seed.settings.save({ address: seed.remoteUrl }),
  cues: [
    defineCue({
      name: "writes-taken",
      description: "Asks the fake store for the key the sandbox keeps the fake writes under",
      run: () =>
        Effect.gen(function* () {
          yield* (yield* FakeStore).ref("writes", Schema.Unknown, () => null)
        }),
    }),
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
