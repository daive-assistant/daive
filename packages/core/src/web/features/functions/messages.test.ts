import { copyIssues } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { FunctionsWebMessages } from "./messages.ts"

describe("the catalog of the functions", () => {
  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(FunctionsWebMessages), [])
  })
})
