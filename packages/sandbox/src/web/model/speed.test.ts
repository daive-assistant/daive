import { assert, describe, it } from "@effect/vitest"
import {
  blockOf,
  frameStatsOf,
  median,
  OPEN_QUIET_MS,
  openedAfter,
  openingRows,
  refreshRateOf,
  tableText,
  writingRows,
} from "./speed.ts"

describe("the measures of the tab Speed", () => {
  it("reads frames: the share under 17 ms, the longest, the refresh rate", () => {
    const stats = frameStatsOf([8, 8, 9, 30, 8])
    assert.strictEqual(stats.frames, 5)
    assert.strictEqual(stats.under, 0.8)
    assert.strictEqual(stats.longestMs, 30)
    assert.strictEqual(frameStatsOf([]).under, 1)
    assert.strictEqual(refreshRateOf([8.3, 8.4, 8.3]), 120)
    assert.isNull(refreshRateOf([]))
  })

  it("keeps the median", () => {
    assert.strictEqual(median([3, 1, 2]), 2)
    assert.strictEqual(median([4, 1, 2, 3]), 2.5)
    assert.isNull(median([]))
  })

  it("holds each number to its limit", () => {
    const rows = writingRows({ frames: 100, under: 0.995, longestMs: 60 }, 3)
    assert.deepStrictEqual(
      rows.map((row) => [row.metric, row.within]),
      [
        ["framesUnder17ms", true],
        ["longestFrameMs", false],
        ["finishedNodesRedrawn", false],
      ],
    )
    assert.isTrue(writingRows({ frames: 1, under: 1, longestMs: 16 }, 0).every((row) => row.within))
    assert.isTrue(openingRows(300)[0]?.within)
    assert.isFalse(openingRows(301)[0]?.within)
  })

  it("counts a page open at its last change once it stayed quiet", () => {
    assert.isNull(openedAfter(0, 200, 200 + OPEN_QUIET_MS - 1))
    assert.strictEqual(openedAfter(100, 260, 260 + OPEN_QUIET_MS), 160)
  })

  it("refuses a development build, and the long conversation without heavy", () => {
    assert.strictEqual(
      blockOf({ development: true, measure: "writing", profile: "heavy" }),
      "development",
    )
    assert.strictEqual(
      blockOf({ development: false, measure: "opening", profile: "ready" }),
      "noLongConversation",
    )
    assert.isNull(blockOf({ development: false, measure: "writing", profile: "ready" }))
    assert.isNull(blockOf({ development: false, measure: "opening", profile: "heavy" }))
  })

  it("copies a table a reader can paste", () => {
    assert.strictEqual(
      tableText(["A", "B"], [["1", "x|y"]]),
      "| A | B |\n| --- | --- |\n| 1 | x\\|y |",
    )
  })
})
