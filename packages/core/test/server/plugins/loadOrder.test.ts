import { assert, describe, it } from "@effect/vitest"
import { loadOrder, type Needs } from "../../../src/server/plugins/index.ts"
import { keyOf } from "../../helpers.ts"

const plugins = (needs: Record<string, ReadonlyArray<string>>) =>
  new Map(Object.entries(needs).map(([id, dependencies]) => [id, { dependencies }]))

describe("loadOrder", () => {
  it("loads a plugin after the plugins it needs", () => {
    const found = plugins({ board: ["gitlab", "linear"], gitlab: [], linear: ["http"], http: [] })
    const { order, refused } = loadOrder(found)
    assert.deepStrictEqual(order, ["gitlab", "http", "linear", "board"])
    assert.strictEqual(refused.size, 0)
  })

  it("leaves out a plugin whose dependency is not listed, and those that need it", () => {
    const { order, refused } = loadOrder(
      plugins({ board: ["gitlab", "linear"], gitlab: [], linear: ["http"] }),
    )
    assert.deepStrictEqual(order, ["gitlab"])
    assert.deepStrictEqual([...refused.keys()].toSorted(), ["board", "linear"])
    assert.strictEqual(keyOf(refused.get("linear")), "core.plugins.needsFailed")
    assert.strictEqual(keyOf(refused.get("board")), "core.plugins.needsFailed")
  })

  it("leaves out the plugins that need each other, saying the loop", () => {
    const { order, refused } = loadOrder(plugins({ a: ["b"], b: ["a"], c: [] }))
    assert.deepStrictEqual(order, ["c"])
    assert.deepStrictEqual([...refused.keys()].toSorted(), ["a", "b"])
    assert.strictEqual(keyOf(refused.get("a")), "core.plugins.needsItself")
  })
})

describe("loadOrder with uses", () => {
  const uses = (all: Record<string, Needs>) => new Map(Object.entries(all))

  it("loads a used plugin first when both are listed, and the user alone otherwise", () => {
    assert.deepStrictEqual(loadOrder(uses({ skills: { uses: ["agent"] }, agent: {} })).order, [
      "agent",
      "skills",
    ])
    const alone = loadOrder(uses({ skills: { uses: ["agent"] } }))
    assert.deepStrictEqual(alone.order, ["skills"])
    assert.strictEqual(alone.refused.size, 0)
  })

  it("loads the user when the plugin it uses is left out for its own reasons", () => {
    const { order, refused } = loadOrder(
      uses({ skills: { uses: ["agent"] }, agent: { dependencies: ["http"] } }),
    )
    assert.deepStrictEqual(order, ["skills"])
    assert.deepStrictEqual([...refused.keys()], ["agent"])
  })

  it("refuses a loop through uses and dependencies together", () => {
    const { order, refused } = loadOrder(
      uses({ a: { uses: ["b"] }, b: { dependencies: ["a"] }, c: {} }),
    )
    assert.deepStrictEqual(order, ["c"])
    assert.deepStrictEqual([...refused.keys()].toSorted(), ["a", "b"])
    assert.strictEqual(keyOf(refused.get("a")), "core.plugins.needsItself")
  })

  it("refuses every plugin of a loop of uses alone, whatever the order they are listed in", () => {
    for (const listed of [
      { a: { uses: ["b"] }, b: { uses: ["a"] }, c: {} },
      { b: { uses: ["a"] }, a: { uses: ["b"] }, c: {} },
    ]) {
      const { order, refused } = loadOrder(uses(listed))
      assert.deepStrictEqual(order, ["c"])
      assert.deepStrictEqual([...refused.keys()].toSorted(), ["a", "b"])
      assert.strictEqual(keyOf(refused.get("b")), "core.plugins.needsItself")
    }
  })
})
