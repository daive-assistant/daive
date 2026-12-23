import { variableRoute } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import { type LoadedPlugin, type PluginPage, pluginRoute } from "@daive/sdk/web"
import { assert, describe, it } from "@effect/vitest"
import { pluginFrameOf, pluginPageFor, routeFor } from "./match.ts"
import { coreRoutes } from "./routes.ts"

const page = (path: string): PluginPage => ({
  path,
  component: () => null,
  title: literal(path),
})

const plugin = (id: string, pages: ReadonlyArray<PluginPage>): LoadedPlugin => ({
  id,
  name: id,
  category: "work",
  web: { id, pages },
})

describe("the core routes", () => {
  it("cover the home and the plugins page", () => {
    assert.strictEqual(routeFor(coreRoutes, "/")?.route.pattern, "/")
    assert.strictEqual(routeFor(coreRoutes, "/plugins")?.route.pattern, "/plugins")
    assert.strictEqual(routeFor(coreRoutes, "/plugins?x=1")?.route.pattern, "/plugins")
  })

  it("cover the runs, a run, the automations, a new one before one of mine, and their settings tab", () => {
    assert.strictEqual(routeFor(coreRoutes, "/runs")?.route.pattern, "/runs")
    assert.deepStrictEqual(routeFor(coreRoutes, "/runs/r1")?.params, { id: "r1" })
    assert.strictEqual(routeFor(coreRoutes, "/automations")?.route.pattern, "/automations")
    assert.strictEqual(routeFor(coreRoutes, "/automations/new")?.route.pattern, "/automations/new")
    assert.strictEqual(routeFor(coreRoutes, "/automations/a1")?.route.pattern, "/automations/:id")
    assert.isDefined(routeFor(coreRoutes, "/settings/automations")?.route.settingsTab)
  })

  it("give the schemas a page, and a new one the page of its draft", () => {
    assert.strictEqual(routeFor(coreRoutes, "/schemas")?.route.pattern, "/schemas")
    assert.isUndefined(routeFor(coreRoutes, "/schemas")?.route.settingsTab)
    const fresh = routeFor(coreRoutes, "/schemas/new")
    const draft = routeFor(coreRoutes, "/schemas/drafts/d1")
    assert.isDefined(fresh?.route.frame)
    assert.strictEqual(fresh?.route.frame, draft?.route.frame)
    assert.deepStrictEqual(routeFor(coreRoutes, "/schemas/mine/finding")?.params, {
      name: "finding",
    })
  })

  it("give the variables a page, and one each, one named new included", () => {
    assert.strictEqual(routeFor(coreRoutes, "/variables")?.route.pattern, "/variables")
    assert.isUndefined(routeFor(coreRoutes, "/variables")?.route.settingsTab)
    assert.isDefined(routeFor(coreRoutes, "/variables/new"))
    assert.deepStrictEqual(routeFor(coreRoutes, variableRoute("backendDevs"))?.params, {
      name: "backendDevs",
    })
  })

  it("know the old addresses of the schemas and the variables, in Settings", () => {
    for (const old of ["/settings/schemas", "/settings/schemas/mine/a", "/settings/variables/v/b"])
      assert.isDefined(routeFor(coreRoutes, old), old)
  })

  it("give the functions of the plugins a tab of Settings", () => {
    assert.isDefined(routeFor(coreRoutes, "/settings/functions")?.route.settingsTab)
  })

  it("leave plugin pages and unknown routes to the router", () => {
    assert.isNull(routeFor(coreRoutes, pluginRoute("acme")))
    assert.isNull(routeFor(coreRoutes, "/nowhere"))
  })

  it("keep a run's page mounted between its run and its review", () => {
    const run = routeFor(coreRoutes, "/runs/r1")
    const review = routeFor(coreRoutes, "/runs/r1/review")
    assert.deepStrictEqual(review?.params, { id: "r1" })
    assert.strictEqual(review?.route.pattern, "/runs/:id/review")
    assert.isDefined(run?.route.frame)
    assert.strictEqual(run?.route.frame, review?.route.frame)
    assert.strictEqual(run?.route.page, review?.route.page)
  })

  it("are declared once each", () => {
    const patterns = coreRoutes.map(({ pattern }) => pattern)
    assert.strictEqual(new Set(patterns).size, patterns.length)
  })

  it("keep a page mounted across the routes of one frame, and give each its parameters", () => {
    const Page = coreRoutes[0]?.page
    if (Page === undefined) throw new Error("no core route")
    const title = literal("Item")
    const routes = [
      { pattern: "/items/:id", page: Page, title, frame: "/items/:id" },
      { pattern: "/items/:id/changes", page: Page, title, frame: "/items/:id" },
      { pattern: "/files/*", page: Page, title },
    ]
    const item = routeFor(routes, "/items/42")
    const changes = routeFor(routes, "/items/42/changes")
    assert.deepStrictEqual(item?.params, { id: "42" })
    assert.strictEqual(item?.route.frame, changes?.route.frame)
    assert.notStrictEqual(item?.route.pattern, changes?.route.pattern)
    assert.deepStrictEqual(routeFor(routes, "/files/a/b")?.params, { "*": "a/b" })
  })
})

describe("a plugin's page", () => {
  const plugins = [
    plugin("acme", [page("/"), page("/items/:id"), page("/files/*")]),
    plugin("other", [page("/")]),
  ]

  it("is the first of the plugin's pages that matches, with its parameters", () => {
    assert.strictEqual(pluginPageFor(plugins, "acme", "/")?.page.path, "/")
    assert.deepStrictEqual(pluginPageFor(plugins, "acme", "/items/a%20b")?.params, { id: "a b" })
    assert.deepStrictEqual(pluginPageFor(plugins, "acme", "/files/a/b")?.params, { "*": "a/b" })
  })

  it("is none for a path it does not declare, or a plugin not loaded", () => {
    assert.isNull(pluginPageFor(plugins, "acme", "/nowhere"))
    assert.isNull(pluginPageFor(plugins, "missing", "/"))
    assert.isNull(pluginPageFor([plugin("bare", [])], "bare", "/"))
  })
})

describe("what keeps a plugin's page mounted", () => {
  it("is its own path, or the frame it shares, never another plugin's", () => {
    const draft = { ...page("/d/:id"), frame: "draft" }
    assert.strictEqual(
      pluginFrameOf("acme", { ...page("/new"), frame: "draft" }),
      pluginFrameOf("acme", draft),
    )
    assert.notStrictEqual(pluginFrameOf("acme", draft), pluginFrameOf("other", draft))
    assert.notStrictEqual(pluginFrameOf("acme", draft), pluginFrameOf("acme", page("/d/:id")))
    assert.notStrictEqual(pluginFrameOf("acme", page("draft")), pluginFrameOf("acme", draft))
  })
})
