import { describe, expect, it } from "@effect/vitest"
import { Schema } from "effect"
import { CommentNode, TeamsAnswer } from "./queries.ts"

const team = (types: ReadonlyArray<string>) => ({
  id: "team-eng",
  key: "ENG",
  name: "Engineering",
  states: {
    nodes: types.map((type, position) => ({ id: `s${position}`, name: type, type, position })),
  },
  activeCycle: null,
  gitAutomationStates: { nodes: [] },
})
const typesOf = (types: ReadonlyArray<string>) =>
  Schema.decodeUnknownSync(TeamsAnswer)({
    teams: { nodes: [team(types)] },
  }).teams.nodes[0]?.states.nodes.map((state) => state.type)

describe("the answers of Linear", () => {
  it("reads every state type Linear documents", () => {
    const documented = [
      "triage",
      "backlog",
      "unstarted",
      "started",
      "completed",
      "canceled",
      "duplicate",
    ]
    expect(typesOf(documented)).toEqual(documented)
  })

  it("reads a state type it does not know as open and not started, never failing the answer", () => {
    expect(typesOf(["started", "someday"])).toEqual(["started", "backlog"])
  })

  it("reads a comment of an integration without a name", () => {
    const comment = {
      id: "c1",
      body: "Deployed.",
      createdAt: "2026-01-01T00:00:00.000Z",
      url: "https://linear.app/acme/issue/ENG-7#comment-c1",
      user: null,
      botActor: { name: null },
      externalUser: null,
    }
    expect(Schema.decodeUnknownSync(CommentNode)(comment).botActor).toEqual({ name: null })
  })
})
