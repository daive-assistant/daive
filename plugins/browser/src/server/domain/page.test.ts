import { assert, describe, it } from "@effect/vitest"
import { changesOf, type Page } from "./page.ts"

const page = (url: string, text: string): Page => ({
  url,
  title: "",
  text,
  dialog: null,
  refs: new Map(),
})

describe("what a gesture changed", () => {
  it("is the lines gone and the lines come", () => {
    assert.strictEqual(changesOf(page("u", "a\nb\nb"), page("u", "a\nb\nc")), "gone: b\nnew: c")
    assert.strictEqual(changesOf(page("u", "a"), page("u", "a")), "Nothing changed on the page.")
  })

  it("is the whole text of another page", () => {
    assert.strictEqual(changesOf(page("u", "a"), page("v", "b\nc")), "b\nc")
  })
})
