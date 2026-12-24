import type { Launchable, Workspace } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { draftOf, feedingOf, filledOf, keepersOf, problemsOf } from "./feeding.ts"

const agent = (name: string, tools: ReadonlyArray<string>) =>
  ({ subject: { kind: "agent", name }, tools }) as unknown as Launchable
const folder = (id: string, available = true) =>
  ({ id, name: id, path: `/code/${id}`, available, remote: null }) as Workspace

const KEEPER = agent("keep-my-knowledge", [
  "knowledge.inbox",
  "knowledge.read_item",
  "knowledge.write",
  "knowledge.done",
])
const FOLDERS = [folder("api"), folder("gone", false)]

describe("how the base is fed", () => {
  it("offers the agents that can empty the inbox, not one that only writes", () => {
    const fill = agent("fill-my-knowledge", ["knowledge.in_my_tools", "knowledge.write"])
    expect(keepersOf([KEEPER, fill, agent("review", ["gitlab.post_review"])])).toEqual([KEEPER])
  })

  it("fills in what there is no choice about", () => {
    const draft = filledOf(draftOf(null), [KEEPER], FOLDERS)
    expect(draft).toEqual({ agent: "keep-my-knowledge", workspace: "api", perDay: "5" })
    expect(problemsOf(draft, [KEEPER], FOLDERS)).toEqual([])
    expect(feedingOf(draft, true)).toEqual({
      agent: "keep-my-knowledge",
      workspace: "api",
      paused: true,
      perDay: 5,
    })
  })

  it("says what is missing, gone or no number", () => {
    expect(problemsOf(draftOf(null), [], [])).toEqual(["agent", "workspace"])
    const gone = { agent: "old", workspace: "gone", perDay: "0" }
    expect(problemsOf(gone, [KEEPER], FOLDERS)).toEqual(["agentGone", "workspaceGone", "perDay"])
    expect(feedingOf(gone, false)).toBeNull()
  })
})
