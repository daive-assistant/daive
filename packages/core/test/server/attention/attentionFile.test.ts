import { assert, describe, it } from "@effect/vitest"
import {
  ATTENTION_FILE_MAX,
  EMPTY_ATTENTION_FILE,
  HIDDEN_KEPT_MS,
  hiddenOf,
  nextSnoozeOf,
  snoozesOf,
  withHidden,
  withSnooze,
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

describe("a snooze in attention.json", () => {
  it("is kept by id, moved by a new one, and gone when brought back or over", () => {
    const once = withSnooze(EMPTY_ATTENTION_FILE, "a", 100, 10)
    const moved = withSnooze(withSnooze(once, "b", 50, 20), "a", 200, 30)
    assert.deepStrictEqual(moved.snoozed, [
      { id: "b", until: 50, at: 20 },
      { id: "a", until: 200, at: 30 },
    ])
    assert.deepStrictEqual(
      [...snoozesOf(moved, 40)],
      [
        ["b", 50],
        ["a", 200],
      ],
    )
    assert.strictEqual(nextSnoozeOf(moved, 40), 50)
    assert.strictEqual(nextSnoozeOf(moved, 60), 200)
    assert.isNull(nextSnoozeOf(moved, 200))
    assert.deepStrictEqual(withSnooze(moved, "a", null, 40).snoozed, [
      { id: "b", until: 50, at: 20 },
    ])
    // A time that is not ahead is no snooze, and what is over goes at the write.
    assert.deepStrictEqual(withSnooze(moved, "a", 40, 40).snoozed, [{ id: "b", until: 50, at: 20 }])
    assert.deepStrictEqual(
      withSnooze(moved, "c", 300, 60).snoozed.map((entry) => entry.id),
      ["a", "c"],
    )
  })

  it("keeps at most 500, the oldest first out, and touches nothing hidden", () => {
    const hidden = withHidden(EMPTY_ATTENTION_FILE, ["h"], 1)
    const many = Array.from({ length: ATTENTION_FILE_MAX + 2 }, (_, at) => `line-${at}`)
    const file = many.reduce((kept, id, at) => withSnooze(kept, id, 10_000, at + 2), hidden)
    assert.lengthOf(file.snoozed, ATTENTION_FILE_MAX)
    assert.strictEqual(file.snoozed[0]?.id, "line-2")
    assert.deepStrictEqual([...hiddenOf(file)], ["h"])
  })
})
