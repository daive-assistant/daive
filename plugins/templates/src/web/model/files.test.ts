import { assert, describe, it } from "@effect/vitest"
import {
  conflictsOf,
  type Files,
  type FilesEvent,
  NO_FILES,
  pathsOf,
  pendingOf,
  reduceFiles,
  textOf,
} from "./files.ts"

const after = (...events: ReadonlyArray<FilesEvent>): Files => events.reduce(reduceFiles, NO_FILES)
const disk = (content: string): FilesEvent => ({
  _tag: "Disk",
  files: [{ path: "src/a.ts", content }],
})
const typed = (content: string): FilesEvent => ({ _tag: "Typed", path: "src/a.ts", content })
const wrote = (content: string): FilesEvent => ({ _tag: "Wrote", path: "src/a.ts", content })

describe("reduceFiles", () => {
  it("shows what I typed until the disk holds it", () => {
    const now = after(disk("1"), typed("12"))
    assert.strictEqual(textOf(now, "src/a.ts"), "12")
    assert.deepStrictEqual(pendingOf(now), [{ path: "src/a.ts", content: "12", base: "1" }])
    assert.deepStrictEqual(pendingOf(after(disk("1"), typed("12"), wrote("12"))), [])
    assert.deepStrictEqual(pendingOf(after(disk("1"), typed("12"), typed("1"))), [])
  })

  it("keeps what I type while a write leaves, over what it wrote", () => {
    const now = after(disk("1"), typed("12"), typed("123"), wrote("12"), disk("12"))
    assert.deepStrictEqual(pendingOf(now), [{ path: "src/a.ts", content: "123", base: "12" }])
    assert.deepStrictEqual(conflictsOf(now), [])
  })

  it("holds mine when the disk moved, until I choose", () => {
    const now = after(disk("1"), typed("mine"), disk("theirs"))
    assert.deepStrictEqual(conflictsOf(now), ["src/a.ts"])
    assert.deepStrictEqual(pendingOf(now), [])
    const theirs = reduceFiles(now, { _tag: "TakeTheirs", path: "src/a.ts" })
    assert.strictEqual(textOf(theirs, "src/a.ts"), "theirs")
    const mine = reduceFiles(now, { _tag: "KeepMine", path: "src/a.ts" })
    assert.deepStrictEqual(pendingOf(mine), [{ path: "src/a.ts", content: "mine", base: "theirs" }])
  })
})

describe("pathsOf", () => {
  it("puts the view first, then the code, the samples and the description", () => {
    const files = ["template.json", "fixtures/a.json", "src/b.ts", "src/index.tsx"]
    assert.deepStrictEqual(
      pathsOf(after({ _tag: "Disk", files: files.map((path) => ({ path, content: "" })) })),
      ["src/index.tsx", "src/b.ts", "fixtures/a.json", "template.json"],
    )
  })
})
