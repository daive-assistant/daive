import { assert, describe, it } from "@effect/vitest"
import { decodeSegment, matchPath, pluginPageOf, pluginRoute, queryOf, routeOf } from "./router.tsx"

describe("matchPath", () => {
  it("reads the parameters of a route", () => {
    assert.deepStrictEqual(matchPath("/sessions/:id", "/sessions/abc"), { id: "abc" })
    assert.deepStrictEqual(matchPath("/", "/"), {})
    assert.deepStrictEqual(matchPath("/items/:id", "/items/a%20b"), { id: "a b" })
  })

  it("refuses another route", () => {
    assert.isNull(matchPath("/sessions/:id", "/sessions"))
    assert.isNull(matchPath("/sessions/:id", "/sessions/abc/more"))
    assert.isNull(matchPath("/sessions", "/plugins"))
  })

  it("gives the rest of a path to a last star", () => {
    assert.deepStrictEqual(matchPath("/p/:plugin/*", "/p/acme"), { plugin: "acme", "*": "" })
    assert.deepStrictEqual(matchPath("/p/:plugin/*", "/p/acme/items/3"), {
      plugin: "acme",
      "*": "items/3",
    })
  })

  it("ignores the query", () => {
    assert.deepStrictEqual(matchPath("/sessions", "/sessions?state=open"), {})
  })

  it("matches nothing where a segment holds a malformed escape, without throwing", () => {
    assert.isNull(decodeSegment("%E0%A4%A"))
    assert.isNull(decodeSegment("%zz"))
    assert.strictEqual(decodeSegment("a%20b"), "a b")
    assert.isNull(matchPath("/sessions/:id", "/sessions/%E0%A4%A"))
    assert.isNull(matchPath("/sessions/:id", "/sessions/100%"))
    assert.isNull(matchPath("/p/:plugin/*", "/p/acme/items/%zz"))
    assert.deepStrictEqual(matchPath("/sessions", "/sessions?q=%zz"), {})
  })
})

describe("the page of a plugin", () => {
  it("gives the plugin's id decoded and the rest as written, to be decoded once", () => {
    assert.deepStrictEqual(pluginPageOf("/p/acme"), { plugin: "acme", rest: "/" })
    assert.deepStrictEqual(pluginPageOf("/p/acme/items/3?x=1"), {
      plugin: "acme",
      rest: "/items/3",
    })
    assert.deepStrictEqual(pluginPageOf("/p/acme/items/a%2520b"), {
      plugin: "acme",
      rest: "/items/a%2520b",
    })
    // Decoded once: `%2520` is the text `%20`, not a space.
    const page = pluginPageOf("/p/acme/items/a%2520b")
    assert.deepStrictEqual(matchPath("/items/:id", page?.rest ?? ""), { id: "a%20b" })
    // `%25` alone is a `%` once decoded: a second decode would have thrown.
    assert.deepStrictEqual(
      matchPath("/items/:id", pluginPageOf("/p/acme/items/100%25")?.rest ?? ""),
      {
        id: "100%",
      },
    )
  })

  it("is none for a route of the core or one that does not decode", () => {
    assert.isNull(pluginPageOf("/sessions/abc"))
    assert.isNull(pluginPageOf("/p/acme/items/%E0"))
    assert.isNull(pluginPageOf("/p/%zz"))
  })
})

describe("the query of a route", () => {
  it("splits the route from its query", () => {
    assert.strictEqual(routeOf("/sessions?state=open"), "/sessions")
    assert.strictEqual(routeOf("/sessions"), "/sessions")
    assert.strictEqual(queryOf("/sessions?state=open&q=a%20b").get("q"), "a b")
    assert.strictEqual(queryOf("/sessions").toString(), "")
  })
})

describe("the names a plugin goes by", () => {
  it("puts a plugin's pages under its own id", () => {
    assert.strictEqual(pluginRoute("acme"), "/p/acme")
    assert.strictEqual(pluginRoute("acme", "/items/3"), "/p/acme/items/3")
  })
})
