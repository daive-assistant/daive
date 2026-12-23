import { PluginSettings, remoteErrorOfStatus } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { NotionMessages as M } from "../../messages.ts"
import type { NotionApi, NotionConnection, TokenOwner } from "../adapters/rest.ts"
import { connectionTokenError, probe, sayFailure } from "./settings.ts"

describe("sayFailure", () => {
  it("says that a connection's token is not mine, and leaves any other failure to the core", () => {
    assert.deepStrictEqual(sayFailure(connectionTokenError()), M.text("state.connectionToken"))
    assert.isNull(sayFailure(remoteErrorOfStatus(401)))
  })
})

describe("the check of the connection", () => {
  const check = (owner: TokenOwner, allowWrites = false) =>
    probe({ me: () => Effect.succeed(owner) } as unknown as NotionApi)(
      {} as unknown as NotionConnection,
    ).pipe(
      Effect.provide(
        Layer.mock(PluginSettings, {
          read: (() =>
            Effect.succeed({ allowWrites })) as unknown as PluginSettings["Service"]["read"],
        }),
      ),
    )
  const me: TokenOwner = {
    _tag: "Me",
    account: { user: { id: "u", name: "Ana" }, workspace: { id: "w", name: "Acme" } },
  }

  it.effect("says who I am, where, and whether Claude may propose changes", () =>
    Effect.gen(function* () {
      const who = { user: "Ana", workspace: "Acme" }
      const reads = yield* check(me)
      assert.isTrue(reads.readOnly)
      assert.deepStrictEqual(reads.summary, M.text("check.reads", who))
      const writes = yield* check(me, true)
      assert.isFalse(writes.readOnly)
      assert.deepStrictEqual(writes.summary, M.text("check.writes", who))
    }),
  )

  it.effect("refuses a connection's token, which is not me", () =>
    Effect.gen(function* () {
      const refused = yield* Effect.flip(check({ _tag: "Connection" }))
      assert.deepStrictEqual(refused, connectionTokenError())
    }),
  )
})
