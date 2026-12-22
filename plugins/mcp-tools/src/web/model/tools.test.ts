import type { MyScript } from "@daive/plugin-scripts/shared"
import { literal, type RunSummary } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import type { ScriptChoice, ToolEntry } from "../../shared/rpcs.ts"
import type { ToolDocument } from "../../shared/tool.ts"
import { EXAMPLES, freeScriptName } from "./examples.ts"
import {
  callsOf,
  cleanDocument,
  draftOfScript,
  filterTools,
  inGroups,
  isDirty,
  pickable,
  promotable,
  toLookAt,
  typeLabelOf,
  usersOf,
} from "./tools.ts"

const script = (name: string, more: Partial<MyScript> = {}): MyScript =>
  ({
    name,
    label: literal(name),
    description: `${name} it.`,
    inputs: [],
    outputs: [{ name: "a", type: "string", label: literal("A"), description: "" }],
    bindings: [],
    effects: "read",
    writes: [],
    approved: true,
    issues: [],
    digest: "d",
    ...more,
  }) as unknown as MyScript

const tool = (name: string, document: Partial<ToolDocument> = {}, more: Partial<ToolEntry> = {}) =>
  ({
    name,
    document: { version: 1, script: name, label: name, description: "", ...document },
    script: script(name),
    issues: [],
    standing: "accepted",
    parameters: [],
    digest: "",
    sight: "",
    file: "",
    ...more,
  }) as ToolEntry

const names = (all: ReadonlyArray<{ readonly name: string }>) => all.map((one) => one.name)

describe("promoting a script", () => {
  it("starts from its own words, acting outside unless it only reads", () => {
    const draft = draftOfScript(script("ask-me", { effects: "external" }), new Set(["ask_me"]))
    expect(draft).toMatchObject({
      name: "ask_me_2",
      document: { script: "ask-me", label: "ask-me", description: "ask-me it.", writes: true },
    })
    expect(draftOfScript(script("a"), new Set()).document.writes).toBe(false)
  })

  it("offers first those that can be, then those that are not yet", () => {
    const choice = (name: string, more: Partial<ScriptChoice> = {}): ScriptChoice => ({
      script: script(name),
      blockers: [],
      promotedAs: [],
      ...more,
    })
    const all = [
      choice("a", { blockers: [{ code: "x" }] }),
      choice("b", { promotedAs: ["b"] }),
      choice("c"),
      choice("d", { script: script("d", { outputs: [] }) }),
    ]
    expect(names(pickable(all, "").map((one) => one.script))).toEqual(["c", "d", "b", "a"])
    expect(names(pickable(all, "C it").map((one) => one.script))).toEqual(["c"])
    expect(names(promotable(all))).toEqual(["c"])
  })
})

describe("a definition as its file keeps it", () => {
  it("is trimmed, without what the defaults say", () => {
    const document = cleanDocument({
      version: 1,
      script: "a",
      label: " A ",
      description: "Do.",
      parameters: { x: " ", y: " why " },
      confirm: false,
      everywhere: true,
      group: " ",
    })
    expect(document).toEqual({
      version: 1,
      script: "a",
      label: "A",
      description: "Do.",
      parameters: { y: "why" },
      writes: true,
      everywhere: true,
    })
    const saved = { name: "a", document }
    expect(isDirty({ name: "a", document: { ...document, group: "" } }, saved)).toBe(false)
    expect(isDirty({ name: "b", document }, saved)).toBe(true)
  })
})

describe("the list", () => {
  const all = [
    tool("b", { group: "Review", everywhere: true }),
    tool("a"),
    tool("c", { description: "Déploie" }, { standing: "new" }),
  ]
  it("searches, filters, and puts those of no group last", () => {
    expect(names(inGroups(all))).toEqual(["b", "a", "c"])
    expect(names(filterTools(all, "deploie", "all", new Map()))).toEqual(["c"])
    expect(names(filterTools(all, "", "everywhere", new Map()))).toEqual(["b"])
    expect(names(filterTools(all, "", "attention", new Map()))).toEqual(["c"])
    expect(
      names(
        filterTools(
          all,
          "",
          "actions",
          new Map([["a", [{ subject: { kind: "agent", name: "x" }, label: literal("X") }]]]),
        ),
      ),
    ).toEqual(["a"])
  })

  it("asks me to look at what is not given, or whose script changed", () => {
    expect(toLookAt(tool("a"))).toBe(false)
    expect(toLookAt(tool("a", {}, { script: script("a", { approved: false }) }))).toBe(true)
  })
})

describe("who has a tool, and its calls", () => {
  it("are read from the actions that name it and the runs it launched", () => {
    const subject = { kind: "agent", name: "review" }
    const users = usersOf([
      { subject, label: literal("Review"), tools: ["mcp-tools.a", "gitlab.post_review"] },
      { subject: { kind: "agent", name: "b" }, label: literal("B") },
    ])
    expect([...users.keys()]).toEqual(["a"])
    const run = (id: string, launchedBy: unknown) => ({ id, launchedBy }) as RunSummary
    const session = { _tag: "Session", session: "s", toolUse: "u", by: "claude" }
    const calls = callsOf([
      run("1", { ...session, tool: "mcp-tools.a" }),
      run("2", { ...session, tool: "loops.check" }),
      run("3", session),
      run("4", { _tag: "Me" }),
    ])
    expect([...calls].map(([name, of]) => [name, of.map((one) => one.run.id)])).toEqual([
      ["a", ["1"]],
    ])
  })
})

describe("types in a few characters", () => {
  it("say what a JSON reader would", () => {
    expect(typeLabelOf("string")).toBe("string")
    expect(typeLabelOf({ choice: ["a", "b"] })).toBe('"a" | "b"')
    expect(typeLabelOf({ target: "x.thing" })).toBe("x.thing")
    expect(typeLabelOf({ list: "string" })).toBe("string[]")
    expect(typeLabelOf({ list: { record: { a: "string" } } })).toBe("object[]")
  })
})

describe("the examples", () => {
  it("say that they act outside when their script writes, and take a free name", () => {
    for (const example of EXAMPLES) {
      expect(example.tool.writes).toBe((example.file.writes?.length ?? 0) > 0)
    }
    expect(freeScriptName("a", new Set(["a", "a-2"]))).toBe("a-3")
  })
})
