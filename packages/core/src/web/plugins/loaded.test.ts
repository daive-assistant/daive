import type { NavCategory } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { activePlugins, inNamespace, type ListedPlugin, pluginsViewOf } from "./loaded.ts"

const listed = (
  id: string,
  state: ListedPlugin["state"],
  options: { readonly web?: boolean; readonly name?: string; readonly category?: NavCategory } = {},
): ListedPlugin => ({
  manifest: {
    id,
    name: options.name ?? id,
    ...(options.category === undefined ? {} : { category: options.category }),
  },
  state,
  web: options.web ?? true,
})

describe("the plugins the shell mounts", () => {
  it("are those that run, and no other", () => {
    const ids = activePlugins([
      listed("alpha", "active"),
      listed("beta", "failed"),
      listed("gamma", "off"),
    ]).map(({ manifest }) => manifest.id)
    assert.deepStrictEqual(ids, ["alpha"])
  })

  it("keep each plugin's catalogs in its own namespace", () => {
    assert.isTrue(inNamespace("alpha", "alpha"))
    assert.isTrue(inNamespace("alpha", "alpha.items"))
    assert.isFalse(inNamespace("alpha", "alphabet"))
    assert.isFalse(inNamespace("alpha", "core.shell"))
  })
})

describe("the view of the plugins' web sides", () => {
  const web = { id: "any" }
  const active = [
    listed("zeta", "active", { name: "Zeta", category: "tooling" }),
    listed("alpha", "active", { name: "Alpha" }),
    listed("beta", "active"),
    listed("quiet", "active", { web: false }),
  ]

  it("lists the loaded ones by name, each in its manifest's category or the fallback", () => {
    const view = pluginsViewOf(
      active,
      new Map([
        ["zeta", web],
        ["alpha", web],
      ]),
      new Set(),
    )
    assert.deepStrictEqual(
      view.loaded.map(({ id, category }) => [id, category]),
      [
        ["alpha", "work"],
        ["zeta", "tooling"],
      ],
    )
  })

  it("waits for a web side not loaded yet, never for a plugin without one", () => {
    const view = pluginsViewOf(active, new Map([["zeta", web]]), new Set())
    assert.deepStrictEqual([...view.pending].toSorted(), ["alpha", "beta"])
  })

  it("stops waiting for a web side that failed, and shows nothing of it", () => {
    const view = pluginsViewOf(active, new Map([["beta", web]]), new Set(["beta", "gone"]))
    assert.deepStrictEqual([...view.broken], ["beta"])
    assert.deepStrictEqual([...view.pending].toSorted(), ["alpha", "zeta"])
    assert.deepStrictEqual(view.loaded, [])
  })
})
