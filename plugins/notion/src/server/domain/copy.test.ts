import { assert, describe, it } from "@effect/vitest"
import { type DatabaseInfo, OPENED_AT_MOST, ROWS_AT_MOST } from "../../shared/index.ts"
import { isWholeDue, pagesToRead, passRowOf, pastTheMost, shapedBy } from "./copy.ts"
import type { PageRow } from "./rows.ts"

const HOUR = 60 * 60_000
const NOW = 1_000 * HOUR

const due = (wholeAt: number, otherAt: number | null, databases = 2) =>
  isWholeDue({
    wholeAt: NOW - wholeAt,
    otherAt: otherAt === null ? null : NOW - otherAt,
    databases,
    now: NOW,
  })

describe("when a whole list is due", () => {
  it("is every hour, for a database alone", () => {
    assert.isFalse(due(HOUR - 1, null, 1))
    assert.isTrue(due(HOUR, null, 1))
  })

  it("waits for the last one of another to be old enough, a day at most", () => {
    assert.isFalse(due(2 * HOUR, HOUR / 5))
    assert.isTrue(due(2 * HOUR, HOUR / 4))
    assert.isTrue(due(24 * HOUR, 0))
  })

  it("is at once when the clock went back", () => {
    assert.isTrue(due(-1, null))
  })
})

describe("the pages read one by one", () => {
  it("are each read once, those that matter most first", () => {
    assert.deepStrictEqual(
      pagesToRead({
        onScreen: ["a"],
        followed: ["b"],
        watched: new Set(["c", "a"]),
        opened: ["b", "d"],
        kept: ["e"],
      }),
      ["a", "c", "b", "d", "e"],
    )
  })

  it("leave the oldest openings past the most", () => {
    const opened = Array.from({ length: OPENED_AT_MOST + 5 }, (_, n) => `page ${n}`)
    const read = pagesToRead({ onScreen: ["x"], followed: [], watched: [], opened, kept: ["y"] })
    assert.strictEqual(read.length, OPENED_AT_MOST)
    assert.deepStrictEqual([read[0], read.at(-1)], ["x", `page ${OPENED_AT_MOST - 2}`])
  })

  it("keep what a session works on, however many I follow", () => {
    const followed = Array.from({ length: OPENED_AT_MOST }, (_, n) => `page ${n}`)
    const read = pagesToRead({ onScreen: [], followed, watched: ["w"], opened: [], kept: [] })
    assert.strictEqual(read[0], "w")
    assert.strictEqual(read.length, OPENED_AT_MOST)
  })
})

describe("the rows kept", () => {
  const row = (n: number, editedAt = new Date(NOW + n * 60_000).toISOString()) => ({
    id: `row ${n}`,
    editedAt,
  })

  it("lose the oldest edits past the most, a new edit counted once", () => {
    const held = Array.from({ length: ROWS_AT_MOST }, (_, n) => row(n))
    assert.deepStrictEqual(pastTheMost(held, []), [])
    const late = new Date(NOW + ROWS_AT_MOST * 60_000).toISOString()
    assert.deepStrictEqual(pastTheMost(held, [row(0, late)]), [])
    assert.deepStrictEqual(pastTheMost(held, [row(0, late), row(-1, late)]), ["row 1"])
  })
})

describe("a page read by its id", () => {
  const page = {
    properties: {
      state: { _tag: "Status", name: "Ready", group: null },
      size: { _tag: "Number", value: 3 },
    },
  } as unknown as PageRow
  const database = {
    properties: [{ id: "state", options: [{ name: "Ready", group: "todo" }] }],
  } as unknown as DatabaseInfo

  it("gets the group of its status, and the properties asked for alone", () => {
    assert.deepStrictEqual(shapedBy(page, database, ["state"]).properties, {
      state: { _tag: "Status", name: "Ready", group: "todo" },
    } as never)
    assert.hasAllKeys(shapedBy(page, null).properties, ["state", "size"])
  })
})

describe("where the reads stand", () => {
  it("is nothing when the row does not read", () => {
    const pass = { id: "a", through: 1, wholeAt: 1, cut: false, filter: null }
    assert.deepStrictEqual(passRowOf({ data: pass } as never), pass)
    assert.isNull(passRowOf({ data: { ...pass, wholeAt: "yesterday" } } as never))
  })
})
