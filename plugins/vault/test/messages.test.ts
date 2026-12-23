import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "@effect/vitest"
import { VaultMessages } from "../src/messages.ts"

describe("the bridges' catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(VaultMessages)).toEqual([])
  })
})
