import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "vitest"
import { WorkspacesWebMessages } from "./messages.ts"

describe("the workspaces' catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(WorkspacesWebMessages)).toEqual([])
  })
})
