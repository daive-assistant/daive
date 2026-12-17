import { assert, describe, it } from "@effect/vitest"
import { firstMatch, isAppRoute, joinSubRoute, queryRecordOf, subRouteOf } from "./routing.ts"

describe("isAppRoute", () => {
  it("takes an absolute route, with its query", () => {
    assert.isTrue(isAppRoute("/"))
    assert.isTrue(isAppRoute("/sessions/abc"))
    assert.isTrue(isAppRoute("/p/gitlab/merge-requests?q=fix&stage=review"))
    assert.isTrue(isAppRoute("/items/a%20b"))
  })

  it("refuses what could lead outside the app or nowhere", () => {
    for (const bad of [
      "",
      "sessions",
      "//evil.example",
      "https://evil.example",
      "javascript:alert(1)",
      "/a b",
      "/a\\b",
      "/a\nb",
      "/p/../settings",
      "/./x",
      `/${"a".repeat(2000)}`,
      "/sessions/%E0%A4%A",
      "/p/acme/100%",
      "/p/acme/%zz?x=1",
    ]) {
      assert.isFalse(isAppRoute(bad), bad)
    }
  })
})

describe("a sub-route", () => {
  it("is what follows the base, with its query", () => {
    assert.deepStrictEqual(subRouteOf("/p/pages/board", "/p/pages/board"), {
      path: "/",
      query: "",
    })
    assert.deepStrictEqual(subRouteOf("/p/pages/board", "/p/pages/board/mr/42?x=1"), {
      path: "/mr/42",
      query: "x=1",
    })
    assert.deepStrictEqual(subRouteOf("/p/pages/board", "/p/pages/board/?y=2"), {
      path: "/",
      query: "y=2",
    })
  })

  it("is none outside the base, even one that starts the same", () => {
    assert.isNull(subRouteOf("/p/pages/board", "/p/pages/boards"))
    assert.isNull(subRouteOf("/p/pages/board", "/sessions"))
  })

  it("joins back under its base, and refuses what is not a route", () => {
    assert.strictEqual(joinSubRoute("/p/pages/board", "/"), "/p/pages/board")
    assert.strictEqual(joinSubRoute("/p/pages/board", "/mr/42?x=1"), "/p/pages/board/mr/42?x=1")
    assert.strictEqual(joinSubRoute("/p/pages/board", "/?x=1"), "/p/pages/board?x=1")
    assert.strictEqual(joinSubRoute("/p/pages/board", "/mr/"), "/p/pages/board/mr")
    assert.isNull(joinSubRoute("/p/pages/board", "mr/42"))
    assert.isNull(joinSubRoute("/p/pages/board", "/../../settings"))
    assert.isNull(joinSubRoute("/p/pages/board", "//evil.example"))
  })

  it("reads its query as a record, each key's first value", () => {
    assert.deepStrictEqual(queryRecordOf("a=1&b=two&a=3"), { a: "1", b: "two" })
    assert.deepStrictEqual(queryRecordOf(""), {})
  })

  it("matches the first declared pattern", () => {
    const routes = [{ path: "/" }, { path: "/mr/:iid" }, { path: "/files/*" }]
    assert.deepStrictEqual(firstMatch(routes, "/mr/42")?.params, { iid: "42" })
    assert.deepStrictEqual(firstMatch(routes, "/files/a/b")?.params, { "*": "a/b" })
    assert.isNull(firstMatch(routes, "/other"))
  })
})
