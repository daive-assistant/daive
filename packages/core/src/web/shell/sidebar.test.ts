import type { NavCategory } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/i18n"
import { type NavigationEntry, pluginRoute } from "@daive/sdk/web"
import { assert, describe, it } from "@effect/vitest"
import type { LoadedPlugin } from "../plugins/loaded.ts"
import {
  type CoreNavEntry,
  isCurrent,
  type SidebarEntry,
  shownCategories,
  sidebarSections,
} from "./sidebar.ts"

const Icon = () => null

const core = (path: string, place: CoreNavEntry["place"], order: number): CoreNavEntry => ({
  label: literal(path),
  icon: Icon,
  path,
  place,
  order,
})

const plugin = (
  id: string,
  category: NavCategory,
  navigation: ReadonlyArray<Partial<NavigationEntry>>,
): LoadedPlugin => ({
  id,
  name: id,
  category,
  web: { navigation: navigation.map((entry) => ({ label: literal(id), icon: Icon, ...entry })) },
})

const paths = (entries: ReadonlyArray<SidebarEntry>) => entries.map(({ path }) => path)

describe("the sidebar", () => {
  const sections = sidebarSections(
    [core("/plugins", "bottom", 10), core("/", "top", 10), core("/runs", "claude", 40)],
    [
      plugin("beta", "claude", [{ order: 30 }]),
      plugin("alpha", "claude", [{ order: 20 }]),
      plugin("gamma", "work", [{ category: "claude", order: 40 }]),
      plugin("acme", "work", [{}, { path: "/board", category: "tooling" }]),
    ],
  )

  it("keeps the core's top and foot out of any category", () => {
    assert.deepStrictEqual(paths(sections.top), ["/"])
    assert.deepStrictEqual(paths(sections.bottom), ["/plugins"])
  })

  it("orders a category by order across the core and the plugins, the core first on a tie", () => {
    assert.deepStrictEqual(paths(sections.claude), [
      pluginRoute("alpha"),
      pluginRoute("beta"),
      "/runs",
      pluginRoute("gamma"),
    ])
  })

  it("puts a plugin's entry in its plugin's category, unless the entry names another", () => {
    assert.deepStrictEqual(paths(sections.work), [pluginRoute("acme")])
    assert.deepStrictEqual(paths(sections.tooling), [pluginRoute("acme", "/board")])
    assert.strictEqual(sections.tooling[0]?.plugin, "acme")
  })

  it("keeps a plugin out of the core's places, and never loses an entry to a wrong category", () => {
    const placed = sidebarSections(
      [],
      [
        plugin("delta", "work", [
          { path: "/a", category: "top" as NavCategory },
          { path: "/b", category: "bottom" as NavCategory },
          { path: "/c", category: "nowhere" as NavCategory },
        ]),
      ],
    )
    assert.deepStrictEqual(placed.top, [])
    assert.deepStrictEqual(placed.bottom, [])
    assert.deepStrictEqual(
      paths(placed.work),
      ["/a", "/b", "/c"].map((at) => pluginRoute("delta", at)),
    )
  })

  it("shows only the categories that have entries, in their order", () => {
    assert.deepStrictEqual(shownCategories(sections), ["claude", "work", "tooling"])
    assert.deepStrictEqual(shownCategories(sidebarSections([], [])), [])
  })

  it("marks an entry current on its route and below, the home on its own only", () => {
    assert.isTrue(isCurrent(pluginRoute("acme"), pluginRoute("acme", "/items/42")))
    assert.isFalse(isCurrent(pluginRoute("acme"), pluginRoute("acmex")))
    assert.isTrue(isCurrent("/", "/"))
    assert.isFalse(isCurrent("/", "/plugins"))
  })
})
