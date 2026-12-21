import { describe, expect, it } from "vitest"
import {
  completeFilter,
  condition,
  EMPTY_FILTER,
  type FilterGrammar,
  type FilterGroup,
  type FilterSubject,
  filterMatches,
  parseFilter,
  printFilter,
} from "./filter.ts"

/** A grammar with one field of each type, as a plugin declares its own. */
const grammar: FilterGrammar = {
  fields: [
    { name: "team", type: "path" },
    { name: "assignee", type: "person" },
    { name: "label", type: "label" },
    { name: "priority", type: "choice", choices: ["urgent", "high", "low"] },
    { name: "blocked", type: "flag" },
    { name: "title", type: "contains" },
    { name: "branch", type: "glob" },
    { name: "estimate", type: "number" },
  ],
}

const parsed = (text: string): FilterGroup => {
  const result = parseFilter(grammar, text)
  if (result._tag === "Error") throw new Error(`not a filter: ${text}`)
  return result.filter
}

const errorKey = (text: string) => {
  const result = parseFilter(grammar, text)
  return result._tag === "Error" && "key" in result.error.message ? result.error.message.key : null
}

const subject: FilterSubject = {
  team: "eng/platform",
  assignee: ["Camille"],
  label: ["Bug", "backend"],
  priority: "high",
  blocked: false,
  title: "Fix the naïve café login",
  branch: "eng-7-login",
  estimate: 3,
}

const matches = (text: string, more: FilterSubject = {}, me: string | null = "camille") =>
  filterMatches(grammar, parsed(text), { ...subject, ...more }, me)

describe("parseFilter and printFilter", () => {
  it("read a grammar's own fields, AND tighter than OR, NOT and a leading minus", () => {
    expect(printFilter(grammar, parsed("label:bug or -blocked priority:HIGH"))).toBe(
      "label:bug OR (NOT blocked AND priority:high)",
    )
    expect(printFilter(grammar, parsed('title:"the login" AND estimate>2'))).toBe(
      'title:"the login" AND estimate>2',
    )
    expect(printFilter(grammar, parsed(""))).toBe("")
    expect(parsed("blocked:no")).toEqual(parsed("NOT blocked"))
  })

  it("say why a text is not a filter in the grammar, with the core's words", () => {
    expect(errorKey("draft")).toBe("core.filters.error.field")
    expect(errorKey("priority:medium")).toBe("core.filters.error.value")
    expect(errorKey("label>1")).toBe("core.filters.error.compare")
    expect(errorKey("estimate:many")).toBe("core.filters.error.value")
    expect(errorKey("team:")).toBe("core.filters.error.noValue")
    expect(errorKey("(label:a")).toBe("core.filters.error.unclosed")
  })

  it("leave out what the editor has not filled yet", () => {
    const half: FilterGroup = {
      ...EMPTY_FILTER,
      items: [
        condition(grammar, "label"),
        condition(grammar, "blocked", "", { not: true }),
        { _tag: "Group", op: "or", not: false, items: [condition(grammar, "assignee", " ")] },
      ],
    }
    expect(printFilter(grammar, completeFilter(grammar, half))).toBe("NOT blocked")
  })
})

describe("filterMatches", () => {
  it("compares each type of field", () => {
    expect(matches("team:eng AND team:eng/platform")).toBe(true)
    expect(matches("team:en")).toBe(false)
    expect(matches("assignee:me AND assignee:CAMILLE")).toBe(true)
    expect(matches("assignee:me", {}, null)).toBe(false)
    expect(matches("label:bug AND priority:high AND NOT blocked")).toBe(true)
    expect(matches("title:naive AND title:CAFÉ")).toBe(true)
    expect(matches("branch:eng-7-* AND estimate>2 AND estimate<4 AND estimate:3")).toBe(true)
  })

  it("meets no condition on what the thing does not say, but a negated one", () => {
    const unknown: FilterSubject = { estimate: null, assignee: null }
    expect(matches("estimate<10", unknown)).toBe(false)
    expect(matches("NOT estimate<10", unknown)).toBe(true)
    expect(matches("assignee:me", unknown)).toBe(false)
  })

  it("holds for none a condition on a field the grammar no longer has", () => {
    const filter: FilterGroup = {
      ...EMPTY_FILTER,
      items: [{ _tag: "Condition", field: "gone", op: "is", value: "x", not: false }],
    }
    expect(filterMatches(grammar, filter, subject, null)).toBe(false)
  })
})

describe("field names with dots and digits", () => {
  const dotted: FilterGrammar = {
    fields: [
      { name: "review.findings.count", type: "number" },
      { name: "target.pipeline", type: "choice", choices: ["running", "success", "failed"] },
      { name: "step2.done", type: "flag" },
    ],
  }

  it("reads and prints them as written", () => {
    const text = "review.findings.count>0 AND (target.pipeline:success OR target.pipeline:failed)"
    const result = parseFilter(dotted, text)
    expect(result._tag).toBe("Ok")
    if (result._tag !== "Ok") return
    expect(printFilter(dotted, result.filter)).toBe(text)
    expect(printFilter(dotted, parseOk(dotted, "-step2.done"))).toBe("NOT step2.done")
  })

  it("matches on them, and still refuses a name that does not start with a letter", () => {
    const subject: FilterSubject = {
      "review.findings.count": 4,
      "target.pipeline": "running",
      "step2.done": true,
    }
    expect(
      filterMatches(
        dotted,
        parseOk(dotted, "review.findings.count>3 AND step2.done"),
        subject,
        null,
      ),
    ).toBe(true)
    expect(filterMatches(dotted, parseOk(dotted, "target.pipeline:success"), subject, null)).toBe(
      false,
    )
    const refused = parseFilter(dotted, "2step:x")
    expect(
      refused._tag === "Error" && "key" in refused.error.message && refused.error.message.key,
    ).toBe("core.filters.error.condition")
  })
})

const parseOk = (grammar: FilterGrammar, text: string): FilterGroup => {
  const result = parseFilter(grammar, text)
  if (result._tag === "Error") throw new Error(`not a filter: ${text}`)
  return result.filter
}
