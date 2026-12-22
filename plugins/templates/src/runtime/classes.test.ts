import { assert, describe, it } from "@effect/vitest"
import { wordsOf } from "./classes.ts"

describe("wordsOf", () => {
  it("gives each word that may be a class, once", () => {
    const words = wordsOf(
      `<p className="flex gap-2 -mt-1 md:p-2"><b className={'flex [&>p]:m-0'} /></p>`,
    )
    assert.includeMembers([...words], ["flex", "gap-2", "-mt-1", "md:p-2", "[&>p]:m-0"])
    assert.strictEqual(words.filter((one) => one === "flex").length, 1)
  })

  it("leaves out a text longer than any class", () => {
    assert.deepStrictEqual(wordsOf(`"${"a".repeat(201)}"`), [])
  })
})
