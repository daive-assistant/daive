import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "@effect/vitest"
import { GitLabMessages } from "../src/messages.ts"

describe("the GitLab catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(GitLabMessages)).toEqual([])
  })
})
