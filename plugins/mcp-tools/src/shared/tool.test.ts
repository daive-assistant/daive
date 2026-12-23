import type { InputSpec } from "@daive/sdk/contracts"
import { literal } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { sightOf, standingOf } from "./accepted.ts"
import { toolIssues } from "./issues.ts"
import { modelViewOf, mustGive, parametersOf, type ToolScript } from "./modelView.ts"
import { declaredOf, type ToolDocument, toolNameFor } from "./tool.ts"

const input = (name: string, more: Partial<InputSpec> = {}): InputSpec => ({
  name,
  type: "string",
  label: literal(name),
  ...more,
})

const script = (more: Partial<ToolScript> = {}) => ({
  inputs: [],
  bindings: [],
  issues: [],
  ...more,
})

const DOCUMENT: ToolDocument = {
  version: 1,
  script: "ship",
  label: "Ship",
  description: "Ship it.",
}

const at = (
  document: Partial<ToolDocument>,
  name = "ship",
  of: ReturnType<typeof script> | null = script(),
) => toolIssues(name, { ...DOCUMENT, ...document }, of).map((issue) => issue.at)

describe("a tool's name", () => {
  it("comes from its script's, free among those taken", () => {
    expect(toolNameFor("ask-for-review", new Set())).toBe("ask_for_review")
    expect(toolNameFor("ask-for-review", new Set(["ask_for_review"]))).toBe("ask_for_review_2")
    expect(toolNameFor("2024-report", new Set())).toBe("report")
    expect(toolNameFor("42", new Set())).toBe("tool")
  })
})

describe("what a tool declares", () => {
  it("acts outside unless it says otherwise, and reaches no session by itself", () => {
    expect(declaredOf(DOCUMENT)).toEqual({
      writes: true,
      outside: false,
      confirm: false,
      everywhere: false,
      timeout: 300,
    })
  })
})

describe("a tool's parameters", () => {
  it("are the script's inputs, with the tool's words where it has some", () => {
    const [first, second] = parametersOf(
      script({ inputs: [input("a", { help: literal("The a.") }), input("b")] }),
      { b: " What b is. " },
    )
    expect(first?.help).toEqual(literal("The a."))
    expect(second?.help).toEqual(literal("What b is."))
  })

  it("name what the script works on first, under a name no input has", () => {
    const works = script({ bindings: [{ kind: "x.thing" }], inputs: [input("target")] })
    expect(parametersOf(works).map((one) => one.name)).toEqual(["works_on", "target"])
    expect(parametersOf(works)[0]?.type).toEqual({ target: "x.thing" })
  })

  it("are the script's alone when it needs no workspace: nothing fills them for Claude", () => {
    const anywhere = script({ placement: { _tag: "NoWorkspace" }, inputs: [input("a")] })
    expect(parametersOf(anywhere).map((one) => [one.name, mustGive(one)])).toEqual([["a", true]])
    const any = script({
      placement: { _tag: "NoWorkspace" },
      bindings: [{ kind: "*", inputs: { a: { from: "target", field: "title" } } }],
      inputs: [input("a")],
    })
    expect(parametersOf(any).map((one) => [one.name, mustGive(one)])).toEqual([
      ["target", false],
      ["a", true],
    ])
  })

  it("leave out an optional file, which Claude cannot give", () => {
    const files = script({ inputs: [input("shot", { type: "file", required: false })] })
    expect(parametersOf(files)).toEqual([])
  })

  it("say an object's fields to the model, at any depth", () => {
    const type = {
      record: {
        home: { record: { city: "string" }, required: ["city"] },
        ages: { list: "integer" },
      },
      about: { home: { description: "Where they live" } },
    } as const
    const view = modelViewOf(
      "ship",
      DOCUMENT,
      parametersOf(script({ inputs: [input("who", { type })] })),
    )
    expect(view.input_schema).toMatchObject({
      properties: {
        who: {
          type: "object",
          properties: {
            home: {
              type: "object",
              description: "Where they live",
              properties: { city: { type: "string" } },
              required: ["city"],
            },
            ages: { type: "array", items: { type: "integer" } },
          },
        },
      },
    })
  })

  it("make the schema the model reads: the required ones, their words, their defaults", () => {
    const parameters = parametersOf(
      script({
        inputs: [
          input("word"),
          input("tone", { type: { choice: ["calm", "loud"] }, default: "calm" }),
        ],
      }),
    )
    const view = modelViewOf("ship", DOCUMENT, parameters)
    expect(view.name).toBe("mcp__daive__mcp_tools_ship")
    expect(view.input_schema).toMatchObject({ required: ["word"] })
    expect(JSON.stringify(view.input_schema)).toContain('Default: \\"calm\\"')
    expect(parameters.map(mustGive)).toEqual([true, false])
  })
})

describe("what keeps a tool from the sessions", () => {
  it("is said by field", () => {
    expect(at({})).toEqual([])
    expect(at({}, "Ship it")).toEqual(["name"])
    expect(at({ label: " ", description: "" })).toEqual(["label", "description"])
    expect(at({ timeout: 0 })).toEqual(["timeout"])
    expect(at({ timeout: 3601 })).toEqual(["timeout"])
    expect(at({ parameters: { a: "x".repeat(1001) } })).toEqual(["parameters.a"])
    expect(at({}, "ship", null)).toEqual(["script"])
    expect(at({}, "ship", script({ inputs: [input("shot", { type: "file" })] }))).toEqual([
      "script",
    ])
    const nested = input("bug", { type: { record: { shot: "file" } } })
    expect(at({}, "ship", script({ inputs: [nested] }))).toEqual(["script"])
  })
})

describe("whether I accepted a tool here", () => {
  const sight = sightOf(DOCUMENT, [])
  const accepted = { ...sight, at: 0 }

  it("is new until I do, and changed when its words are another's", () => {
    expect(standingOf(undefined, sight, true)).toBe("new")
    expect(standingOf(accepted, sight, true)).toBe("accepted")
    expect(standingOf(accepted, sightOf({ ...DOCUMENT, everywhere: true }, []), true)).toBe(
      "changed",
    )
  })

  it("does not look at its group", () => {
    expect(standingOf(accepted, sightOf({ ...DOCUMENT, group: "Dev" }, []), false)).toBe("accepted")
  })

  it("follows the inputs of a script I approved, and of no other", () => {
    const other = sightOf(DOCUMENT, [input("more")])
    expect(standingOf(accepted, other, true)).toBe("accepted")
    expect(standingOf(accepted, other, false)).toBe("changed")
  })
})
