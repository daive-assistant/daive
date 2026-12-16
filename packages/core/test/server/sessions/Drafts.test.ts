import type { SessionDraft } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { Effect, Fiber, Stream } from "effect"
import { TestClock } from "effect/testing"
import { DRAFT_EVERY_MS, makeDraftCell } from "../../../src/server/sessions/application/Drafts.ts"

const draft = (text: string): SessionDraft => ({ block: "text", text, at: 0 })

describe("the drafts of a session", () => {
  it.effect("show at most one draft every 100 ms, the latest, and none is lost at the end", () =>
    Effect.gen(function* () {
      const cell = yield* makeDraftCell(yield* Effect.scope)
      const seen: Array<string | null> = []
      const reader = yield* Effect.forkChild(
        Stream.runForEach(cell.changes, (one) => Effect.sync(() => seen.push(one?.text ?? null))),
      )
      yield* Effect.yieldNow
      // Six drafts at once: the first shows, the latest shows 100 ms later.
      for (const text of ["a", "ab", "abc", "abcd", "abcde", "abcdef"]) {
        yield* cell.offer(draft(text))
      }
      yield* Effect.yieldNow
      assert.deepStrictEqual(seen, [null, "a"])
      yield* TestClock.adjust(DRAFT_EVERY_MS - 1)
      assert.deepStrictEqual(seen, [null, "a"])
      yield* TestClock.adjust(1)
      assert.deepStrictEqual(seen, [null, "a", "abcdef"])

      // The block lands: `null` at once, and what was due is dropped.
      yield* cell.offer(draft("x"))
      yield* cell.offer(null)
      yield* TestClock.adjust(DRAFT_EVERY_MS * 2)
      assert.deepStrictEqual(seen, [null, "a", "abcdef", null])

      // Long after: the next draft shows at once.
      yield* cell.offer(draft("next"))
      yield* Effect.yieldNow
      assert.deepStrictEqual(seen.at(-1), "next")
      yield* Fiber.interrupt(reader)
    }).pipe(Effect.scoped),
  )
})
