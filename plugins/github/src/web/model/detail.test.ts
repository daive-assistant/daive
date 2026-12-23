import { assert, describe, it } from "@effect/vitest"
import type { Check, Discussion } from "../../shared/model.ts"
import {
  checksByGroup,
  checksSummaryOf,
  defaultDiscussionFilter,
  detailRouteOf,
  detailTabOf,
  discussionCountsOf,
  discussionsShown,
  durationOf,
  newestOf,
} from "./detail.ts"
import { threadsInOrder, threadsMessage } from "./threads.ts"

const check = (name: string, status: Check["status"], more: Partial<Check> = {}): Check => ({
  id: name,
  name,
  group: "CI",
  status,
  required: true,
  runId: 1,
  url: null,
  description: null,
  startedAt: null,
  completedAt: null,
  ...more,
})

const thread = (id: string, path: string, line: number, more: Partial<Discussion> = {}) =>
  ({
    id,
    kind: "thread",
    resolved: false,
    resolvedBy: null,
    position: { path, line, removed: false },
    outdated: false,
    verdict: null,
    notes: [
      {
        id: `n-${id}`,
        databaseId: 1,
        author: { username: "bob", name: "Bob Petit", avatarUrl: null },
        body: "Why ``` here?",
        createdAt: "2026-12-21T10:00:00Z",
        editedAt: null,
        url: null,
        cut: false,
      },
    ],
    notesCut: false,
    ...more,
  }) satisfies Discussion

describe("the page of a pull request", () => {
  it("opens the overview for the changes, which wait for the diff", () => {
    const ref = { repository: "acme/api", number: 42 }
    assert.strictEqual(detailTabOf("changes"), "overview")
    assert.strictEqual(detailRouteOf(ref, "checks"), `${detailRouteOf(ref, "overview")}/checks`)
  })

  it("shows the newest read", () => {
    assert.deepStrictEqual(newestOf(null, { readAt: 1 }, { readAt: 3 }, { readAt: 2 }), {
      readAt: 3,
    })
    assert.isNull(newestOf<{ readonly readAt: number }>(null))
  })
})

describe("the checks", () => {
  const optional = check("size", "failed", { required: false, group: null })

  it("tell those that hold it back from the others", () => {
    const all = [
      check("e2e", "failed"),
      check("unit", "success"),
      optional,
      check("docs", "skipped"),
    ]
    assert.deepStrictEqual(checksSummaryOf(all), {
      passed: 1,
      failed: 1,
      optionalFailed: 1,
      running: 0,
      skipped: 1,
    })
    // None is required: any that fails does.
    assert.deepInclude(checksSummaryOf([optional]), { failed: 1, optionalFailed: 0 })
  })

  it("are by workflow, those of none last, each with how long it ran", () => {
    assert.deepStrictEqual(
      checksByGroup([optional, check("e2e", "failed")]).map((one) => one.group),
      ["CI", null],
    )
    const ran = { startedAt: "2026-12-21T10:00:00Z", completedAt: "2026-12-21T10:01:30Z" }
    assert.strictEqual(durationOf(ran), 90_000)
    assert.isNull(durationOf({ ...ran, completedAt: null }))
  })
})

describe("the discussions", () => {
  const all = [
    thread("b", "src/b.ts", 3),
    thread("a2", "src/a.ts", 20),
    thread("a1", "src/a.ts", 4),
    thread("done", "src/a.ts", 1, { resolved: true }),
    thread("said", "", 0, { kind: "comment", position: null }),
  ]

  it("are filtered and counted, the unresolved threads first when there are", () => {
    const counts = discussionCountsOf(all)
    assert.deepStrictEqual(counts, { all: 5, unresolved: 3, resolved: 1, comments: 1 })
    assert.strictEqual(defaultDiscussionFilter(counts), "unresolved")
    assert.strictEqual(defaultDiscussionFilter({ ...counts, unresolved: 0 }), "all")
  })

  it("are gone through by file and line, and quoted so that no text ends its quote", () => {
    const threads = threadsInOrder(discussionsShown(all, "unresolved"))
    assert.deepStrictEqual(
      threads.map((one) => one.id),
      ["a1", "a2", "b"],
    )
    const text = threadsMessage("acme/api#42", threads)
    assert.include(text, "## Thread 1, on src/a.ts, line 4")
    assert.include(text, "````text\nBob Petit (@bob):\nWhy ``` here?\n````")
  })
})
