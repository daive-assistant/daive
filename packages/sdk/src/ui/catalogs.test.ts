import { describe, expect, it } from "vitest"
import { copyIssues } from "../i18n/index.ts"
import { componentsCatalogs } from "./catalogs.ts"

describe("components catalogs", () => {
  it("follow the copy rules", () => {
    expect(componentsCatalogs.flatMap(copyIssues)).toEqual([])
  })
})
