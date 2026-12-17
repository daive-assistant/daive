import { assert, describe, it } from "@effect/vitest"
import { type BufferState, diskOf, initialBuffer, isDirty, reduceBuffer } from "./buffer.ts"
import { emptyFile } from "./draft.ts"

const disk = (digest: string, code: string, description = "Says hello.") =>
  diskOf({
    name: "greet",
    file: { ...emptyFile(), description },
    code,
    digest,
  })

const edit = (state: BufferState, code: string) =>
  reduceBuffer(state, { _tag: "Edit", update: (draft) => ({ ...draft, code }) })

describe("diskOf", () => {
  it("reads the name, the definition and the program as a draft", () => {
    const read = disk("d1", "export default 1\n")
    assert.strictEqual(read.digest, "d1")
    assert.strictEqual(read.draft.name, "greet")
    assert.strictEqual(read.draft.file.description, "Says hello.")
    assert.strictEqual(read.draft.code, "export default 1\n")
  })
})

describe("reduceBuffer", () => {
  it("follows the folder while I have no change of mine", () => {
    const state = reduceBuffer(initialBuffer(disk("d1", "a")), {
      _tag: "Disk",
      disk: disk("d2", "b"),
    })
    assert.strictEqual(state.buffer.code, "b")
    assert.strictEqual(state.base.digest, "d2")
    assert.isNull(state.conflict)
  })

  it("keeps its base when the digest did not change", () => {
    const mine = edit(initialBuffer(disk("d1", "a")), "mine")
    const state = reduceBuffer(mine, { _tag: "Disk", disk: disk("d1", "a") })
    assert.strictEqual(state.buffer.code, "mine")
    assert.isNull(state.conflict)
    assert.isTrue(isDirty(state))
  })

  it("asks when the folder changes under my changes, and keeps mine or takes theirs", () => {
    const mine = edit(initialBuffer(disk("d1", "a")), "mine")
    const conflicted = reduceBuffer(mine, { _tag: "Disk", disk: disk("d2", "theirs") })
    assert.strictEqual(conflicted.conflict?.draft.code, "theirs")
    assert.strictEqual(conflicted.buffer.code, "mine")

    const taken = reduceBuffer(conflicted, { _tag: "TakeTheirs" })
    assert.strictEqual(taken.buffer.code, "theirs")
    assert.isFalse(isDirty(taken))

    const kept = reduceBuffer(conflicted, { _tag: "KeepMine" })
    assert.strictEqual(kept.buffer.code, "mine")
    assert.strictEqual(kept.base.digest, "d2")
    assert.isTrue(isDirty(kept))
    assert.isNull(kept.conflict)
  })

  it("sees its own write come back without a conflict", () => {
    const mine = edit(initialBuffer(disk("d1", "a")), "mine")
    const wrote = reduceBuffer(mine, { _tag: "Wrote", digest: "d2", draft: mine.buffer })
    assert.isFalse(isDirty(wrote))
    const back = reduceBuffer(wrote, { _tag: "Disk", disk: disk("d2", "mine") })
    assert.isNull(back.conflict)
    assert.strictEqual(back.buffer.code, "mine")
  })

  it("sees its own write come back before its answer, while I kept typing", () => {
    const sent = edit(initialBuffer(disk("d1", "a")), "mine")
    const typing = edit(sent, "mine, more")
    const early = reduceBuffer(typing, { _tag: "Disk", disk: disk("d2", "mine") })
    assert.isNotNull(early.conflict)
    const wrote = reduceBuffer(early, { _tag: "Wrote", digest: "d2", draft: sent.buffer })
    assert.isNull(wrote.conflict)
    assert.strictEqual(wrote.buffer.code, "mine, more")
    assert.isTrue(isDirty(wrote))
  })

  it("takes a version that says what I hold as its base, without asking", () => {
    const mine = edit(initialBuffer(disk("d1", "a")), "same")
    const state = reduceBuffer(mine, { _tag: "Disk", disk: disk("d3", "same") })
    assert.isNull(state.conflict)
    assert.strictEqual(state.base.digest, "d3")
    assert.isFalse(isDirty(state))
  })

  it("ignores taking theirs or keeping mine when nothing conflicts", () => {
    const state = edit(initialBuffer(disk("d1", "a")), "mine")
    assert.strictEqual(reduceBuffer(state, { _tag: "TakeTheirs" }), state)
    assert.strictEqual(reduceBuffer(state, { _tag: "KeepMine" }), state)
  })

  it("discards my changes", () => {
    const state = reduceBuffer(edit(initialBuffer(disk("d1", "a")), "b"), { _tag: "Discard" })
    assert.strictEqual(state.buffer.code, "a")
  })
})
