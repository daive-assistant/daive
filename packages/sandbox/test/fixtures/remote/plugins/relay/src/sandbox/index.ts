import {
  defineCue,
  defineSandboxPlugin,
  FakePush,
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

/** The token its connections are opened with. */
export const TOKEN = "relay-token"

/** The world gets an item: its id. */
const added = (title: string) =>
  Effect.gen(function* () {
    const { items } = yield* SubscriptionRef.updateAndGet(yield* world, (now) => ({
      items: [...now.items, { id: String(now.items.length + 1), title }],
    }))
    return String(items.length)
  })

/**
 * The fake service: its items, a new one, whether it is up, and its connections: the address of
 * one, with its ticket, for the token alone, and the connection itself.
 */
const routes = Layer.unwrap(
  Effect.gen(function* () {
    const held = yield* world
    const writes = yield* FakeWrites
    const push = yield* FakePush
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
      HttpRouter.add("POST", "/connections", (request) =>
        Effect.map(push.ticket, (ticket) =>
          request.headers.authorization === `Bearer ${TOKEN}`
            ? HttpServerResponse.jsonUnsafe({
                url: `ws://${request.headers.host}/socket?ticket=${ticket}`,
              })
            : HttpServerResponse.empty({ status: 401 }),
        ),
      ),
      HttpRouter.add(
        "GET",
        "/socket",
        push.accept({ hello: (connections) => ({ type: "hello", connections }) }),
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
          yield* added(title)
          yield* (yield* SandboxControl).refreshSources("relay")
        }),
    }),
    defineCue({
      name: "item-pushed",
      description: "The service gets a new item, and says so on a connection (`told: false`: not)",
      args: Schema.Struct({ title: Schema.String, told: Schema.optionalKey(Schema.Boolean) }),
      run: ({ title, told }) =>
        Effect.gen(function* () {
          const item = yield* added(title)
          if (told === false) return
          yield* (yield* FakePush).push({ type: "changed", ack: `e${item}`, item })
        }),
    }),
    defineCue({
      name: "connection-cut",
      description: "The connection of the plugin is cut, the service still up",
      run: () =>
        Effect.gen(function* () {
          yield* (yield* FakePush).drop
        }),
    }),
    defineCue({
      name: "come-back",
      description: "The service asks the plugin to come back on another connection",
      run: () =>
        Effect.gen(function* () {
          yield* (yield* FakePush).push({ type: "bye" })
        }),
    }),
  ],
})
