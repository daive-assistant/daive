import { copyIssues } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { SecretsWebMessages } from "./messages.ts"

describe("the catalog of the secrets", () => {
  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(SecretsWebMessages), [])
  })
})
