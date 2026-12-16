import { describe, expect, it } from "vitest"
import { linesOfTokens, tokenizeMarkdown } from "./markdownTokens.ts"

const SOURCE = [
  "# Fix the CI",
  "",
  "The branch `{{ branch }}` failed:",
  "- read {{ failed_jobs }} with /v3-code-review",
  "```sh",
  "pnpm test {{ branch }}",
  "```",
  "**Push** when green.",
].join("\n")

describe("tokenizeMarkdown", () => {
  it("gives the source back, token by token", () => {
    expect(
      tokenizeMarkdown(SOURCE)
        .map((token) => token.text)
        .join(""),
    ).toBe(SOURCE)
  })

  it("keeps placeholders apart, with their names, everywhere", () => {
    const names = tokenizeMarkdown(SOURCE)
      .filter((token) => token.kind === "placeholder")
      .map((token) => token.name)
    expect(names).toEqual(["branch", "failed_jobs", "branch"])
  })

  it("tells headings, markers, code, skills and bold", () => {
    const kinds = new Set(tokenizeMarkdown(SOURCE).map((token) => token.kind))
    for (const kind of ["heading", "marker", "code", "skill", "strong"] as const) {
      expect(kinds.has(kind)).toBe(true)
    }
    expect(tokenizeMarkdown("/skill").at(0)).toEqual({ kind: "skill", text: "/skill" })
    expect(tokenizeMarkdown("a/b").every((token) => token.kind === "text")).toBe(true)
  })
})

describe("linesOfTokens", () => {
  it("cuts the tokens at each new line, an empty line empty", () => {
    const lines = linesOfTokens(tokenizeMarkdown("one\n\n{{ x }}"))
    expect(lines.map((line) => line.map((token) => token.text).join(""))).toEqual([
      "one",
      "",
      "{{ x }}",
    ])
  })
})

describe("tokenizeMarkdown with a skill's dollar placeholders", () => {
  const SKILL = [
    "# Review $pr",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a skill writes `${…}` itself.
    "Read `$ARGUMENTS` then $ARGUMENTS[1] and $0, in ${CLAUDE_SKILL_DIR}/notes.md.",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a skill writes `${…}` itself.
    "- costs \\$5, keeps {{ braces }} as text, and ${TICKET}",
    "```sh",
    "./run.sh $target",
    "```",
  ].join("\n")
  const placeholders = tokenizeMarkdown(SKILL, "dollar").filter(
    (token) => token.kind === "placeholder",
  )

  it("gives the source back, token by token", () => {
    expect(
      tokenizeMarkdown(SKILL, "dollar")
        .map((token) => token.text)
        .join(""),
    ).toBe(SKILL)
  })

  it("names each placeholder, the ones Claude Code always expands as built in", () => {
    expect(placeholders.map((token) => [token.text, token.name, token.builtin === true])).toEqual([
      ["$pr", "pr", false],
      ["$ARGUMENTS", "ARGUMENTS", true],
      ["$ARGUMENTS[1]", "ARGUMENTS[1]", true],
      ["$0", "0", true],
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a skill writes `${…}` itself.
      ["${CLAUDE_SKILL_DIR}", "CLAUDE_SKILL_DIR", true],
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a skill writes `${…}` itself.
      ["${TICKET}", "TICKET", false],
      ["$target", "target", false],
    ])
  })

  it("leaves an escaped dollar and braces as text", () => {
    expect(placeholders.some((token) => token.text.includes("5"))).toBe(false)
    expect(placeholders.some((token) => token.text.includes("{{"))).toBe(false)
    expect(tokenizeMarkdown("$ARGUMENTSX", "dollar")).toEqual([
      { kind: "placeholder", text: "$ARGUMENTSX", name: "ARGUMENTSX" },
    ])
  })

  it("keeps braces as the default", () => {
    expect(tokenizeMarkdown("$pr {{ x }}").filter((token) => token.kind === "placeholder")).toEqual(
      [{ kind: "placeholder", text: "{{ x }}", name: "x" }],
    )
  })
})
