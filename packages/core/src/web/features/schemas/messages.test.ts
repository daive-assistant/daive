import { copyIssues } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { SchemasWebMessages } from "./messages.ts"

describe("the catalog of the schemas", () => {
  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(SchemasWebMessages), [])
  })
})
