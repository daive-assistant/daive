import { describe, expect, it } from "@effect/vitest"
import { edit, enqueue, next, remove } from "../../../../src/server/sessions/domain/queue.ts"

const message = (id: string, text = id) => ({ id, text, at: 0 })

describe("the queue of a session", () => {
  it("gives its messages in the order they came", () => {
    const queue = enqueue(enqueue([], message("a")), message("b"))
    expect(next(queue)).toEqual({ message: message("a"), rest: [message("b")] })
    expect(next([])).toBeNull()
  })

  it("writes a message again, which goes to the end", () => {
    const queue = [message("a"), message("b"), message("c")]
    expect(edit(queue, "a", "A!", 5)).toEqual([
      message("b"),
      message("c"),
      { id: "a", text: "A!", at: 5 },
    ])
    // Sent meanwhile, or taken out from another tab.
    expect(edit(queue, "z", "x", 5)).toBeNull()
  })

  it("takes a message out", () => {
    expect(remove([message("a"), message("b")], "a")).toEqual([message("b")])
    expect(remove([message("a")], "z")).toBeNull()
  })
})
