import { assert, describe, it } from "@effect/vitest"
import { costOf } from "../src/server/domain/cost.ts"
import { budgetOf, HOLD_MS, holdOf, hourlyLimitOf, waitOf } from "../src/server/domain/limits.ts"
import {
  issueSearchOf,
  itemByReferenceQuery,
  itemQuery,
  pullRequestSearchOf,
  RESOLVE_THREAD,
  searchIssuesQuery,
  searchPullRequestsQuery,
  viewerQuery,
} from "../src/server/domain/queries.ts"
import { graphqlUrlOf, restRootOf } from "../src/server/domain/urls.ts"

describe("what a query costs", () => {
  it("follows GitHub's formula: a point for a hundred lists asked", () => {
    // GitHub's own example: 100 repositories, 50 pull requests each, 60 labels each: 5,101 lists.
    const cost = costOf({
      operation: "Example",
      query: `query Example($many: Int!) { viewer { login repositories(first: $many) { edges { node { id
        issues(first: 50) { edges { node { id labels(first: 60) { edges { node { id } } } } } } } } } } }`,
      variables: { many: 100 },
    })
    assert.deepStrictEqual(cost, { points: 51, nodes: 100 + 5000 + 300_000 })
    assert.strictEqual(
      costOf({
        operation: "A",
        query:
          "query A { ...F } fragment F on Q { a(first: 100) { nodes { b(last: 100) { id } } } }",
      }).points,
      1,
    )
  })

  it("stays at 10 points and 100,000 nodes at most, for every query the plugin sends", () => {
    const ref = { repository: "acme/api", number: 42 }
    const queries = [
      viewerQuery,
      searchPullRequestsQuery(pullRequestSearchOf("author:@me"), null),
      searchIssuesQuery(issueSearchOf("assignee:@me"), null, false),
      searchIssuesQuery(issueSearchOf("assignee:@me"), null, true),
      itemQuery("PR_1", false),
      itemQuery("PR_1", true),
      itemByReferenceQuery(ref, false),
      itemByReferenceQuery(ref, true),
      { operation: "ResolveReviewThread", query: RESOLVE_THREAD, variables: { threadId: "T" } },
    ]
    for (const query of queries) {
      const { points, nodes } = costOf(query)
      assert.isAtMost(points, 10, query.operation)
      assert.isAtMost(nodes, 100_000, query.operation)
    }
  })
})

describe("the hourly limit", () => {
  const NOW = 1_000_000
  const headers = (remaining: number, resource = "graphql") => ({
    "x-ratelimit-resource": resource,
    "x-ratelimit-remaining": String(remaining),
    "x-ratelimit-limit": "5000",
    "x-ratelimit-reset": "2000",
  })

  it("holds the copy under a fifth of it, and what I ask under a twentieth", () => {
    const waits = (remaining: number) => {
      const budget = budgetOf(headers(remaining))
      return [waitOf(budget, "copy", NOW), waitOf(budget, "me", NOW)]
    }
    assert.deepStrictEqual(waits(1000), [null, null])
    assert.deepStrictEqual(waits(999), [2_000_000, null])
    assert.deepStrictEqual(waits(249), [2_000_000, 2_000_000])
    // A new hour, or a server without a limit: nothing waits.
    assert.isNull(waitOf(budgetOf(headers(0)), "copy", 2_000_000))
    assert.isNull(waitOf(budgetOf({}), "copy", NOW))
    // REST has a count of its own.
    assert.isNull(budgetOf(headers(0, "core")))
    assert.deepStrictEqual(hourlyLimitOf(budgetOf(headers(900)), NOW), {
      resetAt: 2_000_000,
      spent: false,
    })
    assert.isTrue(hourlyLimitOf(budgetOf(headers(0)), NOW)?.spent)
  })

  it("without a time to wait for, holds a minute, then twice as long, an hour at most", () => {
    assert.deepStrictEqual([0, 1, 2, 30].map(holdOf), [
      HOLD_MS,
      2 * HOLD_MS,
      4 * HOLD_MS,
      3_600_000,
    ])
  })
})

describe("where a server answers", () => {
  it("is a host of its own at GitHub's, and under /api on a server of ours", () => {
    const of = (url: string) => [restRootOf(url), graphqlUrlOf(url)]
    const hosted = ["https://api.github.com", "https://api.github.com/graphql"]
    assert.deepStrictEqual(of("https://github.com"), hosted)
    assert.deepStrictEqual(of("https://www.github.com/"), hosted)
    assert.deepStrictEqual(of("https://acme.ghe.com"), [
      "https://api.acme.ghe.com",
      "https://api.acme.ghe.com/graphql",
    ])
    assert.deepStrictEqual(of("https://git.acme.com/"), [
      "https://git.acme.com/api/v3",
      "https://git.acme.com/api/graphql",
    ])
    // Only GitHub's own name is GitHub's.
    assert.strictEqual(restRootOf("https://notgithub.com"), "https://notgithub.com/api/v3")
  })
})
