import { copyIssues } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { VariablesWebMessages } from "./messages.ts"

describe("the catalog of the variables", () => {
  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(VariablesWebMessages), [])
  })
})
