import { assert, describe, it } from "@effect/vitest"
import { Effect, Stream } from "effect"
import { RpcClientError } from "effect/rpc"
import { Socket } from "effect/socket"
import { SessionEntry, UserMessage } from "../contracts/index.ts"
import { foldedConversation } from "./sessionEntries.ts"

const entry = (seq: number) =>
  new SessionEntry({ seq, at: seq, event: new UserMessage({ text: `m${seq}` }) })

const lost = new RpcClientError.RpcClientError({
  reason: new Socket.SocketCloseError({ code: 1006 }),
})

describe("foldedConversation", () => {
  it.live("keeps what is shown while the connection is lost, until the replay comes", () =>
    Effect.gen(function* () {
      let subscriptions = 0
      // The first subscription gives two entries, then the connection drops; the second replays
      // them with a third.
      const watch = Stream.suspend(() =>
        subscriptions++ === 0
          ? Stream.concat(Stream.make(entry(1), entry(2)), Stream.fail(lost))
          : Stream.make(entry(1), entry(2), entry(3)),
      )
      const shown = yield* foldedConversation(watch).pipe(
        Stream.map((entries) => entries.map((one) => one.seq)),
        Stream.runCollect,
      )
      assert.deepStrictEqual(shown, [[], [1, 2], [1, 2, 3]])
    }),
  )

  it.live("shows an empty conversation at once on the first subscription", () =>
    Effect.gen(function* () {
      const shown = yield* foldedConversation(Stream.empty).pipe(Stream.runCollect)
      assert.deepStrictEqual(shown, [[]])
    }),
  )
})
