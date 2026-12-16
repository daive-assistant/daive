import { describe, expect, it } from "vitest"
import { copyIssues } from "../i18n/index.ts"
import { sdkWebCatalogs } from "./messages.ts"

describe("the web SDK's catalogs", () => {
  it("follow the copy rules", () => {
    expect(sdkWebCatalogs.flatMap(copyIssues)).toEqual([])
  })

  it("are in the core's namespace, which no plugin may take", () => {
    expect(sdkWebCatalogs.every((catalog) => catalog.namespace.startsWith("core."))).toBe(true)
  })
})
