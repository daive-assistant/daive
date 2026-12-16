import { describe, expect, it } from "vitest"
import { storeProblems } from "./pack-check.mjs"

const held = (owner, ...kinds) => ({
  owner,
  kinds: kinds.map((kind) => ({ kind, rows: 0 })),
  bytes: 0,
})

describe("storeProblems", () => {
  it("finds nothing when each declared store is held with its kinds, and none other", () => {
    expect(
      storeProblems(
        [{ id: "forge", kinds: ["project", "merge_request"] }],
        [held("forge", "project", "merge_request")],
      ),
    ).toEqual([])
    expect(storeProblems([], [])).toEqual([])
  })

  it("says a declared store that is not held, a kind it lacks, and a store nobody declared", () => {
    expect(
      storeProblems(
        [
          { id: "forge", kinds: ["project", "merge_request"] },
          { id: "tracker", kinds: ["issue"] },
        ],
        [held("forge", "project"), held("other", "row")],
      ),
    ).toEqual([
      "forge's store holds no merge_request",
      "tracker declares a store, which is not held",
      "other holds a store it does not declare",
    ])
  })

  it("says an answer that is not a list", () => {
    expect(storeProblems([], undefined)).toEqual(["the store did not answer with a list"])
  })
})
