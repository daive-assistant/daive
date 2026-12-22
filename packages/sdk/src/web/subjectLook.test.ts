import { Bot, GitBranch, MessagesSquare, Zap } from "lucide-react"
import { describe, expect, it } from "vitest"
import { SESSION_ACTION_KIND } from "../contracts/index.ts"
import { BUTTON_COLOR_TINT, BUTTON_COLORS } from "../ui/index.ts"
import type { ActionLook } from "./plugin.ts"
import type { Contributed } from "./slots.tsx"
import { subjectLookOf } from "./subjectLook.ts"

const looks: ReadonlyMap<string, Contributed<ActionLook>> = new Map([
  ["agent", { plugin: "agents", value: { icon: Bot } }],
  ["loop", { plugin: "loops", value: { icon: Bot, tint: "aqua" } }],
])
const agent = { kind: "agent", name: "rebase" }

describe("subjectLookOf", () => {
  it("shows the icon and the color the person picked", () => {
    const button = { icon: "git-branch", color: "teal" }
    expect(subjectLookOf(looks, { subject: agent, button })).toEqual({
      icon: GitBranch,
      tint: "teal",
    })
  })

  it("shows its kind's look without a pick, a violet bolt for a kind no plugin draws", () => {
    expect(subjectLookOf(looks, { subject: agent })).toEqual({ icon: Bot, tint: "violet" })
    expect(subjectLookOf(looks, { subject: { kind: "loop", name: "tests" } })).toEqual({
      icon: Bot,
      tint: "aqua",
    })
    expect(subjectLookOf(looks, { subject: { kind: "gone", name: "x" } })).toEqual({
      icon: Zap,
      tint: "violet",
    })
    expect(subjectLookOf(looks, { subject: { kind: SESSION_ACTION_KIND, name: "new" } })).toEqual({
      icon: MessagesSquare,
      tint: "violet",
    })
  })

  it("takes each pick on its own", () => {
    const loop = { kind: "loop", name: "tests" }
    expect(subjectLookOf(looks, { subject: loop, button: { icon: "git-branch" } })).toEqual({
      icon: GitBranch,
      tint: "aqua",
    })
    expect(subjectLookOf(looks, { subject: loop, button: { color: "red" } })).toEqual({
      icon: Bot,
      tint: "red",
    })
  })

  it("falls back to its kind for an icon or a color it does not know, never to ▶", () => {
    const button = { icon: "no-such-icon", color: "no-such-color" }
    expect(subjectLookOf(looks, { subject: agent, button })).toEqual({ icon: Bot, tint: "violet" })
  })

  it("gives each button color a tint of its own", () => {
    const tints = BUTTON_COLORS.map(({ name }) => BUTTON_COLOR_TINT[name])
    expect(new Set(tints).size).toBe(BUTTON_COLORS.length)
  })
})
