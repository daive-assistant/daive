import { copyIssues } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { EventsWebMessages } from "./messages.ts"

describe("the catalog of the events", () => {
  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(EventsWebMessages), [])
  })
})
