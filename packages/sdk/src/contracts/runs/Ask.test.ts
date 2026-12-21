import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { literal } from "../values/Text.ts"
import { type AskForm, checkAnswer, WaitAnswer } from "./Ask.ts"
import { isWaitForMe, Wait } from "./Run.ts"

const form: AskForm = {
  title: literal("Over budget"),
  show: { value: "Spent **$4**", trust: "own" },
  fields: [
    { name: "budget", type: "number", label: literal("Budget") },
    { name: "note", type: "string", label: literal("Note"), required: false },
    { name: "mode", type: { choice: ["fast", "slow"] }, label: literal("Mode"), default: "fast" },
  ],
  choices: [
    { name: "raise", label: literal("Raise it") },
    { name: "stop", label: literal("Stop") },
  ],
}

const roundTrip = <S extends Schema.Codec<unknown, unknown>>(schema: S, value: S["Type"]) =>
  Schema.decodeUnknownSync(schema)(
    JSON.parse(JSON.stringify(Schema.encodeSync(schema)(value))),
  ) as S["Type"]

describe("checkAnswer", () => {
  it("keeps an answer that fits, each field's default filled in", () => {
    assert.deepStrictEqual(checkAnswer(form, { choice: "raise", values: { budget: 10 } }), {
      _tag: "Answer",
      answer: { choice: "raise", values: { budget: 10, note: null, mode: "fast" } },
    })
  })

  it("refuses a choice the form does not offer, a field it does not have, a value of the wrong type, a required one empty", () => {
    const checked = checkAnswer(form, {
      choice: "later",
      values: { budget: "ten", other: 1, mode: "medium" },
    })
    assert.strictEqual(checked._tag, "Issues")
    const issues = checked._tag === "Issues" ? checked.issues : []
    assert.deepStrictEqual(
      issues.map((it) => [it.at, it.code]),
      [
        ["choice", "core.run.ask.unknownChoice"],
        ["other", "core.run.ask.unknownField"],
        ["budget", "core.value.notNumber"],
        ["mode", "core.value.notChoice"],
      ],
    )
    const empty = checkAnswer(form, { choice: "stop", values: { budget: null } })
    assert.deepStrictEqual(empty._tag === "Issues" ? empty.issues.map((it) => it.code) : [], [
      "core.value.fieldMissing",
    ])
  })

  it("takes any choice from a form that offers none", () => {
    const open = { ...form, fields: [], choices: [] }
    assert.strictEqual(checkAnswer(open, { choice: "", values: {} })._tag, "Answer")
  })
})

describe("the Ask wait and its answer", () => {
  it("carry a question and its answer through JSON", () => {
    const wait: Wait = { _tag: "Ask", id: "ask:budget", since: 1, form, answer: null }
    assert.deepStrictEqual(roundTrip(Wait, wait), wait)
    const answered: Wait = { ...wait, answer: { choice: "raise", values: { budget: 10 } } }
    assert.deepStrictEqual(roundTrip(Wait, answered), answered)
    const answer: WaitAnswer = { _tag: "Ask", choice: "raise", values: { budget: 10 } }
    assert.deepStrictEqual(roundTrip(WaitAnswer, answer), answer)
    const yes: WaitAnswer = { _tag: "Confirm", allow: true }
    assert.deepStrictEqual(roundTrip(WaitAnswer, yes), yes)
  })

  it("asks me something until I answered it", () => {
    const wait: Wait = { _tag: "Ask", id: "ask:q", since: 1, form, answer: null }
    assert.isTrue(isWaitForMe(wait))
    assert.isFalse(isWaitForMe({ ...wait, answer: { choice: "stop", values: {} } }))
  })
})
