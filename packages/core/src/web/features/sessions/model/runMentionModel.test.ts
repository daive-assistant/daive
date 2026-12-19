import { type Launchable, literal, WORKSPACE_KIND, WORKTREE_KIND } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  createKey,
  isCreateKey,
  noActionYet,
  runChoicesOf,
  sessionTargetsOf,
  usesOf,
} from "./runMentionModel.ts"

const action = (
  kind: string,
  name: string,
  label: string,
  bindings: Launchable["bindings"] = [],
): Launchable => ({
  subject: { kind, name },
  digest: "d",
  label: literal(label),
  description: literal(`${label} described`),
  inputs: [],
  outputs: [],
  bindings,
  placement: { _tag: "Here" },
  effects: "local",
  issues: [],
  exclusive: false,
  tools: [],
})

const READY = action("script", "ready-for-review", "Ready for review", [
  { kind: "forge.merge_request" },
])
const COUNT = action("script", "count-open", "Count open")
const SUMMARIZE = action("script", "summarize", "Summarize", [{ kind: "forge.merge_request" }])
const ON_WORKSPACE = action("script", "tidy", "Tidy", [{ kind: WORKSPACE_KIND }])

const MR = { kind: "forge.merge_request", id: "api!43", label: "team/api!43" }

describe("sessionTargetsOf", () => {
  it("lists the run's targets, then the worktree, then the workspace, each once", () => {
    expect(
      sessionTargetsOf(
        { workspace: "ws", worktree: { branch: "fix" } as never },
        [
          {
            ref: { kind: MR.kind, id: MR.id },
            label: MR.label,
            title: "",
            url: null,
            href: null,
            stages: [],
          },
          {
            ref: { kind: WORKSPACE_KIND, id: "ws" },
            label: "ws",
            title: "",
            url: null,
            href: null,
            stages: [],
          },
        ],
        () => "api",
      ).map((one) => [one.kind, one.label]),
    ).toEqual([
      [MR.kind, MR.label],
      [WORKSPACE_KIND, "ws"],
      [WORKTREE_KIND, "fix"],
    ])
  })

  it("has nothing of its own outside a workspace", () => {
    expect(sessionTargetsOf({ workspace: null, worktree: null }, [], () => "")).toEqual([])
  })
})

describe("runChoicesOf", () => {
  const uses = usesOf([
    { subject: COUNT.subject },
    { subject: COUNT.subject },
    { subject: SUMMARIZE.subject },
  ])

  it("puts first what takes a target of the session, then the most used", () => {
    const choices = runChoicesOf([COUNT, READY, SUMMARIZE], [MR], uses)
    expect(choices.map((one) => one.launchable.subject.name)).toEqual([
      "summarize",
      "ready-for-review",
      "count-open",
    ])
    expect(choices[0]?.on).toEqual(MR)
    expect(choices[2]?.on).toBeNull()
  })

  it("takes the workspace for an action on a workspace", () => {
    const workspace = { kind: WORKSPACE_KIND, id: "ws", label: "api" }
    const [choice] = runChoicesOf([ON_WORKSPACE], [MR, workspace], uses)
    expect(choice?.on).toEqual(workspace)
  })
})

describe("noActionYet", () => {
  it("is true with only the core's sessions, false with one action of mine", () => {
    expect(noActionYet([])).toBe(true)
    expect(noActionYet([{ subject: { kind: "session", name: "new" } }])).toBe(true)
    expect(noActionYet([COUNT])).toBe(false)
  })

  it("names the rows that create", () => {
    expect(isCreateKey(createKey("script"))).toBe(true)
    expect(isCreateKey("script:count-open")).toBe(false)
  })
})
