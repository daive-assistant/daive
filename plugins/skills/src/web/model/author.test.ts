import { describe, expect, it } from "vitest"
import type { SkillPlace, SkillSummary } from "../../shared/skill.ts"
import { authorPlaceOf, commandFound, draftsBeingWritten, nameProblemOf } from "./author.ts"

const skill = (
  place: SkillPlace,
  folder: string,
  invocation: SkillSummary["invocation"] = "auto",
): SkillSummary => ({
  place,
  placeName: null,
  folder,
  synced: false,
  command: folder,
  description: null,
  whenToUse: null,
  argumentHint: null,
  arguments: [],
  invocation,
  model: null,
  effort: null,
  context: null,
  agent: null,
  allowedTools: [],
  path: folder,
  linkTarget: null,
  digest: null,
  updatedAt: null,
  fileCount: 1,
  files: ["SKILL.md"],
  issues: [],
  blocked: false,
  writable: true,
  readOnly: null,
  shadowedBy: null,
})

const MINE = { _tag: "Mine" } as const
const API = { _tag: "Workspace", workspace: "api" } as const

describe("Create with Claude", () => {
  it("writes where the list is filtered, else for me", () => {
    expect(authorPlaceOf(null)).toEqual(MINE)
    expect(authorPlaceOf("api")).toEqual(API)
  })

  it("finds the command it calls among mine and the plugins', never a workspace's", () => {
    const skills = [
      skill(MINE, "writing-great-skills"),
      skill(API, "review"),
      skill({ _tag: "Plugin", plugin: "x" }, "x:lint"),
      skill(MINE, "hidden", "claudeOnly"),
    ]
    expect(commandFound(skills, "writing-great-skills")).toBe(true)
    // Its session works in a draft's folder, outside the workspace: the workspace's skills are not there.
    expect(commandFound(skills, "review")).toBe(false)
    expect(commandFound(skills, "x:lint")).toBe(true)
    expect(commandFound(skills, "hidden")).toBe(false)
    expect(commandFound([], "skill-creator")).toBe(false)
  })

  it("says which drafts Claude is writing in", () => {
    const by = (label: string, status: "running" | "idle", plugin = "skills") => ({
      origin: { plugin, kind: "author", label },
      status,
    })
    expect(
      draftsBeingWritten([
        by("draft:aaa", "running"),
        by("draft:bbb", "idle"),
        by("/standup", "running"),
        by("draft:ccc", "running", "agents"),
      ]),
    ).toEqual(new Set(["aaa"]))
  })

  it("tells a bad name and one taken in this place", () => {
    const skills = [skill(MINE, "standup"), skill(API, "deploy")]
    expect(nameProblemOf(skills, MINE, "")).toBeNull()
    expect(nameProblemOf(skills, MINE, "Stand Up")).toBe("bad")
    expect(nameProblemOf(skills, MINE, "synced")).toBe("bad")
    expect(nameProblemOf(skills, MINE, "standup")).toBe("taken")
    expect(nameProblemOf(skills, API, "standup")).toBeNull()
    expect(nameProblemOf(skills, API, "deploy")).toBe("taken")
  })
})
