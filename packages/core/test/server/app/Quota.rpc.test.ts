import { ME_GRANT, type QuotaView, type Session } from "@daive/sdk/contracts"
import { assert, describe, layer } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { coreClient, HeldSessions, TestApp } from "../../../src/testing/index.ts"
import { conversation, first } from "../../helpers.ts"
import { SESSION_FOLDER } from "../../sessionFolder.ts"

layer(TestApp(), { excludeTestServices: true })("quota over WebSocket", (it) => {
  describe("WatchQuota", () => {
    it.effect("sends the windows of my plan at once: the session's, the week's, a model's", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const [view] = yield* client.WatchQuota().pipe(Stream.take(1), Stream.runCollect)
        const windows = view?.windows ?? []
        assert.deepStrictEqual(
          windows.map((window) => [window.kind, window.model]),
          [
            ["session", null],
            ["week", null],
            ["model", "Fable"],
          ],
        )
        for (const window of windows) {
          assert.isAtLeast(window.utilization, 0)
          assert.isAtMost(window.utilization, 100)
        }
        assert.isNotNull(view?.readAt ?? null)
        // One reading: no pace to draw a line from.
        assert.isNull(view?.forecast ?? null)
      }),
    )

    it.effect("names who spent what Daive spent: a session I hold, by its title", () =>
      Effect.gen(function* () {
        const client = yield* coreClient
        const session = yield* (yield* HeldSessions).create({
          grant: ME_GRANT,
          cwd: SESSION_FOLDER,
          title: "auth refactor",
        })
        yield* client.SendToSession({ id: session.id, text: "hi" })
        yield* conversation(client.WatchSession({ id: session.id }))
        yield* first(client.WatchSessions(), (all: ReadonlyArray<Session>) =>
          all.some((one) => one.id === session.id && one.costUsd > 0),
        )
        // The spend is kept a moment after the session says its cost: a new watch reads it.
        let view: QuotaView | undefined
        for (let tries = 0; tries < 100 && (view?.spend.length ?? 0) === 0; tries++) {
          if (tries > 0) yield* Effect.sleep("20 millis")
          view = yield* first(client.WatchQuota())
        }
        if (view === undefined) return yield* Effect.die("No view of the quota.")
        assert.deepStrictEqual(view.spend, [
          {
            owner: { _tag: "Mine", session: session.id, title: "auth refactor" },
            count: 1,
            share: 1,
          },
        ])
        // Daive spent: the plan is not said to be used elsewhere.
        assert.isFalse(view.outside)
      }),
    )
  })
})
