import { assert, describe, it } from "@effect/vitest"
import { registeredShortcuts, registerShortcut, subscribeShortcuts } from "./registry.ts"

describe("shortcuts registry", () => {
  it("keeps a shortcut until its remover is called, and tells its listeners", () => {
    const spec = {
      id: "acme.x",
      keys: ["x"],
      scope: "global",
      group: { literal: "Acme" },
      label: { literal: "X" },
      run: () => {},
    } as const
    let calls = 0
    const stop = subscribeShortcuts(() => {
      calls++
    })
    const before = registeredShortcuts()
    const remove = registerShortcut(spec)
    assert.isTrue(registeredShortcuts().includes(spec))
    assert.notStrictEqual(registeredShortcuts(), before)
    remove()
    remove()
    assert.isFalse(registeredShortcuts().includes(spec))
    assert.strictEqual(calls, 2)
    stop()
  })
})
