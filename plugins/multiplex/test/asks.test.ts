import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { askingOf, enterOf, keptFocusOf } from "../src/web/model/asks.ts"
import { askToRun, sessionOf } from "./sessions.ts"

const Pending = Schema.Array(Schema.String.check(Schema.isMaxLength(20))).check(
  Schema.isMaxLength(4),
)

describe("what a tile asks me", () => {
  it.prop(
    "shows its own session's oldest request, else its face's, else none",
    [Pending, Pending, Schema.Boolean],
    ([own, face, hasFace]) => {
      const mine = sessionOf("own", { pending: own.map(askToRun) })
      const child = hasFace ? sessionOf("face", { pending: face.map(askToRun) }) : null
      const asking = askingOf(mine, child)
      const expected =
        own.length > 0
          ? { session: "own", request: `ask-${own[0]}` }
          : hasFace && face.length > 0
            ? { session: "face", request: `ask-${face[0]}` }
            : null
      assert.deepStrictEqual(
        asking === null ? null : { session: asking.session.id, request: asking.request.id },
        expected,
      )
    },
  )

  it("asks nothing without a session", () => {
    assert.isNull(askingOf(null, null))
  })

  it("says what Enter does: allow a simple request, answer another, else stay and write", () => {
    assert.strictEqual(enterOf("simple"), "allow")
    assert.strictEqual(enterOf("read"), "answer")
    assert.strictEqual(enterOf(null), "write")
  })

  it.prop(
    "keeps the focus on the card only when Enter came and something is still asked",
    [Schema.Boolean, Schema.Boolean],
    ([enter, asked]) => {
      assert.strictEqual(keptFocusOf(enter, asked) === "request", enter && asked)
    },
  )
})
