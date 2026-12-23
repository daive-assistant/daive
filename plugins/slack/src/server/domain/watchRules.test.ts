import type { Rule } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import type { Watch } from "../../shared/index.ts"
import { isSaved, ruleOf, rulesOf } from "./watchRules.ts"

const WATCH: Watch = {
  version: 1,
  channel: "C0INCIDENTS",
  agent: "follow-channel",
  workspace: "api",
  quietMs: 60_000,
  atMostMs: 300_000,
  perDay: 40,
  brief: null,
  replies: [],
}
const saved = (watch: Watch, name: string): Rule => ({
  ...ruleOf(watch, name),
  owner: "slack",
  createdAt: 1,
  updatedAt: 1,
  since: 1,
  allowed: null,
})
const rulesFrom = (more: Partial<Parameters<typeof rulesOf>[0]>) =>
  rulesOf({
    watches: [WATCH],
    unreadable: [],
    saved: [],
    nameOf: () => "incidents",
    fits: () => true,
    ...more,
  })

describe("the automation of a channel I follow", () => {
  it("gathers what others write there, launches its agent, and starts as asking me", () => {
    expect(rulesFrom({})).toEqual([
      {
        id: "C0INCIDENTS",
        name: "#incidents",
        enabled: true,
        on: ["slack.channel.message"],
        where: { channel: "C0INCIDENTS", mine: false },
        subject: { kind: "agent", name: "follow-channel" },
        inputs: {},
        workspace: "api",
        editor: "/p/slack/channel/C0INCIDENTS",
        gather: { quietMs: 60_000, atMostMs: 300_000 },
        perDay: 40,
        quiet: true,
      },
    ])
  })

  it("is off while I paused it, and keeps its name while the channel's is unknown", () => {
    const held = [saved(WATCH, "#incidents")]
    const [rule] = rulesFrom({
      watches: [{ ...WATCH, paused: true }],
      saved: held,
      nameOf: () => undefined,
    })
    expect(rule).toMatchObject({ enabled: false, name: "#incidents" })
    expect(rulesFrom({ nameOf: () => undefined })[0]?.name).toBe("C0INCIDENTS")
  })

  it("is off while its agent cannot follow a channel, whatever I set", () => {
    const [rule] = rulesFrom({ fits: (name) => name !== WATCH.agent })
    expect(rule).toEqual({ ...ruleOf(WATCH, "#incidents"), enabled: false })
  })

  it("stays, off, while its file does not read, and goes with it", () => {
    const held = [saved(WATCH, "#incidents")]
    const unreadable = rulesFrom({ watches: [], unreadable: ["C0INCIDENTS"], saved: held })
    expect(unreadable).toEqual([{ ...ruleOf(WATCH, "#incidents"), enabled: false }])
    expect(rulesFrom({ watches: [], unreadable: ["C0OTHER"], saved: held })).toEqual([])
  })

  it("is written again only when it changed", () => {
    const held = [saved(WATCH, "#incidents")]
    const other = { ...WATCH, channel: "C0BACKEND" }
    expect(isSaved(rulesFrom({}), held)).toBe(true)
    // A brief changes nothing of it.
    const brief = { text: "Well.", before: null, at: 1, run: "r", readTo: 1 }
    expect(isSaved(rulesFrom({ watches: [{ ...WATCH, brief }] }), held)).toBe(true)
    for (const watches of [[], [{ ...WATCH, perDay: 3 }], [{ ...WATCH, workspace: "web" }]]) {
      expect(isSaved(rulesFrom({ watches }), held)).toBe(false)
    }
    // One kept before its readings were quiet: written again, once.
    const { quiet: _, ...before } = saved(WATCH, "#incidents")
    expect(isSaved(rulesFrom({}), [before])).toBe(false)
    const both = [saved(other, "#backend"), saved(WATCH, "#incidents")]
    const names: Record<string, string> = { C0INCIDENTS: "incidents", C0BACKEND: "backend" }
    const specs = rulesFrom({ watches: [WATCH, other], nameOf: (id) => names[id] })
    expect(isSaved(specs, both)).toBe(true)
  })
})
