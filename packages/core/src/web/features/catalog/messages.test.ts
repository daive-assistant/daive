import { copyIssues } from "@daive/sdk/i18n"
import { describe, expect, it } from "vitest"
import { CatalogWebMessages } from "./messages.ts"

describe("the catalog's catalog", () => {
  it("follows the copy rules", () => {
    expect(copyIssues(CatalogWebMessages)).toEqual([])
  })
})
