import { describe, expect, it } from "vitest"
import { literal } from "../values/Text.ts"
import type { Launchable } from "./Action.ts"
import {
  fixedControlOf,
  inputOriginOf,
  launchableOf,
  offeredLaunchables,
  startValueOf,
  unfitInputs,
  withInput,
  withoutInput,
  withSubject,
} from "./actionInputs.ts"
import type { InputSpec } from "./Specs.ts"

const input = (name: string, more: Partial<InputSpec> = {}): InputSpec => ({
  name,
  type: "string",
  label: literal(name),
  ...more,
})

const launchable = (
  name: string,
  bindings: Launchable["bindings"],
  inputs: ReadonlyArray<InputSpec> = [],
): Launchable => ({
  subject: { kind: "agent", name },
  digest: name,
  label: literal(name),
  description: literal(name),
  inputs,
  outputs: [],
  bindings,
  placement: { _tag: "Here" },
  effects: "read",
  issues: [],
})

const onMergeRequest = launchable("fix", [{ kind: "forge.merge_request" }], [input("tone")])
const onWorkspace = launchable("tidy", [])

describe("what an action field edits", () => {
  it("offers the actions that plug onto the target of every event, a workspace for none", () => {
    const all = [onMergeRequest, onWorkspace]
    expect(offeredLaunchables(all, [])).toEqual(all)
    expect(offeredLaunchables(all, ["forge.merge_request"])).toEqual([onMergeRequest])
    expect(offeredLaunchables(all, [null])).toEqual([onWorkspace])
    expect(launchableOf(all, onWorkspace.subject)).toBe(onWorkspace)
  })

  it("fixes and frees an input, and keeps what else the value holds", () => {
    const value = { subject: onMergeRequest.subject, inputs: {}, name: "kept" }
    const fixed = withInput(value, "tone", "calm")
    expect(fixed).toEqual({ ...value, inputs: { tone: "calm" } })
    expect(withoutInput(fixed, "tone")).toEqual(value)
    expect(withSubject(fixed, onWorkspace.subject, onWorkspace).inputs).toEqual({})
  })

  it("fixes an object or a list with its fields, never a target nor a file", () => {
    const controlOf = (type: InputSpec["type"]) => fixedControlOf(input("x", { type }))?._tag
    const person = { record: { city: "string" }, required: ["city"] } as const
    expect(controlOf(person)).toBe("Fields")
    expect(controlOf({ list: "string" })).toBe("Fields")
    expect(controlOf({ list: person })).toBe("Fields")
    for (const type of [
      { target: "*" },
      { list: { target: "*" } },
      "file",
      { record: { logo: "file" } },
    ] as const) {
      expect(controlOf(type)).toBeUndefined()
    }
    const start = (more: Partial<InputSpec>) => startValueOf(input("x", more), { _tag: "Fields" })
    expect(start({ type: person })).toEqual({})
    expect(start({ type: { list: "string" } })).toEqual([])
    expect(start({ type: person, default: { city: "Paris" } })).toEqual({ city: "Paris" })
    const takes = { inputs: [input("who", { type: person }), input("tone")] }
    expect(unfitInputs(takes, { who: {}, tone: 3 }).map((one) => one.name)).toEqual(["who"])
    expect(unfitInputs(takes, { who: { city: "Paris" } })).toEqual([])
    expect(unfitInputs(takes, {})).toEqual([])
  })

  it("tells where an input comes from, and the control that fixes it", () => {
    const tone = input("tone", { default: "short" })
    expect(inputOriginOf(tone, onMergeRequest, [], { tone: "calm" })).toBe("fixed")
    expect(inputOriginOf(tone, onMergeRequest, [], {})).toBe("default")
    expect(inputOriginOf(input("x"), onMergeRequest, [], {})).toBe("open")
    const control = fixedControlOf(input("n", { type: "number" }))
    expect(control).toEqual({ _tag: "Number" })
    expect(control && startValueOf(input("n", { type: "number" }), control)).toBe(0)
  })
})
