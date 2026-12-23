import { assert, describe, it } from "@effect/vitest"
import type { IssueItem } from "../../shared/model.ts"
import { ISSUES_CODEC, issueOptionsOf, issuesModel, statesAfter } from "./issues.ts"

const item = (
  number: number,
  stage: IssueItem["stage"],
  title: string,
  labels: ReadonlyArray<string> = [],
  repository = "acme/api",
): IssueItem => {
  const person = { username: "alice", name: "Alice Durand", avatarUrl: null }
  return {
    stage,
    fetchedAt: 0,
    issue: {
      id: `I_${number}`,
      number,
      repository,
      repositoryId: "R",
      isPublic: false,
      title,
      url: `https://github.com/${repository}/issues/${number}`,
      state: "open",
      reason: null,
      author: person,
      assignees: [],
      labels: labels.map((name) => ({ name, color: "#7f8c8d", textColor: "#ffffff" })),
      type: null,
      milestone: null,
      parent: null,
      blockedBy: [],
      closedBy: [],
      subIssues: { total: 0, completed: 0 },
      commentsCount: 0,
      lastCommentBy: null,
      assignedToMe: true,
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: `2026-12-${String(number).padStart(2, "0")}T00:00:00Z`,
      closedAt: null,
    },
  }
}

const ITEMS = [
  item(1, "todo", "Café is misspelled", ["docs"]),
  item(2, "blocked", "Exports time out", ["backend"]),
  item(3, "inProgress", "The menu does not open", [], "acme/web"),
]
const queryOf = (search: string) => ISSUES_CODEC.decode(new URLSearchParams(search))
const shown = (search: string) => {
  const { rows, ...rest } = issuesModel(ITEMS, queryOf(search))
  return { rows: rows.map((one) => one.issue.number), ...rest }
}

describe("the list of issues", () => {
  it("shows the latest activity first, counted by stage", () => {
    assert.deepStrictEqual(shown(""), {
      rows: [3, 2, 1],
      loaded: 3,
      matching: null,
      all: 3,
      counts: { blocked: 1, todo: 1, inProgress: 1 },
    })
    assert.deepInclude(shown("stage=blocked"), { rows: [2], loaded: 1, all: 3 })
  })

  it("finds by reference, words without their accents, person, repository and label", () => {
    assert.deepStrictEqual(shown("q=cafe").rows, [1])
    assert.deepStrictEqual(shown("q=%232").rows, [2])
    assert.deepStrictEqual(shown("q=alice+menu").rows, [3])
    assert.deepStrictEqual(shown("repo=acme%2Fweb").rows, [3])
    assert.deepInclude(shown("labels=backend"), { rows: [2], matching: 1 })
    assert.deepStrictEqual(shown("labels=backend,docs").rows, [])
  })

  it("keeps its state in the address, and nothing by default", () => {
    assert.strictEqual(ISSUES_CODEC.encode(queryOf("")), "")
    const query = queryOf("stage=todo&q=menu&repo=acme/web&labels=docs")
    assert.deepStrictEqual(queryOf(ISSUES_CODEC.encode(query).replace(/^\?/, "")), query)
    assert.isNull(queryOf("stage=closed").stage)
  })

  it("offers what the copied ones have", () => {
    const { repositories, labels } = issueOptionsOf(ITEMS)
    assert.deepStrictEqual(repositories, [
      ["acme/api", 2],
      ["acme/web", 1],
    ])
    assert.deepStrictEqual(
      labels.map((one) => one.label.name),
      ["backend", "docs"],
    )
  })

  it("opens a closed issue again, and closes an open one with a reason", () => {
    assert.deepStrictEqual(statesAfter({ state: "closed" }), ["open"])
    assert.deepStrictEqual(statesAfter({ state: "open" }), [
      "completed",
      "not_planned",
      "duplicate",
    ])
  })
})
