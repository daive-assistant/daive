import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "vitest"
import { SpacesWebMessages } from "./messages.ts"

describe("the catalog of the Focus mode", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(SpacesWebMessages)).toEqual([])
  })
})
