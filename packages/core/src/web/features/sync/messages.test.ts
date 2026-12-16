import { copyIssues } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { SyncWebMessages } from "./messages.ts"

describe("the sync status' catalog", () => {
  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(SyncWebMessages), [])
  })
})
