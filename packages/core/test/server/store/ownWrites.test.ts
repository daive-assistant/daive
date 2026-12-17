import { assert, describe, it } from "@effect/vitest"
import {
  clearableBy,
  isMarked,
  type Marks,
  NO_MARKS,
  withoutMarks,
  writeBegun,
  writeEnded,
} from "../../../src/server/store/domain/ownWrites.ts"

const ids = (marks: Marks, startedAt: number) =>
  clearableBy(marks, startedAt).map((mark) => `${mark.kind}:${mark.id}`)

describe("own writes", () => {
  it("marks a row from the start of its write, numbers and texts alike", () => {
    const marks = writeBegun(NO_MARKS, "merge_request", 7)
    assert.isTrue(isMarked(marks, "merge_request", 7))
    assert.isTrue(isMarked(marks, "merge_request", "7"))
    assert.isFalse(isMarked(marks, "pipeline", 7))
    assert.isFalse(isMarked(NO_MARKS, "merge_request", 7))
  })

  it("lets a read clear a mark only when it started after the write ended", () => {
    const writing = writeBegun(NO_MARKS, "merge_request", "a")
    // Under way: no read clears it.
    assert.deepStrictEqual(ids(writing, 100), [])
    const ended = writeEnded(writing, "merge_request", "a", 5)
    // A read that started before or as the write ended was in flight during it.
    assert.deepStrictEqual(ids(ended, 4), [])
    assert.deepStrictEqual(ids(ended, 5), [])
    assert.deepStrictEqual(ids(ended, 6), ["merge_request:a"])
    const cleared = withoutMarks(ended, clearableBy(ended, 6))
    assert.isFalse(isMarked(cleared, "merge_request", "a"))
  })

  it("keeps a row marked while any of its writes is under way, until the last one ended", () => {
    const two = writeBegun(writeBegun(NO_MARKS, "merge_request", "a"), "merge_request", "a")
    const one = writeEnded(two, "merge_request", "a", 3)
    assert.deepStrictEqual(ids(one, 10), [])
    const none = writeEnded(one, "merge_request", "a", 8)
    assert.deepStrictEqual(ids(none, 7), [])
    assert.deepStrictEqual(ids(none, 9), ["merge_request:a"])
    // A later write's end never moves the mark back.
    const again = writeEnded(writeBegun(none, "merge_request", "a"), "merge_request", "a", 2)
    assert.deepStrictEqual(clearableBy(again, 9), [
      { kind: "merge_request", id: "a", writing: 0, endedAt: 8 },
    ])
  })

  it("leaves the other rows and the marks it was given as they were", () => {
    const marks = writeEnded(
      writeBegun(writeBegun(NO_MARKS, "merge_request", "a"), "merge_request", "b"),
      "merge_request",
      "a",
      1,
    )
    const cleared = withoutMarks(marks, clearableBy(marks, 2))
    assert.isFalse(isMarked(cleared, "merge_request", "a"))
    assert.isTrue(isMarked(cleared, "merge_request", "b"))
    assert.isTrue(isMarked(marks, "merge_request", "a"))
    // The end of a write nobody began changes nothing.
    assert.strictEqual(writeEnded(NO_MARKS, "merge_request", "z", 4), NO_MARKS)
    assert.strictEqual(withoutMarks(marks, []), marks)
  })
})
