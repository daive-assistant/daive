import { assert, describe, it } from "@effect/vitest"
import { referencesIn } from "./references.ts"

const found = (text: string) =>
  referencesIn(text, "acme/api", "https://github.com").map(({ text: shown, reference }) =>
    reference._tag === "Person"
      ? [shown, reference.url]
      : [shown, `${reference.ref.repository}#${reference.ref.number}`],
  )

describe("the references of a text", () => {
  it("are items of this repository or of another, and people", () => {
    assert.deepStrictEqual(found("See #12, (acme/web#3) and @ana-b."), [
      ["#12", "acme/api#12"],
      ["acme/web#3", "acme/web#3"],
      ["@ana-b", "https://github.com/ana-b"],
    ])
  })

  it("are none inside a word, an address, or without a number", () => {
    assert.deepStrictEqual(found("a@b.c x#1 #0 #12px #title src/a#b @acme/backend"), [])
  })
})
