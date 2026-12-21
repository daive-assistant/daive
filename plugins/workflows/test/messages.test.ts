import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "@effect/vitest"
import { WorkflowsMessages } from "../src/messages.ts"

describe("the workflows catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(WorkflowsMessages)).toEqual([])
  })
})
