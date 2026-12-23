import { type CustomEventEntry, type EventKind, literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import {
  ALL,
  countsOf,
  draftsBeingWritten,
  type EventRow,
  filterRows,
  MINE,
  rowsOf,
  rulesOn,
} from "./list.ts"

const entry = (name: string, readable = true): CustomEventEntry => ({
  name,
  document: readable
    ? {
        version: 1,
        name,
        label: `Label of ${name}`,
        description: "A build ended.",
        data: { record: { branch: "string" } },
      }
    : null,
  issues: [],
  digest: name,
  file: `/p/events/${name}.json`,
})

const kind = (name: string): EventKind => ({
  name,
  owner: name.split(".")[0] ?? name,
  label: literal(name),
  description: "",
  data: { record: { run: "string" } },
  version: 1,
})

const rows = rowsOf(
  [entry("build_finished"), entry("broken", false)],
  [
    { id: "core", kinds: [kind("core.run.failed")] },
    { id: "custom", kinds: [kind("custom.build_finished")] },
  ],
)
const keys = (some: ReadonlyArray<EventRow>) => some.map((row) => row.key)
const wordsOf = (row: EventRow) => (row._tag === "Mine" ? row.entry.name : row.kind.name)

describe("the list of the events", () => {
  it("shows mine first, once, those that do not read among them", () => {
    assert.deepStrictEqual(keys(rows), [
      "custom.build_finished",
      "custom.broken",
      "core.run.failed",
    ])
    assert.deepStrictEqual(
      [...countsOf(rows)],
      [
        [MINE, 2],
        ["core", 1],
      ],
    )
  })

  it("filters by group, and by every word, their fields among them", () => {
    assert.deepStrictEqual(keys(filterRows(rows, "", "core", wordsOf)), ["core.run.failed"])
    assert.deepStrictEqual(keys(filterRows(rows, "BUILD branch", ALL, wordsOf)), [
      "custom.build_finished",
    ])
    assert.deepStrictEqual(keys(filterRows(rows, "nothing", ALL, wordsOf)), [])
  })

  it("tells what starts on an event, and which drafts Claude writes now", () => {
    const rules = [{ on: ["custom.a"] }, { on: ["core.b", "custom.a"] }, { on: ["core.b"] }]
    assert.strictEqual(rulesOn(rules, "custom.a").length, 2)
    assert.strictEqual(draftsBeingWritten([]).size, 0)
  })
})
