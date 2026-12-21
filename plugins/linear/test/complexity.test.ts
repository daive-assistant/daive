import { describe, expect, it } from "@effect/vitest"
import { ALL_QUERIES, copyIssuesQuery, ISSUE_FIELDS } from "../src/server/domain/queries.ts"
import { WRITE_MUTATIONS } from "../src/server/domain/writes.ts"
import { complexityOf, QUERY_BUDGET, QUERY_POINTS_AT_MOST } from "../src/shared/complexity.ts"

describe("the points of the plugin's queries", () => {
  it.each(ALL_QUERIES.map((query) => [query.operation, query] as const))(
    "%s stays under 8,000",
    (_, query) => {
      expect(complexityOf(query.query, query.variables)).toBeLessThanOrEqual(QUERY_BUDGET)
    },
  )

  it("counts a page of 50 whole issues near Linear's 5,900", () => {
    const points = complexityOf(copyIssuesQuery({}, null).query)
    expect(points).toBeGreaterThan(5_000)
    expect(points).toBeLessThan(6_500)
  })

  it("would refuse a page of 100: more than Linear allows one query", () => {
    const query = `query CopyIssues { issues(first: 100) { nodes { ${ISSUE_FIELDS} } } }`
    expect(complexityOf(query)).toBeGreaterThan(QUERY_POINTS_AT_MOST)
  })

  it("reads a page size from the variables, and 50 when none is said", () => {
    const query = "query Q($first: Int) { issues(first: $first) { nodes { id } } }"
    expect(complexityOf(query, { first: 10 })).toBe(11)
    expect(complexityOf("query Q { issues { nodes { id } } }")).toBe(55)
  })

  it.each(Object.entries(WRITE_MUTATIONS))("the mutation %s reads, and costs little", (_, one) => {
    expect(complexityOf(one.query)).toBeLessThan(10)
  })
})
