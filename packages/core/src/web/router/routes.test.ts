import { literal } from "@daive/sdk/i18n"
import { type PluginPage, pluginRoute } from "@daive/sdk/web"
import { assert, describe, it } from "@effect/vitest"
import type { LoadedPlugin } from "../plugins/loaded.ts"
import { pluginPageFor, routeFor } from "./match.ts"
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
  web: { pages },
})

describe("the core routes", () => {
  it("cover the home and the plugins page", () => {
    assert.strictEqual(routeFor(coreRoutes, "/")?.route.pattern, "/")
    assert.strictEqual(routeFor(coreRoutes, "/plugins")?.route.pattern, "/plugins")
    assert.strictEqual(routeFor(coreRoutes, "/plugins?x=1")?.route.pattern, "/plugins")
  })

  it("leave plugin pages and unknown routes to the router", () => {
    assert.isNull(routeFor(coreRoutes, pluginRoute("acme")))
    assert.isNull(routeFor(coreRoutes, "/nowhere"))
  })

  it("are declared once each", () => {
    const patterns = coreRoutes.map(({ pattern }) => pattern)
    assert.strictEqual(new Set(patterns).size, patterns.length)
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
