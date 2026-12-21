import { describe, expect, it } from "vitest"
import { literal } from "../values/Text.ts"
import type { Launchable } from "./Action.ts"
import {
  fixedControlOf,
  inputOriginOf,
  launchableOf,
  offeredLaunchables,
  startValueOf,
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
