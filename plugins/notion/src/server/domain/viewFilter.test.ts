import { assert, describe, it } from "@effect/vitest"
import { filterOfView } from "./viewFilter.ts"

const A = { property: "a", people: { contains: "me" } }
const B = { property: "b", date: { this_week: {} } }
const C = { timestamp: "created_time", created_time: { on_or_after: "one_week_ago" } }
const QUICK = { st: { status: { group_equals: "To-do" } } }
const Q = { property: "st", status: { group_equals: "To-do" } }

const carry = (filter: unknown, quickFilters: Readonly<Record<string, unknown>> = {}) =>
  filterOfView({ filter, quickFilters })

describe("the filter of a view", () => {
  it("is none without conditions, a quick filter without a value included", () => {
    assert.deepStrictEqual(carry(null), { filter: null, carried: "none" })
    assert.deepStrictEqual(carry(null, { st: {}, who: { people: {} }, x: null }), {
      filter: null,
      carried: "none",
    })
  })

  it("is carried as it is, two levels included", () => {
    for (const filter of [A, C, { and: [A, B] }, { or: [{ and: [A, B] }, C] }]) {
      assert.deepStrictEqual(carry(filter), { filter, carried: "whole" })
    }
  })

  it("is joined by its quick filters, alone when Notion says no other", () => {
    const whole = (filter: unknown) => ({ filter, carried: "whole" })
    assert.deepStrictEqual<unknown>(carry(null, QUICK), whole({ and: [Q] }))
    assert.deepStrictEqual<unknown>(carry(A, QUICK), whole({ and: [A, Q] }))
    assert.deepStrictEqual<unknown>(carry({ and: [A, B] }, QUICK), whole({ and: [A, B, Q] }))
    assert.deepStrictEqual<unknown>(
      carry({ or: [A, B] }, QUICK),
      whole({ and: [{ or: [A, B] }, Q] }),
    )
    assert.deepStrictEqual<unknown>(
      carry({ and: [A, { or: [B, C] }] }, QUICK),
      whole({ and: [A, { or: [B, C] }, Q] }),
    )
    // A relative date is a condition whose value is empty.
    assert.deepStrictEqual<unknown>(
      carry(null, { b: { date: { this_week: {} } } }),
      whole({ and: [B] }),
    )
  })

  it("says what does not fit, and only ever leaves out what would hide rows", () => {
    const deep = { or: [{ and: [A, B] }, C] }
    assert.deepStrictEqual(carry(deep, QUICK), { filter: deep, carried: "part" })
    assert.deepStrictEqual(carry({ and: [A, deep] }), { filter: { and: [A] }, carried: "part" })
    assert.deepStrictEqual(carry({ or: [A, deep] }), { filter: null, carried: "part" })
    assert.deepStrictEqual<unknown>(carry({ or: [A, deep] }, QUICK), {
      filter: { and: [Q] },
      carried: "part",
    })
  })
})
