import { assert, describe, it } from "@effect/vitest"
import { redrawnIn } from "./redraws.ts"

describe("finished nodes redrawn", () => {
  it("counts an element of a conversation taken out and put back with the same text", () => {
    assert.strictEqual(
      redrawnIn([
        {
          inLog: true,
          removed: ["First paragraph", "Second"],
          added: ["First paragraph", "Second, longer"],
        },
      ]),
      1,
    )
  })

  it("leaves out what grew, what is new, empty texts and what is not a conversation", () => {
    assert.strictEqual(redrawnIn([{ inLog: true, removed: [], added: ["New"] }]), 0)
    assert.strictEqual(redrawnIn([{ inLog: true, removed: ["", " "], added: ["", " "] }]), 0)
    assert.strictEqual(redrawnIn([{ inLog: false, removed: ["Menu"], added: ["Menu"] }]), 0)
  })

  it("matches each text put back once, across the batch", () => {
    assert.strictEqual(
      redrawnIn([
        { inLog: true, removed: ["Same", "Same"], added: [] },
        { inLog: true, removed: [], added: ["Same", "Same", "Same"] },
      ]),
      2,
    )
  })
})
