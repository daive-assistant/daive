import { assert, describe, it } from "@effect/vitest"
import type { DataSourceStatus } from "../contracts/index.ts"
import { sourceStatusesOf } from "./sources.ts"

const status = (owner: string, source: string, key: string) =>
  ({ id: `${owner}.${source}:${key}`, owner, source, key }) as unknown as DataSourceStatus

describe("sourceStatusesOf", () => {
  it("keeps the instances of one source of one plugin", () => {
    const all = [
      status("incidents", "open", "all"),
      status("incidents", "resolved", "all"),
      status("gitlab", "open", "all"),
      status("incidents", "open", "other"),
    ]
    assert.deepStrictEqual(
      sourceStatusesOf(all, "incidents", "open").map((one) => one.id),
      ["incidents.open:all", "incidents.open:other"],
    )
    assert.deepStrictEqual(sourceStatusesOf(all, "tracker", "open"), [])
  })
})
