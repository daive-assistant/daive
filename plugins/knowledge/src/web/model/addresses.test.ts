import { describe, expect, it } from "@effect/vitest"
import { browserOf, NO_QUERY, THINGS_CODEC, thingRoute, thingsRoute } from "./addresses.ts"

describe("the addresses of the pages", () => {
  it("keeps the id of a thing of my tools in one piece", () => {
    expect(thingRoute("gitlab.merge_request:team/api!42")).toBe(
      "/p/knowledge/t/gitlab.merge_request%3Ateam%2Fapi!42",
    )
  })

  it("says what the list shows, and reads it back", () => {
    const query = { words: "billed twice", type: "Pitfall", only: "misfits" } as const
    const text = THINGS_CODEC.encode(query)
    expect(THINGS_CODEC.decode(new URLSearchParams(text))).toEqual(query)
    expect(THINGS_CODEC.encode(NO_QUERY)).toBe("")
    expect(THINGS_CODEC.decode(new URLSearchParams("only=anything&type="))).toEqual(NO_QUERY)
    expect(thingsRoute({ type: "Pitfall" })).toBe("/p/knowledge/things?type=Pitfall")
  })

  it("leads to Neo4j Browser on the web only", () => {
    expect(browserOf("http://localhost:7474")).toBe("http://localhost:7474/browser/")
    expect(browserOf("javascript:alert(1)")).toBeNull()
    expect(browserOf("")).toBeNull()
  })
})
