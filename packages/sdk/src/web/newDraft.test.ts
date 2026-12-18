import { assert, describe, it } from "@effect/vitest"
import { openedAt } from "./newDraft.ts"

const leadsTo = (id: string) => `/p/acme/d/${id}?claude=1`
const held = { path: "/p/acme/new?claude=1", id: "abc123" }

describe("the address a new draft was opened at", () => {
  it("is the one shown at New, another for what starts from something else", () => {
    const at = { inAddress: null, leadsTo }
    assert.strictEqual(openedAt(null, { ...at, path: held.path }), held.path)
    assert.strictEqual(openedAt(held, { ...at, path: held.path }), held.path)
    assert.strictEqual(openedAt(held, { ...at, path: "/p/acme/new" }), "/p/acme/new")
  })

  it("stays while the draft's own address comes, before the page has its id", () => {
    const path = leadsTo(held.id)
    assert.strictEqual(openedAt(held, { inAddress: null, path, leadsTo }), held.path)
  })

  it("is none once the page has the id, and New is opened afresh after it", () => {
    const path = leadsTo(held.id)
    assert.isNull(openedAt(held, { inAddress: held.id, path, leadsTo }))
    assert.strictEqual(openedAt(null, { inAddress: null, path: held.path, leadsTo }), held.path)
  })
})
