import type { MyScript } from "@daive/plugin-scripts/shared"
import { literal, UNTRUSTED_NOTICE } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import type { ToolEntry } from "../../shared/rpcs.ts"
import {
  answerOf,
  CHANGED_SINCE,
  type GivenTool,
  GONE,
  givenOf,
  keyOf,
  previewOf,
  splitArgs,
  stillSame,
} from "./calls.ts"

const SCRIPT: MyScript = {
  name: "ship",
  label: literal("Ship"),
  description: "Ships.",
  inputs: [],
  outputs: [],
  bindings: [],
  effects: "read",
  writes: [],
  timeoutSeconds: null,
  approved: true,
  issues: [],
  digest: "a",
} as unknown as MyScript

const entry = (more: Partial<ToolEntry> = {}, script: Partial<MyScript> = {}): ToolEntry => ({
  name: "ship",
  file: "ship.json",
  document: { version: 1, script: "ship", label: "Ship", description: "Ship it.", writes: false },
  digest: "d",
  script: { ...SCRIPT, ...script },
  parameters: [],
  issues: [],
  standing: "accepted",
  sight: "s",
  ...more,
})

const given = (tool: ToolEntry): GivenTool => {
  const found = givenOf(tool)
  if (found === null) throw new Error("not given")
  return found
}

describe("what the sessions are given", () => {
  it("is nothing of a tool I did not accept, with a problem, or without its script", () => {
    expect(givenOf(entry({ standing: "new" }))).toBeNull()
    expect(givenOf(entry({ standing: "changed" }))).toBeNull()
    expect(givenOf(entry({ issues: [{ code: "x" }] }))).toBeNull()
    expect(givenOf(entry({ script: null }))).toBeNull()
    expect(givenOf(entry({ document: null }))).toBeNull()
  })

  it("asks at each call when it acts outside, says so, or its script is not as I approved it", () => {
    expect(given(entry()).asks).toBe(false)
    expect(given(entry({}, { approved: false }))).toMatchObject({ asks: true, writes: false })
    // Whatever the tool says: these writes leave without a card of their own.
    const writes = [{ function: "gitlab.post_comment", label: literal("Comment") }]
    expect(given(entry({}, { writes }))).toMatchObject({ asks: true, writes: true })
  })

  it("is another registration once what counts changed, and not for its group", () => {
    const tool = entry()
    const key = keyOf(given(tool))
    const document = { ...tool.document, group: "Dev" } as ToolEntry["document"]
    expect(keyOf(given(entry({ document })))).toBe(key)
    expect(keyOf(given(entry({}, { digest: "b" })))).not.toBe(key)
    expect(keyOf(given(entry({}, { approved: false })))).not.toBe(key)
  })
})

describe("a call", () => {
  it("runs nothing when its script changed since and I have not approved it, or is gone", () => {
    const tool = given(entry())
    expect(stillSame(tool, SCRIPT)).toBeNull()
    expect(stillSame(tool, { ...SCRIPT, digest: "b" })).toBeNull()
    expect(stillSame(tool, { ...SCRIPT, digest: "b", approved: false })).toBe(CHANGED_SINCE)
    // The one my card showed as not approved, unchanged: my yes was for it.
    expect(stillSame(given(entry({}, { approved: false })), { ...SCRIPT, approved: false })).toBe(
      null,
    )
    expect(stillSame(tool, undefined)).toBe(GONE)
  })

  it("sets apart what it works on from the script's inputs", () => {
    const works = { ...SCRIPT, bindings: [{ kind: "x.thing" }] }
    expect(splitArgs(works, { target: "a!1", word: "hi" })).toEqual({
      target: "a!1",
      inputs: { word: "hi" },
    })
    expect(splitArgs(works, { target: " " })).toEqual({ target: null, inputs: {} })
    expect(splitArgs(SCRIPT, { target: "mine" })).toEqual({
      target: null,
      inputs: { target: "mine" },
    })
  })

  it("shows on its card what Claude gives, that the script changed, and what it may write", () => {
    const parameters = [{ name: "word", type: "string" as const, label: literal("Word") }]
    const values = (tool: ToolEntry) =>
      previewOf(given(tool), { word: "hi" }).facts.map((fact) => fact.value)
    expect(values(entry({ parameters }))).toEqual(["hi"])
    expect(values(entry({ parameters }, { approved: false }))).toEqual(["ship", "hi"])
    const writes = [{ function: "x.post", label: literal("Post") }]
    expect(values(entry({ parameters }, { writes }))).toEqual(["hi", "x.post"])
  })

  it("fences what a tool says was written outside, once", () => {
    const tool = entry()
    const outside = given(entry({ document: { ...tool.document, outside: true } as never }))
    const end = {
      status: "succeeded",
      forModel: { outputs: { a: 1 } },
      readOutside: false,
    } as const
    expect(answerOf(given(tool), end)).toBe(end.forModel)
    expect(JSON.stringify(answerOf(outside, end))).toContain(UNTRUSTED_NOTICE)
    expect(answerOf(outside, { ...end, readOutside: true })).toBe(end.forModel)
  })
})
