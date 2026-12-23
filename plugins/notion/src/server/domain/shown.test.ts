import type { RunSummary } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { type Follow, PAGE_KIND } from "../../shared/index.ts"
import {
  launchedOf,
  nextEndOf,
  openedWith,
  SHOWN_FOR_MS,
  type ShownInput,
  shownOf,
  stillOpened,
} from "./shown.ts"

const NOW = 1_800_000_000_000

const board: Follow = {
  id: "board",
  name: "Sprint board",
  what: {
    _tag: "Database",
    source: "src",
    view: "view",
    use: { status: null, person: null, due: null, key: null },
    show: [],
    notes: false,
  },
  workspace: null,
  outside: false,
}
const alone: Follow = { ...board, id: "alone", what: { _tag: "Page", page: "login" } }

const shown = (change: Partial<ShownInput>) =>
  Object.fromEntries(
    shownOf({
      follows: [],
      rows: new Map(),
      opened: [],
      working: new Set(),
      now: NOW,
      ...change,
    }),
  )

describe("what is shown to Claude", () => {
  it("is nothing before I follow or open anything", () => {
    assert.deepStrictEqual(shown({ rows: new Map([["board", new Set(["a"])]]) }), {})
  })

  it("is each row held of a database I follow, and a page I follow alone", () => {
    assert.deepStrictEqual(
      shown({ follows: [board, alone], rows: new Map([["board", new Set(["a", "b"])]]) }),
      {
        a: { _tag: "Followed", follow: "board" },
        b: { _tag: "Followed", follow: "board" },
        login: { _tag: "Followed", follow: "alone" },
      },
    )
  })

  it("is a page I opened, for a day and not a moment more", () => {
    const opened = [{ page: "rules", at: NOW }]
    const until = NOW + SHOWN_FOR_MS
    assert.deepStrictEqual(shown({ opened }), { rules: { _tag: "Opened", until } })
    assert.deepStrictEqual(shown({ opened, now: until - 1 }), { rules: { _tag: "Opened", until } })
    assert.deepStrictEqual(shown({ opened, now: until }), {})
  })

  it("is a page I opened for as long as something works on it, but never one for that alone", () => {
    const working = new Set(["rules", "salaries"])
    const opened = [{ page: "rules", at: NOW - 3 * SHOWN_FOR_MS }]
    assert.deepStrictEqual(shown({ opened, working }), { rules: { _tag: "Opened", until: null } })
  })

  it("says that a page followed and opened is followed, by the first that does", () => {
    const again: Follow = { ...board, id: "again" }
    assert.deepStrictEqual(
      shown({
        follows: [board, again],
        rows: new Map([
          ["board", new Set(["a"])],
          ["again", new Set(["a"])],
        ]),
        opened: [{ page: "a", at: NOW }],
      }),
      { a: { _tag: "Followed", follow: "board" } },
    )
  })
})

describe("the pages I opened", () => {
  const old = { page: "old", at: NOW - SHOWN_FOR_MS }
  const recent = { page: "recent", at: NOW - 1 }

  it("are forgotten once expired, unless something works on them", () => {
    const opened = [recent, old]
    assert.deepStrictEqual(stillOpened({ opened, working: new Set(), now: NOW }), [recent])
    assert.deepStrictEqual(stillOpened({ opened, working: new Set(["old"]), now: NOW }), opened)
  })

  it("expire next at the earliest end to come", () => {
    assert.isNull(nextEndOf([old], NOW))
    assert.strictEqual(nextEndOf([recent, old], NOW), NOW - 1 + SHOWN_FOR_MS)
  })

  it("are one entry a page, the latest first, never moved back", () => {
    const opened = openedWith([recent, old], { page: "old", at: NOW })
    assert.deepStrictEqual(opened, [{ page: "old", at: NOW }, recent])
    assert.strictEqual(openedWith(opened, { page: "old", at: NOW - 5 }), opened)
  })
})

describe("the pages I launched something on", () => {
  const aRun = (launchedBy: RunSummary["launchedBy"], createdAt = NOW) => ({
    launchedBy,
    createdAt,
    targets: {
      page: [{ kind: PAGE_KIND, id: "a", label: "TASK-1" }],
      mr: [{ kind: "gitlab.merge_request", id: "7", label: "!7" }],
    },
  })

  it("are those of my own launches since, from a dialog or from a session", () => {
    const mine = [
      aRun({ _tag: "Me" }),
      aRun({ _tag: "Session", session: "s", toolUse: null, by: "me" }),
    ]
    assert.deepStrictEqual(launchedOf(mine, NOW - 1), [
      { page: "a", at: NOW },
      { page: "a", at: NOW },
    ])
    assert.deepStrictEqual(launchedOf(mine, NOW), [])
  })

  it("are never those of Claude, a step, a plugin or a rule", () => {
    const others = [
      aRun({ _tag: "Session", session: "s", toolUse: "t", by: "claude" }),
      aRun({ _tag: "Run", run: "r", step: "agent#1" }),
      aRun({ _tag: "Trigger", trigger: "scripts/x" }),
      aRun({ _tag: "Rule", rule: "me/x", event: "e", depth: 0 }),
    ]
    assert.deepStrictEqual(launchedOf(others, 0), [])
  })
})
