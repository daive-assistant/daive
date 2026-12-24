import { assert, describe, it } from "@effect/vitest"
import {
  type ListState,
  listCodec,
  NOTHING_ASKED,
  nextSort,
  queryOf,
  withFilter,
} from "./listState.ts"

const again = (state: ListState) =>
  listCodec.decode(new URLSearchParams(listCodec.encode(state).slice(1)))

describe("the state of a list", () => {
  it("is what its address says, values with a comma included", () => {
    const state: ListState = {
      search: "ada & co",
      filters: [
        { field: "tags", in: ["a,b", "stores.companies lumen"] },
        { field: "since", from: "2026-01", to: "2026-02" },
      ],
      unfit: true,
      sort: { field: "$changed", descending: true },
      page: 3,
    }
    assert.deepStrictEqual(again(state), state)
    assert.strictEqual(listCodec.encode(NOTHING_ASKED), "")
    assert.deepStrictEqual(listCodec.decode(new URLSearchParams("page=x")), NOTHING_ASKED)
  })

  it("goes back to the first page when a filter changes, and drops one that says nothing", () => {
    const on = withFilter({ ...NOTHING_ASKED, page: 4 }, { field: "status", in: ["lead"] })
    assert.deepStrictEqual([on.page, on.filters.length], [1, 1])
    assert.deepStrictEqual(withFilter(on, { field: "status", in: [] }).filters, [])
  })

  it("sorts up, down, then as the store does", () => {
    const up = nextSort(null, "name")
    const down = nextSort(up, "name")
    assert.deepStrictEqual([up, down], [{ field: "name" }, { field: "name", descending: true }])
    assert.isNull(nextSort(down, "name"))
  })

  it("never asks for a filter the store lost", () => {
    const state = withFilter(NOTHING_ASKED, { field: "gone", in: ["x"] })
    assert.deepStrictEqual(queryOf(state, ["status"]).filters, [])
  })
})
