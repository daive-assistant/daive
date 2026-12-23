import type { DaiveEvent } from "@daive/sdk/contracts"
import type { Journal } from "@daive/sdk/server"
import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { makeTold } from "../src/server/application/told.ts"

/** The events of a channel, `count` of them, as the core keeps them; how often they were read. */
const journalOf = (count: number) => {
  const read: Array<string> = []
  const event = (channel: string, n: number) =>
    ({
      key: `${channel}:${1_766_484_000 + n}.000100`,
      data: { thread: `${channel}:1766484000.000100`, mine: n % 2 === 0 },
    }) as unknown as DaiveEvent
  const of: Journal["Service"]["of"] = ({ id }, options) =>
    Effect.sync(() => {
      read.push(id)
      const all = Array.from({ length: count }, (_, n) => event(id, count - n))
      return all.slice(0, options?.limit ?? 100)
    })
  return { read, of }
}

describe("what the events kept of a channel I follow", () => {
  it.effect("is read once, then again only once a message of the channel is recorded", () =>
    Effect.gen(function* () {
      const journal = journalOf(3)
      const told = makeTold(journal)
      const first = yield* told.of("C0INCIDENTS")
      for (let n = 0; n < 50; n++) yield* told.of("C0INCIDENTS")
      yield* told.of("C0BACKEND")
      assert.deepStrictEqual(journal.read, ["C0INCIDENTS", "C0BACKEND"])
      assert.strictEqual(yield* told.of("C0INCIDENTS"), first)
      yield* told.recorded("C0INCIDENTS")
      yield* told.of("C0INCIDENTS")
      yield* told.of("C0BACKEND")
      assert.deepStrictEqual(journal.read, ["C0INCIDENTS", "C0BACKEND", "C0INCIDENTS"])
    }),
  )

  it.effect("holds more messages than a page of events does", () =>
    Effect.gen(function* () {
      const told = yield* makeTold(journalOf(2_000)).of("C0INCIDENTS")
      assert.lengthOf(told, 2_000)
    }),
  )
})
