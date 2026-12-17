import { assert, describe, it } from "@effect/vitest"
import { emptyDocument } from "../../shared/document.ts"
import type { AgentEntry } from "../../shared/rpcs.ts"
import { agentsFor, launchTargetsOf } from "./mention.ts"

const entry = (name: string, label: string): AgentEntry => ({
  name,
  document: { ...emptyDocument(), name, label },
  issues: [],
  digest: name,
  file: `${name}.json`,
  updatedAt: 0,
})

describe("agentsFor", () => {
  const agents = [
    entry("review-mr", "Review the merge request"),
    entry("fix-ci", "Repair the pipeline"),
    { ...entry("broken", "Broken"), document: null },
  ]

  it("offers every agent that reads for an empty query", () => {
    assert.deepStrictEqual(
      agentsFor(agents, "").map((one) => one.name),
      ["review-mr", "fix-ci"],
    )
  })

  it("matches the key first, then the title, never a file that is not an agent", () => {
    assert.deepStrictEqual(
      agentsFor(agents, "fix").map((one) => one.name),
      ["fix-ci"],
    )
    assert.deepStrictEqual(
      agentsFor(agents, "pipeline").map((one) => one.name),
      ["fix-ci"],
    )
    assert.deepStrictEqual(agentsFor(agents, "broken"), [])
  })
})

describe("launchTargetsOf", () => {
  const session = [
    { kind: "gitlab.merge_request", id: "api!1" },
    { kind: "worktree", id: "api:fix" },
    { kind: "workspace", id: "api" },
  ]

  it("takes the first target a binding takes", () => {
    assert.deepStrictEqual(launchTargetsOf([{ kind: "gitlab.merge_request" }], session), [
      { kind: "gitlab.merge_request", id: "api!1" },
    ])
    assert.deepStrictEqual(
      launchTargetsOf([{ kind: "worktree" }, { kind: "workspace" }], session),
      [{ kind: "worktree", id: "api:fix" }],
    )
    assert.deepStrictEqual(launchTargetsOf([{ kind: "*" }], session), [
      { kind: "gitlab.merge_request", id: "api!1" },
    ])
  })

  it("launches an agent without binding on the session's workspace", () => {
    assert.deepStrictEqual(launchTargetsOf([], session), [{ kind: "workspace", id: "api" }])
  })

  it("takes none when no binding fits, and the dialog asks", () => {
    assert.deepStrictEqual(launchTargetsOf([{ kind: "tracker.issue" }], session), [])
    assert.deepStrictEqual(launchTargetsOf([], []), [])
  })
})
