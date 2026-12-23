import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "@effect/vitest"
import { NotionMessages } from "../src/messages.ts"

describe("the Notion catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(NotionMessages)).toEqual([])
  })
})
