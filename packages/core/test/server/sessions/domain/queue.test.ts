import { describe, expect, it } from "@effect/vitest"
import { edit, enqueue, move, next, remove } from "../../../../src/server/sessions/domain/queue.ts"

const message = (id: string, text = id) => ({ id, text, at: 0 })
const ids = (queue: ReadonlyArray<{ readonly id: string }> | null) =>
  queue === null ? null : queue.map((one) => one.id)

describe("the queue of a session", () => {
  it("gives its messages in the order they came", () => {
    const queue = enqueue(enqueue([], message("a")), message("b"))
    expect(next(queue)).toEqual({ message: message("a"), rest: [message("b")] })
    expect(next([])).toBeNull()
  })

  it("writes a message again at its place, keeping when it was queued", () => {
    const queue = [message("a"), message("b"), message("c")]
    expect(edit(queue, "a", "A!")).toEqual([
      { id: "a", text: "A!", at: 0 },
      message("b"),
      message("c"),
    ])
    // Sent meanwhile, or taken out from another tab.
    expect(edit(queue, "z", "x")).toBeNull()
  })

  it("takes a message out", () => {
    expect(remove([message("a"), message("b")], "a")).toEqual([message("b")])
    expect(remove([message("a")], "z")).toBeNull()
  })

  it("moves a message to the top, the end, or beside another", () => {
    const queue = [message("a"), message("b"), message("c")]
    expect(ids(move(queue, "c", { _tag: "First" }))).toEqual(["c", "a", "b"])
    expect(ids(move(queue, "a", { _tag: "Last" }))).toEqual(["b", "c", "a"])
    expect(ids(move(queue, "a", { _tag: "After", run: "b" }))).toEqual(["b", "a", "c"])
    expect(ids(move(queue, "c", { _tag: "Before", run: "b" }))).toEqual(["a", "c", "b"])
    // Either one no longer queued: nothing moves.
    expect(move(queue, "z", { _tag: "First" })).toBeNull()
    expect(move(queue, "a", { _tag: "After", run: "z" })).toBeNull()
    expect(move(queue, "a", { _tag: "After", run: "a" })).toBeNull()
  })
})
