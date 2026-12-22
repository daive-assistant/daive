import { literal } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { exampleFiles } from "./examples.ts"
import {
  MARKDOWN_LIMITS,
  markdownIssues,
  markdownProblems,
  parseMarkdown,
  renderMarkdown,
  scopeOf,
} from "./markdown.ts"
import { MARKDOWN_FILE, samplesOf, type TemplateFile, type Values } from "./template.ts"

const given = (text: string, inputs: Values = {}, data: Values = {}): string => {
  const made = renderMarkdown(parseMarkdown(text), { inputs, data })
  return made._tag === "Text" ? made.text : `Failed: ${JSON.stringify(made.message)}`
}

const FILE: Pick<TemplateFile, "inputs" | "data"> = {
  inputs: [
    { name: "app", type: "string", label: literal("App") },
    {
      name: "features",
      type: { list: { record: { name: "string", on: "boolean", tags: { list: "string" } } } },
      label: literal("Features"),
    },
  ],
}
const SCRIPT = {
  outputs: [
    { name: "all", type: { list: "string" as const }, label: literal("All"), description: "" },
  ],
}

/** What is wrong with `text`: where, and the key of what is said. */
const wrong = (text: string, file = FILE, script: typeof SCRIPT | null = null) =>
  markdownProblems(parseMarkdown(text), scopeOf(file, script)).map((one) => [
    `${one.line}:${one.column}`,
    "key" in one.message ? one.message.key.replace("templates.markdown.", "") : "",
  ])

describe("a value", () => {
  it("is its text, and nothing when it is not there", () => {
    assert.strictEqual(given("{{ inputs.a }}|{{data.n}}|", { a: "x" }, { n: 0 }), "x|0|")
    assert.strictEqual(given("[{{ inputs.a.b.c }}]", { a: "x" }), "[]")
    assert.strictEqual(given("[{{ inputs.constructor }}{{ inputs.toString }}]"), "[]")
    assert.strictEqual(given("{{ inputs.a.count }} of them", { a: [1, 2] }), "2 of them")
    assert.strictEqual(given("{{ inputs.a.n }}", { a: [{ n: "x" }, {}, { n: "y" }] }), "- x\n- y")
  })

  it("is never read as a template, whatever it holds", () => {
    const text = "{{ inputs.b }} {{#if inputs.a}}"
    assert.strictEqual(given("{{ inputs.a }}", { a: text, b: "secret" }), text)
  })

  it("goes on as its line began", () => {
    const a = "one\n\ntwo"
    assert.strictEqual(given("  - {{ inputs.a }}", { a }), "  - one\n\n    two")
    assert.strictEqual(given("> {{ inputs.a }}", { a }), "> one\n>\n> two")
    assert.strictEqual(given("10. {{ inputs.a }}", { a }), "10. one\n\n    two")
    assert.strictEqual(given("Say: {{ inputs.a }}", { a }), "Say: one\n\ntwo")
    assert.strictEqual(given("- [ ] {{ inputs.a }}", { a: "one\ntwo" }), "- [ ] one\n  two")
  })

  it("stays in its cell in a table, and only there", () => {
    const a = "x|y\nz \\| t"
    assert.strictEqual(given("| {{ inputs.a }} |", { a }), "| x\\|y z \\| t |")
    assert.strictEqual(given("```\n| {{ inputs.a }}\n```", { a: "x|y" }), "```\n| x|y\n```")
    assert.strictEqual(given("a | {{ inputs.a }}", { a: "x|y" }), "a | x|y")
  })
})

describe("{{#if}}", () => {
  it("does not hold for nothing, false, an empty text or an empty list", () => {
    const text = "{{#if inputs.a}}yes{{else}}no{{/if}}"
    for (const a of [null, false, "", []]) assert.strictEqual(given(text, { a }), "no")
    for (const a of [0, true, "0", [null, 0], {}]) assert.strictEqual(given(text, { a }), "yes")
    assert.strictEqual(given("{{#if inputs.a}}yes{{/if}}"), "")
  })
})

describe("{{#each}}", () => {
  it("goes through a list, one inside the other", () => {
    const text =
      "{{#each inputs.a as one}}{{ one.n }}({{#each one.t as t}}{{ t }}{{/each}}){{/each}}"
    assert.strictEqual(given(text, { a: [{ n: 1, t: ["x", "y"] }, { n: 2 }] }), "1(xy)2()")
    assert.strictEqual(given("{{#each inputs.a as one}}x{{/each}}", { a: "text" }), "")
  })
})

describe("a line of tags", () => {
  it("goes whole, and every other line stays as written", () => {
    const text = [
      "Features:",
      "",
      "{{#each inputs.a as one}}",
      "- [{{#if one.on}}x{{else}} {{/if}}] {{ one.n }}",
      "  {{/each}}  ",
      "",
      "",
      "End",
      "",
    ].join("\n")
    const a = [
      { n: "a", on: true },
      { n: "b", on: false },
    ]
    assert.strictEqual(given(text, { a }), "Features:\n\n- [x] a\n- [ ] b\n\n\nEnd\n")
    assert.strictEqual(given(text, { a: [] }), "Features:\n\n\n\nEnd\n")
    assert.strictEqual(given("{{#if inputs.a}}\r\nx\r\n{{/if}}\r\ny", { a }), "x\ny")
  })
})

describe("what is wrong", () => {
  it("is told at its place", () => {
    assert.deepStrictEqual(wrong("ok {{ inputs.app"), [["1:4", "unclosedTag"]])
    assert.deepStrictEqual(wrong("a\n{{#if inputs.app}}\nb"), [["2:1", "neverClosed"]])
    assert.deepStrictEqual(wrong("{{/if}}{{else}}"), [
      ["1:1", "closesNothing"],
      ["1:8", "else"],
    ])
    assert.deepStrictEqual(wrong("{{#if inputs.app}}{{else}}{{else}}{{/if}}"), [["1:27", "else"]])
    assert.deepStrictEqual(wrong("{{#if inputs.app}}{{/each}}{{/if}}"), [["1:19", "closesNothing"]])
    for (const tag of [
      "inputs.app | upper",
      "inputs.a + 1",
      "#unless inputs.app",
      "",
      "inputs[0]",
    ]) {
      assert.deepStrictEqual(wrong(`{{${tag}}}`), [["1:1", "unknownTag"]], tag)
    }
  })

  it("is what it names and does not have", () => {
    assert.deepStrictEqual(wrong("{{ inputs.app }}{{ inputs.nope }}"), [["1:17", "unknownRef"]])
    assert.deepStrictEqual(wrong("{{ data.all }}"), [["1:1", "noData"]])
    assert.deepStrictEqual(wrong("{{ inputs }}"), [["1:1", "whole"]])
    assert.deepStrictEqual(wrong("{{#each inputs.app as a}}{{/each}}"), [["1:1", "notList"]])
    assert.deepStrictEqual(wrong("{{#each inputs.features as data}}{{/each}}"), [
      ["1:1", "nameTaken"],
    ])
    assert.deepStrictEqual(
      wrong("{{#each inputs.features as f}}{{ f.name }}{{ f.no }}{{/each}}{{ f.name }}"),
      [
        ["1:43", "unknownRef"],
        ["1:62", "unknownRef"],
      ],
    )
    assert.deepStrictEqual(wrong("{{#each inputs.features.tags as t}}{{ t }}{{/each}}"), [])
  })

  it("is what its script does not give, once the script is known", () => {
    const file = { ...FILE, data: { script: "read" } }
    assert.deepStrictEqual(wrong("{{ data.all }}{{ data.no }}", file), [])
    assert.deepStrictEqual(wrong("{{ data.all }}{{ data.no }}", file, SCRIPT), [
      ["1:15", "unknownRef"],
    ])
    assert.deepStrictEqual(
      markdownIssues("\n{{ data.no }}", file, SCRIPT).map((one) => one.at),
      ["src/index.md:2:1"],
    )
  })
})

describe("the limits", () => {
  const deep = (n: number) => `${"{{#if inputs.app}}".repeat(n)}x${"{{/if}}".repeat(n)}`

  it("fail, and never cut the text", () => {
    const long = "x".repeat(MARKDOWN_LIMITS.chars)
    assert.strictEqual(given("{{ inputs.a }}", { a: long }), long)
    assert.include(given("{{ inputs.a }}!", { a: long }), "markdown.tooLong")
    const a = Array.from({ length: 200 }, () => 1)
    const loops = "{{#each inputs.a as x}}{{#each inputs.a as y}}{{/each}}{{/each}}"
    assert.include(given(loops, { a }), "markdown.tooManyTurns")
  })

  it("hold blocks inside one another to a depth", () => {
    assert.deepStrictEqual(wrong(deep(MARKDOWN_LIMITS.depth)), [])
    assert.include(
      wrong(deep(MARKDOWN_LIMITS.depth + 1)).map(([, key]) => key),
      "tooDeep",
    )
    // Neither read nor checked by a stack that grows with it.
    assert.isAbove(wrong(deep(20_000)).length, 0)
    assert.strictEqual(given(deep(20_000), { app: "x" }), "")
  })
})

describe("the example", () => {
  const files = exampleFiles("description")
  const text = files.find((one) => one.path === MARKDOWN_FILE)?.content ?? ""
  const sampled = (name: string) =>
    given(text, samplesOf(files).find((one) => one.name === name)?.sample?.inputs)

  it("reads, with everything and with nothing", () => {
    assert.include(sampled("review"), "- [x] Demo data\n- [ ] New checkout\n\n### Variables\n")
    assert.include(sampled("review"), "| FEATURE_FLAGS | a\\|b |\n")
    assert.strictEqual(
      sampled("empty"),
      "## What changes\n\nOne typo in the readme.\n\n## Review app\n\nThere is none for this branch.\n",
    )
  })
})
