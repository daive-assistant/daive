import { assert, describe, it } from "@effect/vitest"
import { defineMessages } from "./Catalog.ts"
import { copyIssues, sentenceIssues } from "./copy.ts"
import type { Formatters } from "./Formatters.ts"
import { Platform, Sessions } from "./testCatalogs.ts"

describe("copyIssues", () => {
  it("finds nothing in catalogs that follow the rules", () => {
    assert.deepStrictEqual(copyIssues(Sessions), [])
    assert.deepStrictEqual(copyIssues(Platform), [])
  })

  it("finds ellipses, exclamation marks, em dashes and typewriter quotes", () => {
    const Bad = defineMessages("bad", {
      en: {
        loading: "Loading...",
        cheer: "Great!",
        dash: "Open \u2014 closed",
        quoted: 'The output "x" is missing',
        fine: "It is 2:02 PM",
        plural: (p: { n: number }, f: Formatters) =>
          f.plural(p.n, { one: "One error!", other: `${p.n} errors` }),
      },
    })
    const found = copyIssues(Bad).map((issue) => `${issue.language} ${issue.key} ${issue.rule}`)
    assert.deepStrictEqual(found, [
      "en bad.loading ellipsis",
      "en bad.cheer exclamationMark",
      "en bad.dash emDash",
      "en bad.quoted straightQuotes",
      "en bad.plural exclamationMark",
    ])
  })

  it("lets a merge request reference keep its exclamation mark", () => {
    assert.deepStrictEqual(sentenceIssues("Merged team/api!42.", "en"), [])
  })

  it("finds typewriter quotes", () => {
    assert.deepStrictEqual(sentenceIssues('The output "x" is missing.', "en"), ["straightQuotes"])
    assert.deepStrictEqual(sentenceIssues("The output \u201cx\u201d is missing.", "en"), [])
  })
})
