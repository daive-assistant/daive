import { copyIssues } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { NotificationsWebMessages } from "./messages.ts"

describe("the notifications' catalog", () => {
  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(NotificationsWebMessages), [])
  })
})
