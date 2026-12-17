import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "@effect/vitest"
import { ScriptMessages } from "../src/messages.ts"

describe("the scripts catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(ScriptMessages)).toEqual([])
  })
})
