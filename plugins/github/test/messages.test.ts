import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "@effect/vitest"
import { GitHubMessages } from "../src/messages.ts"

describe("the GitHub catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(GitHubMessages)).toEqual([])
  })
})
