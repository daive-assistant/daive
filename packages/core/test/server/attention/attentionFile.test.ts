import { assert, describe, it } from "@effect/vitest"
import {
  ATTENTION_FILE_MAX,
  EMPTY_ATTENTION_FILE,
  HIDDEN_KEPT_MS,
  hiddenOf,
  withHidden,
} from "../../../src/server/attention/domain/attentionFile.ts"

describe("attention.json", () => {
  it("hides each id once, keeping when it was first hidden", () => {
    const once = withHidden(EMPTY_ATTENTION_FILE, ["a", "a"], 10)
    const twice = withHidden(once, ["a", "b"], 20)
    assert.deepStrictEqual(twice.hidden, [
      { id: "a", at: 10 },
      { id: "b", at: 20 },
    ])
    assert.deepStrictEqual([...hiddenOf(twice)], ["a", "b"])
  })

  it("forgets a hidden line after 30 days, and a snooze come back, at the next write", () => {
    const file = {
      ...EMPTY_ATTENTION_FILE,
      snoozed: [
        { id: "back", until: 50, at: 1 },
        { id: "asleep", until: HIDDEN_KEPT_MS * 2, at: 2 },
      ],
      hidden: [{ id: "old", at: 0 }],
    }
    const now = HIDDEN_KEPT_MS + 1
    const written = withHidden(file, ["new"], now)
    assert.deepStrictEqual(
      written.hidden.map((entry) => entry.id),
      ["new"],
    )
    assert.deepStrictEqual(
      written.snoozed.map((entry) => entry.id),
      ["asleep"],
    )
  })

  it("keeps at most 500 hidden lines, the oldest first out", () => {
    const many = Array.from({ length: ATTENTION_FILE_MAX + 2 }, (_, at) => `line-${at}`)
    const file = many.reduce((kept, id, at) => withHidden(kept, [id], at), EMPTY_ATTENTION_FILE)
    assert.lengthOf(file.hidden, ATTENTION_FILE_MAX)
    assert.strictEqual(file.hidden[0]?.id, "line-2")
  })
})
