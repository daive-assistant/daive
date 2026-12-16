import { assert, describe, it } from "@effect/vitest"
import { followedOf, type Named } from "../src/server/domain/followed.ts"
import { parseFilter } from "../src/shared/filter.ts"
import { mergeRequest } from "./fixtures.ts"

const groupOf = (text: string) => {
  const parsed = parseFilter(text)
  if (parsed._tag === "Error") throw new Error(text)
  return parsed.filter
}

const MRS = [
  mergeRequest({ id: "1", iid: 1, role: "mine", labels: ["backend"], updatedAt: "2026-12-01" }),
  mergeRequest({ id: "2", iid: 2, role: "review", labels: ["frontend"], updatedAt: "2026-12-03" }),
  mergeRequest({ id: "3", iid: 3, role: "other", labels: ["backend"], updatedAt: "2026-12-02" }),
]
const VIEWS: ReadonlyArray<Named> = [
  { made: { id: "v1", name: "Backend team" }, filter: groupOf("label:backend") },
]
const FILTERS: ReadonlyArray<Named> = [
  { made: { id: "f1", name: "Front" }, filter: groupOf("label:frontend") },
]

const pick = (view?: string, filter?: string) =>
  followedOf({
    mergeRequests: MRS,
    me: "me",
    stageSettings: { readyLabel: "RFR" },
    views: VIEWS,
    filters: FILTERS,
    view,
    filter,
  })

const iids = (found: ReturnType<typeof pick>) =>
  found._tag === "Found" ? found.items.map((mr) => mr.iid) : found.reason

describe("the views and filters a list is read by", () => {
  it("lists a fixed view, one I made by name or id, newest activity first", () => {
    assert.deepStrictEqual(iids(pick("mine")), [1])
    assert.deepStrictEqual(iids(pick("toReview")), [2])
    assert.deepStrictEqual(iids(pick("backend team")), [3, 1])
    assert.deepStrictEqual(iids(pick("v1")), [3, 1])
  })

  it("lists a saved filter or a filter's text, within a view too", () => {
    assert.deepStrictEqual(iids(pick(undefined, "Front")), [2])
    assert.deepStrictEqual(iids(pick(undefined, "label:backend")), [3, 1])
    assert.deepStrictEqual(iids(pick("mine", "label:backend")), [1])
  })

  it("says why, in English, for an unknown view or a filter it cannot read", () => {
    assert.include(
      iids(pick("nope")),
      "No view is called nope. The views: mine, toReview, Backend team.",
    )
    assert.include(iids(pick(undefined, "label:(")), "neither a saved filter (Front)")
  })
})
