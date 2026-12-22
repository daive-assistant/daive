import { describe, expect, it } from "vitest"
import type { SkillPlace, SkillSummary } from "../../shared/skill.ts"
import { completionsOf } from "./completions.ts"

const skill = (
  place: SkillPlace,
  folder: string,
  more: Partial<SkillSummary> = {},
): SkillSummary => ({
  place,
  placeName:
    place._tag === "Mine" ? null : place._tag === "Workspace" ? place.workspace : place.plugin,
  folder,
  synced: false,
  command: folder,
  description: `${folder}.`,
  whenToUse: null,
  argumentHint: null,
  arguments: [],
  invocation: "auto",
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
  ...more,
})

const MINE = { _tag: "Mine" } as const
const API = { _tag: "Workspace", workspace: "api" } as const
const WEB = { _tag: "Workspace", workspace: "web" } as const

const SKILLS = [
  skill(MINE, "standup", { argumentHint: "[day]" }),
  skill(MINE, "notes", { synced: true }),
  skill(MINE, "background", { invocation: "claudeOnly" }),
  skill(API, "review-pr", { argumentHint: "[pr]" }),
  skill(API, "standup", { shadowedBy: "standup" }),
  skill(API, "broken", { blocked: true }),
  skill(WEB, "deploy"),
  skill({ _tag: "Plugin", plugin: "lint" }, "lint:check"),
]

describe("the / list of a session", () => {
  it("from the index: mine, the workspace's and the plugins', none hidden", () => {
    const rows = completionsOf(SKILLS, "api", null)
    expect(rows.map((row) => [row.title, row.hint, row.sends])).toEqual([
      ["/standup", "[day]", false],
      ["/notes", null, true],
      ["/review-pr", "[pr]", false],
      ["/lint:check", null, true],
    ])
    expect(rows.map((row) => row.insert)).toContain("/review-pr ")
    expect(rows[1]?.badge).toBe("claude.ai")
    expect(rows[2]?.badge).toBe("api")
    expect(completionsOf(SKILLS, null, null).map((row) => row.title)).not.toContain("/review-pr")
  })

  it("from what Claude Code reported: no builtin, no MCP prompt, joined to the index", () => {
    const rows = completionsOf(SKILLS, "api", [
      { name: "compact", description: "Compacts.", argumentHint: null, builtin: true },
      { name: "standup", description: "", argumentHint: "[day]", builtin: false },
      { name: "background", description: "", argumentHint: null, builtin: false },
      { name: "docs:search (MCP)", description: "", argumentHint: null, builtin: false },
      { name: "frontend-design", description: "Designs.", argumentHint: "[brief]", builtin: false },
    ])
    expect(rows.map((row) => [row.title, row.badge])).toEqual([
      ["/standup", { key: "skills.filter.mine" }],
      ["/frontend-design", "Claude Code"],
    ])
    expect(rows[1]?.hint).toBe("[brief]")
  })
})
