import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "@effect/vitest"
import { LinearMessages } from "../src/messages.ts"

describe("the Linear catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(LinearMessages)).toEqual([])
  })
})
