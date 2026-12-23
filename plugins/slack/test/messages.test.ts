import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "@effect/vitest"
import { SlackMessages } from "../src/messages.ts"

describe("the Slack catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(SlackMessages)).toEqual([])
  })
})
