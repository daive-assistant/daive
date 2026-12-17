import { describe, expect, it } from "vitest"
import type { EventKind } from "../contracts/index.ts"
import {
  conditionStartValueOf,
  eventConditionFieldsOf,
  nextEventConditionOf,
  whereWithCondition,
  whereWithConditionField,
  whereWithoutCondition,
} from "./eventWhere.ts"

const toReview: EventKind = {
  name: "gitlab.merge_request.toReview",
  owner: "gitlab",
  label: { key: "gitlab.event.toReview" },
  description: "",
  data: {
    record: {
      targetBranch: "branch",
      draft: "boolean",
      size: { choice: ["small", "large"] },
      lines: "number",
      labels: { list: "string" },
      at: "date",
      file: "file",
      mr: { target: "gitlab.merge_request" },
    },
  },
  entity: "gitlab.merge_request",
  version: 1,
}

describe("eventConditionFieldsOf", () => {
  it("offers the scalar fields only: no list, no date, no file, no target", () => {
    expect(eventConditionFieldsOf(toReview).map((field) => field.name)).toEqual([
      "targetBranch",
      "draft",
      "size",
      "lines",
    ])
  })
})

describe("nextEventConditionOf", () => {
  it("starts a new condition on the first field without one, with a value of its type", () => {
    expect(nextEventConditionOf(toReview, {})).toEqual({ field: "targetBranch", value: "" })
    expect(nextEventConditionOf(toReview, { targetBranch: "main" })).toEqual({
      field: "draft",
      value: true,
    })
    expect(conditionStartValueOf({ choice: ["small", "large"] })).toBe("small")
    expect(conditionStartValueOf("number")).toBe(0)
    expect(
      nextEventConditionOf(toReview, {
        targetBranch: "main",
        draft: true,
        size: "small",
        lines: 3,
      }),
    ).toBeNull()
  })
})

describe("where", () => {
  it("sets, moves and drops a condition, in its place", () => {
    const set = whereWithCondition(whereWithCondition({}, "targetBranch", "main"), "lines", 3)
    expect(set).toEqual({ targetBranch: "main", lines: 3 })
    const moved = whereWithConditionField(set, "targetBranch", "size", "large")
    expect(Object.entries(moved)).toEqual([
      ["size", "large"],
      ["lines", 3],
    ])
    expect(whereWithoutCondition(moved, "size")).toEqual({ lines: 3 })
  })

  it("moving onto a field that had its own condition keeps one, in the moved one's place", () => {
    expect(Object.entries(whereWithConditionField({ a: 1, b: 2, c: 3 }, "a", "c", "x"))).toEqual([
      ["c", "x"],
      ["b", 2],
    ])
  })
})
