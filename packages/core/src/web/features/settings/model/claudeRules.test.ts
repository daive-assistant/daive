import { assert, describe, it } from "@effect/vitest"
import {
  alsoIn,
  groupsOf,
  isRule,
  movedRule,
  ruleOf,
  withoutRule,
  withRule,
} from "./claudeRules.ts"

describe("a rule", () => {
  it("names a tool and what of it", () => {
    assert.deepStrictEqual(ruleOf("Bash(git add:*)"), {
      rule: "Bash(git add:*)",
      group: "Bash",
      kind: "tool",
      specifier: "git add:*",
    })
    assert.strictEqual(ruleOf("Read").specifier, null)
    assert.strictEqual(ruleOf("WebFetch(*)").specifier, null)
    assert.strictEqual(ruleOf("WebFetch(domain:github.com)").specifier, "domain:github.com")
  })

  it("names an MCP server and its tool", () => {
    const parsed = ruleOf("mcp__claude_ai_Linear__save_issue")
    assert.strictEqual(parsed.group, "mcp__claude_ai_Linear")
    assert.strictEqual(parsed.kind, "mcp")
    assert.strictEqual(parsed.specifier, "save_issue")
    assert.strictEqual(ruleOf("mcp__linear").specifier, null)
  })

  it("is a tool's name, maybe followed by parentheses", () => {
    assert.isTrue(isRule("Bash(npm run test:*)"))
    assert.isTrue(isRule("mcp__linear__get_issue"))
    assert.isFalse(isRule("rm -rf"))
    assert.isFalse(isRule("(Bash)"))
  })
})

describe("the groups", () => {
  const rules = [
    "Bash(git add:*)",
    "mcp__linear__get_issue",
    "Read",
    "Bash",
    "WebFetch(domain:github.com)",
    "mcp__linear",
    "Bash(npm test)",
  ]

  it("hold Claude Code's tools by name, then the MCP servers, the whole tool first", () => {
    const groups = groupsOf(rules)
    assert.deepStrictEqual(
      groups.map((group) => group.group),
      ["Bash", "Read", "WebFetch", "mcp__linear"],
    )
    assert.deepStrictEqual(
      groups[0]?.rules.map((one) => one.rule),
      ["Bash", "Bash(git add:*)", "Bash(npm test)"],
    )
    assert.deepStrictEqual(
      groups[3]?.rules.map((one) => one.specifier),
      [null, "get_issue"],
    )
  })

  it("keep only the rules that match the filter", () => {
    assert.deepStrictEqual(
      groupsOf(rules, "add").map((group) => group.rules.map((one) => one.rule)),
      [["Bash(git add:*)"]],
    )
  })
})

describe("the lists", () => {
  const lists = { allow: ["Read", "Bash(ls)"], ask: [], deny: ["Bash(ls)"] }

  it("say where else a rule is", () => {
    assert.deepStrictEqual(alsoIn(lists, "allow", "Bash(ls)"), ["deny"])
    assert.deepStrictEqual(alsoIn(lists, "allow", "Read"), [])
  })

  it("take a rule once, trimmed", () => {
    assert.deepStrictEqual(withRule(lists, "ask", "  Edit "), { ...lists, ask: ["Edit"] })
    assert.strictEqual(withRule(lists, "allow", "Read"), null)
  })

  it("lose a rule, or move it", () => {
    assert.deepStrictEqual(withoutRule(lists, "allow", "Read").allow, ["Bash(ls)"])
    assert.deepStrictEqual(movedRule(lists, "Read", "allow", "ask"), {
      allow: ["Bash(ls)"],
      ask: ["Read"],
      deny: ["Bash(ls)"],
    })
    // Already in the list it goes to: it only leaves the other.
    assert.deepStrictEqual(movedRule(lists, "Bash(ls)", "allow", "deny"), {
      allow: ["Read"],
      ask: [],
      deny: ["Bash(ls)"],
    })
  })
})
