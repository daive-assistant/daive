import type { Launchable } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import {
  agentsOf,
  draftOf,
  filledOf,
  foldersOf,
  isSameDraft,
  NEW_DRAFT,
  problemsOf,
  settingsOf,
} from "../src/web/model/follow.ts"
import { AGENT, folderOf, INCIDENTS, watching } from "./following.ts"

const named = (name: string, more: Partial<Launchable> = {}): Launchable => ({
  ...AGENT,
  subject: { kind: "agent", name },
  ...more,
})
const API = folderOf("api")
const DOCS = folderOf("docs")

describe("following a channel", () => {
  it("offers the agents that take a channel, give a summary back and never reply", () => {
    const all = [
      AGENT,
      named("review", { bindings: [] }),
      named("silent", { outputs: [] }),
      named("answers", { tools: ["slack.read_thread", "slack.post_reply"] }),
      { ...AGENT, subject: { kind: "script", name: "reads" } },
    ]
    expect(agentsOf(all)).toEqual([AGENT])
  })

  it("offers the folders that are there and where the agent works", () => {
    const gone = folderOf("gone", { available: false })
    expect(foldersOf(AGENT, [API, DOCS, gone])).toEqual([API, DOCS])
    const kept = named("kept", { workspaces: [{ name: "docs", repo: null }] })
    expect(foldersOf(kept, [API, DOCS])).toEqual([DOCS])
  })

  it("fills in what there is no choice about, and never over what I chose", () => {
    expect(filledOf(NEW_DRAFT, [AGENT], [API])).toMatchObject({
      channel: null,
      agent: "follow-channel",
      workspace: "api",
    })
    expect(filledOf(NEW_DRAFT, [AGENT, named("other")], [API, DOCS])).toEqual(NEW_DRAFT)
    const chosen = { ...NEW_DRAFT, agent: "gone", workspace: "docs" }
    expect(filledOf(chosen, [AGENT], [API])).toEqual(chosen)
  })

  it("starts with a minute of quiet, 5 at most, 40 times a day", () => {
    const draft = { ...filledOf(NEW_DRAFT, [AGENT], [API]), channel: INCIDENTS }
    expect(problemsOf(draft, [AGENT], [API])).toEqual([])
    expect(settingsOf(draft)).toEqual({
      channel: INCIDENTS,
      agent: "follow-channel",
      workspace: "api",
      quietMs: 60_000,
      atMostMs: 300_000,
      perDay: 40,
    })
  })

  it("says what is missing, what is gone and a cap of a day Daive does not take", () => {
    expect(problemsOf(NEW_DRAFT, [], [])).toEqual(["channel", "agent", "workspace"])
    expect(settingsOf(NEW_DRAFT)).toBeNull()
    const draft = draftOf(watching({ agent: "gone", workspace: "nowhere" }))
    expect(problemsOf(draft, [AGENT], [API])).toEqual(["agentGone", "workspaceGone"])
    for (const perDay of ["", "0", "101", "4.5", "many", "-1"]) {
      const wrong = { ...draftOf(watching()), perDay }
      expect(problemsOf(wrong, [AGENT], [API])).toEqual(["perDay"])
      expect(settingsOf(wrong)).toBeNull()
    }
  })

  it("has nothing to save once it is as it was", () => {
    const draft = draftOf(watching())
    expect(isSameDraft(draft, { ...draft, perDay: " 40 " })).toBe(true)
    expect(isSameDraft(draft, { ...draft, quietMs: 30_000 })).toBe(false)
  })
})
