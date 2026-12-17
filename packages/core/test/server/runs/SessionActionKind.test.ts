import { assert, describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { defaultFirstMessage } from "../../../src/server/runs/application/SessionActionKind.ts"

const names = Effect.succeed(new Map([["tracker.item", "Item"]]))

describe("the first message of a session launched on targets", () => {
  it.effect("names each target by what a model calls its kind and its reference", () =>
    Effect.gen(function* () {
      const one = yield* defaultFirstMessage(
        { target: [{ kind: "tracker.item", id: "12", label: "T-12" }] },
        names,
      )
      assert.strictEqual(one, "Work on Item T-12.")
      const two = yield* defaultFirstMessage(
        {
          target: [
            { kind: "tracker.item", id: "12", label: "T-12" },
            { kind: "other.kind", id: "3", label: "X-3" },
          ],
        },
        names,
      )
      assert.strictEqual(two, "Work on Item T-12, other.kind X-3.")
    }),
  )

  it.effect("is none on a workspace or a worktree: the session waits", () =>
    Effect.gen(function* () {
      const none = yield* defaultFirstMessage(
        {
          target: [{ kind: "workspace", id: "w", label: "api" }],
          worktree: [{ kind: "worktree", id: "t", label: "api/fix" }],
        },
        names,
      )
      assert.isNull(none)
      assert.isNull(yield* defaultFirstMessage({}, names))
    }),
  )
})
