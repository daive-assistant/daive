import { assert, describe, it } from "@effect/vitest"
import { foldTitle, joinRanks, meant, wordsOf, wordsQuery } from "./words.ts"

describe("the words a thing is found by", () => {
  it("are its title, its texts and its fields, never what Daive keeps of it", () => {
    assert.strictEqual(
      wordsOf({
        title: "Retries",
        text: "Twice",
        tags: ["pay"],
        cost: "high",
        count: 3,
        url: "https://a",
        daive_source: "session:1",
      }),
      "Retries\nTwice\npay\nhigh",
    )
  })

  it("are asked for without any operator of the full text", () => {
    assert.strictEqual(wordsQuery('Pay AND (x:y* OR "é")'), "pay^2 pay* and^2 and* x y or é")
    assert.isNull(wordsQuery(' "-+&&()*'))
    assert.isNull(wordsQuery(""))
  })

  it("are asked for side by side when one is a number: a reference is no other one", () => {
    assert.strictEqual(wordsQuery("ENG-44 l'export"), '"eng 44" l export^2 export*')
    assert.strictEqual(wordsQuery("retry 3"), "retry^2 retry* 3")
  })

  it("say the same title whatever its case, its accents and its punctuation", () => {
    assert.strictEqual(foldTitle("  L’Été,  à Paris ! "), foldTitle("l ete a paris"))
    assert.notStrictEqual(foldTitle("Payment"), foldTitle("Payments"))
  })
})

describe("the answers of a search", () => {
  it("leave aside what has nothing to do with it", () => {
    const hits = (...scores: ReadonlyArray<number>) =>
      scores.map((score, at) => ({ id: `${at}`, score }))
    assert.strictEqual(meant(hits(0.8, 0.65, 0.5)).length, 2)
    assert.strictEqual(meant(hits(0.3, 0.2)).length, 0)
    assert.strictEqual(meant([]).length, 0)
  })

  it("put first what both the words and the meaning find", () => {
    const list = (...ids: ReadonlyArray<string>) => ids.map((id) => ({ id, score: 1 }))
    assert.deepStrictEqual(joinRanks([list("a", "b"), list("b", "c")]), ["b", "a", "c"])
  })
})
