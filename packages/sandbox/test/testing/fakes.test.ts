import { assert, describe, it } from "@effect/vitest"
import { Effect, Schema, SubscriptionRef } from "effect"
import { serveFake } from "../../src/testing/index.ts"
import relay from "../fixtures/remote/plugins/relay/src/sandbox/index.ts"

const World = Schema.Struct({
  items: Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String })),
})

describe("serveFake", () => {
  it.live("serves an entry's fake remote, with its requests, its writes and its world", () =>
    Effect.gen(function* () {
      const fake = yield* serveFake(relay)
      assert.match(fake.url, /^http:\/\/127\.0\.0\.1:\d+$/)

      const read = yield* Effect.promise(() =>
        fetch(`${fake.url}/items`, { headers: { authorization: "Bearer made-up" } }),
      )
      assert.deepStrictEqual(yield* Effect.promise(() => read.json()), [
        { id: "1", title: "First" },
      ])

      const posted = yield* Effect.promise(() =>
        fetch(`${fake.url}/items`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: "Second" }),
        }),
      )
      assert.strictEqual(posted.status, 201)

      assert.deepStrictEqual(
        fake.requests.map((one) => [one.method, one.url]),
        [
          ["GET", "/items"],
          ["POST", "/items"],
        ],
      )
      assert.strictEqual(fake.requests[0]?.headers.authorization, "Bearer made-up")
      assert.deepStrictEqual(
        fake.writes.map(({ plugin, kind, entity, body }) => ({ plugin, kind, entity, body })),
        [
          {
            plugin: "relay",
            kind: "item.create",
            entity: { kind: "relay.item", id: "2" },
            body: { title: "Second" },
          },
        ],
      )

      // The world its routes hold, moved by the test, is what it answers next.
      const world = yield* fake.store.ref("world", World, () => ({ items: [] }))
      assert.strictEqual((yield* SubscriptionRef.get(world)).items.length, 2)
      yield* SubscriptionRef.set(world, { items: [] })
      const after = yield* Effect.promise(() => fetch(`${fake.url}/items`))
      assert.deepStrictEqual(yield* Effect.promise(() => after.json()), [])
    }).pipe(Effect.scoped),
  )

  it.effect("keeps the sandbox's own key and a key that is not a short name out of reach", () =>
    Effect.gen(function* () {
      const fake = yield* serveFake(relay)
      const writes = yield* fake.store.ref("writes", Schema.Unknown, () => null).pipe(Effect.exit)
      assert.isTrue(writes._tag === "Failure")
      const odd = yield* fake.store.ref("../world", Schema.Unknown, () => null).pipe(Effect.exit)
      assert.isTrue(odd._tag === "Failure")
    }).pipe(Effect.scoped),
  )
})
