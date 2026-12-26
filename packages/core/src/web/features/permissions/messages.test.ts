import { copyIssues } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { PermissionsWebMessages } from "./messages.ts"

describe("the catalog of the permissions", () => {
  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(PermissionsWebMessages), [])
  })
})
