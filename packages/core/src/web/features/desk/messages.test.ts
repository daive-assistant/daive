import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "vitest"
import { DeskWebMessages } from "./messages.ts"

describe("the desk's catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(DeskWebMessages)).toEqual([])
  })
})
