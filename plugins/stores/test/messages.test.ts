import { copyIssues } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import catalogs, { StoresMessages } from "../src/messages.ts"

describe("the sentences of Stores", () => {
  it("follow the copy rules, and are given to the web", () => {
    assert.deepStrictEqual(copyIssues(StoresMessages), [])
    assert.include(catalogs, StoresMessages)
  })
})
