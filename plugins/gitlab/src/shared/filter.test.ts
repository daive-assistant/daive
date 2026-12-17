import { describe, expect, it } from "@effect/vitest"
import {
  completeFilter,
  condition,
  DEFAULT_SYNC_QUERIES,
  EMPTY_FILTER,
  type FilterGroup,
  type FilterSubject,
  filterMatches,
  listScopeOf,
  parseFilter,
  printFilter,
} from "./filter.ts"

const parsed = (text: string): FilterGroup => {
  const result = parseFilter(text)
  if (result._tag === "Error") throw new Error(`not a filter: ${text}`)
  return result.filter
}

const errorOf = (text: string) => {
  const result = parseFilter(text)
  return result._tag === "Error" ? result.error : null
}

const subject = (more: Partial<FilterSubject> = {}): FilterSubject => ({
  project: "team/api",
  author: "bob",
  reviewers: ["alice"],
  assignees: [],
  labels: ["backend", "RFR"],
  pipeline: "success",
  stages: ["ready"],
  draft: false,
  conflicts: false,
  approved: true,
  title: "Fix the café login",
  sourceBranch: "feat/login",
  targetBranch: "main",
  defaultBranch: "main",
  threads: 2,
  ...more,
})

const matches = (text: string, more: Partial<FilterSubject> = {}, me: string | null = "alice") =>
  filterMatches(parsed(text), subject(more), me)

describe("parseFilter and printFilter", () => {
  it("read AND tighter than OR, parentheses, NOT and a leading minus", () => {
    expect(
      printFilter(parsed("label:backend and (author:bob or author:carol) and not draft")),
    ).toBe("label:backend AND (author:bob OR author:carol) AND NOT draft")
    expect(printFilter(parsed("a:1 OR label:x label:y".replace("a:1", "author:a")))).toBe(
      "author:a OR (label:x AND label:y)",
    )
    expect(printFilter(parsed("-label:wip NOT (author:a OR author:b)"))).toBe(
      "NOT label:wip AND NOT (author:a OR author:b)",
    )
  })

  it("print what it reads the same way, and keep quotes where a value needs them", () => {
    for (const text of [
      'title:"fix login" AND branch:feat/*',
      "threads>0 OR threads:0",
      'label:"to do" OR label:"a \\"b\\""',
      "pipeline:failed AND stage:ready AND conflicts AND NOT approved",
      "",
    ]) {
      expect(printFilter(parsed(text))).toBe(text)
    }
  })

  it("take flags as yes or no, choices in any case", () => {
    expect(printFilter(parsed("draft:no"))).toBe("NOT draft")
    expect(printFilter(parsed("-draft:no"))).toBe("draft")
    expect(printFilter(parsed("pipeline:FAILED"))).toBe("pipeline:failed")
  })

  it("say why a text is not a filter, and where", () => {
    expect(errorOf("label:")).toMatchObject({
      message: { key: "core.filters.error.noValue" },
      at: 0,
    })
    expect(errorOf("color:red")).toMatchObject({ message: { key: "core.filters.error.field" } })
    expect(errorOf("(label:a")).toMatchObject({
      message: { key: "core.filters.error.unclosed" },
      at: 8,
    })
    expect(errorOf("label:a )")).toMatchObject({
      message: { key: "core.filters.error.unexpected" },
      at: 8,
    })
    expect(errorOf("label:a AND")).toMatchObject({ message: { key: "core.filters.error.end" } })
    expect(errorOf('title:"open')).toMatchObject({
      message: { key: "core.filters.error.quote" },
      at: 6,
    })
    expect(errorOf("pipeline:green")).toMatchObject({
      message: { key: "core.filters.error.value" },
    })
    expect(errorOf("threads:many")).toMatchObject({ message: { key: "core.filters.error.value" } })
    expect(errorOf("label>2")).toMatchObject({ message: { key: "core.filters.error.compare" } })
  })

  it("leave out what the editor has not filled yet", () => {
    const half: FilterGroup = {
      ...EMPTY_FILTER,
      items: [
        condition("label", ""),
        condition("draft", "", { not: true }),
        { _tag: "Group", op: "or", not: false, items: [condition("author", " ")] },
      ],
    }
    expect(printFilter(completeFilter(half))).toBe("NOT draft")
  })
})

describe("filterMatches", () => {
  it("reads every field", () => {
    expect(matches("project:team")).toBe(true)
    expect(matches("project:team/api")).toBe(true)
    expect(matches("project:tea")).toBe(false)
    expect(matches("author:BOB AND reviewer:me")).toBe(true)
    expect(matches("reviewer:me", {}, null)).toBe(false)
    expect(matches("assignee:bob")).toBe(false)
    expect(matches("label:rfr AND pipeline:success AND stage:ready AND approved")).toBe(true)
    expect(matches("draft OR conflicts")).toBe(false)
    expect(matches("title:login AND title:cafe AND title:CAFÉ")).toBe(true)
    expect(matches("branch:feat/* AND target:main")).toBe(true)
    expect(matches("branch:fix/*")).toBe(false)
    expect(matches("threads>1 AND threads<3 AND threads:2")).toBe(true)
  })

  it("says into the default branch only when its project's default branch is known", () => {
    expect(matches("mainline")).toBe(true)
    expect(matches("mainline", { targetBranch: "release/2.4" })).toBe(false)
    expect(matches("NOT mainline", { targetBranch: "release/2.4" })).toBe(true)
    expect(matches("mainline", { defaultBranch: "develop" })).toBe(false)
    // Unknown: never claimed.
    expect(matches("mainline", { defaultBranch: null })).toBe(false)
    expect(parsed("mainline:no")).toEqual(parsed("NOT mainline"))
  })

  it("joins by AND and OR, and negates", () => {
    expect(matches("label:frontend OR (author:bob AND NOT draft)")).toBe(true)
    expect(matches("NOT (label:backend OR draft)")).toBe(false)
    expect(matches("")).toBe(true)
  })
})

describe("listScopeOf", () => {
  it("asks GitLab the default sync queries as it was asked before them: one person each", () => {
    expect(DEFAULT_SYNC_QUERIES.map((query) => listScopeOf(parsed(query), "camille"))).toEqual([
      { path: null, params: { author_username: "camille" } },
      { path: null, params: { assignee_username: "camille" } },
      { path: null, params: { reviewer_username: "camille" } },
    ])
  })

  it("asks GitLab what every merge request a query keeps must meet", () => {
    expect(
      listScopeOf(
        parsed(
          "project:team/api/ reviewer:me label:a label:b -label:wip NOT draft branch:feat/x target:ma*",
        ),
        "alice",
      ),
    ).toEqual({
      path: "team/api",
      params: {
        reviewer_username: "alice",
        labels: "a,b",
        "not[labels]": "wip",
        wip: "no",
        source_branch: "feat/x",
      },
    })
  })

  it("asks nothing of an OR, a negated whole, or two values of one person", () => {
    expect(listScopeOf(parsed("author:a OR label:b"), "me")).toEqual({ path: null, params: {} })
    expect(listScopeOf(parsed("NOT (author:a label:b)"), "me")).toEqual({ path: null, params: {} })
    expect(listScopeOf(parsed("author:a author:b"), "me")).toEqual({ path: null, params: {} })
    expect(listScopeOf(parsed('label:"a,b"'), "me")).toEqual({ path: null, params: {} })
  })
})
