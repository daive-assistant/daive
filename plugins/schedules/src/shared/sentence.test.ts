import {
  DEFAULT_RADAR_POLICY,
  DEFAULT_WORKTREE_POLICY,
  DEFAULT_WORKTREE_RECIPE,
  type Workspace,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { NEW_SESSION } from "./document.ts"
import { nearActionsOf, type SentenceContext, sentenceOf } from "./sentence.ts"

const NOW = Date.parse("2026-12-17T18:10:00Z")

const workspaceOf = (id: string, name: string): Workspace => ({
  id,
  name,
  path: `/work/${id}`,
  kind: "folder",
  remote: null,
  defaultBranch: null,
  available: true,
  worktrees: DEFAULT_WORKTREE_POLICY,
  recipe: DEFAULT_WORKTREE_RECIPE,
  radar: DEFAULT_RADAR_POLICY,
  addedAt: 0,
})

const api = workspaceOf("ws-api", "api")
const web = workspaceOf("ws-web", "web")

const context = (change: Partial<SentenceContext> = {}): SentenceContext => ({
  launchables: [
    { key: "script:weekly-digest", label: "Weekly digest" },
    { key: "agent:review", label: "Review a merge request" },
    { key: "agent:fix-the-pipeline", label: "Fix the pipeline" },
  ],
  workspaces: [api, web],
  now: NOW,
  zone: "UTC",
  ...change,
})

describe("a sentence", () => {
  it("names an action by its label, its moment and its workspace taken out", () => {
    const read = sentenceOf("every monday at 9, weekly digest in api", context())
    expect(read.when?.when).toEqual({ _tag: "Days", days: ["mon"], at: ["09:00"] })
    expect(read.action).toBe("script:weekly-digest")
    expect(read.inputs).toEqual({})
    expect(read.workspace).toBe("ws-api")
    expect(read.label).toBe("Weekly digest")
  })

  it("names an action by its name, dashes and spaces equal, after a leading verb", () => {
    const read = sentenceOf("Run fix-the-pipeline every day at 7 in web", context())
    expect(read.action).toBe("agent:fix-the-pipeline")
    expect(read.workspace).toBe("ws-web")
    expect(sentenceOf("every day at 7, launch FIX THE PIPELINE", context()).action).toBe(
      "agent:fix-the-pipeline",
    )
  })

  it("makes the rest the message of a new session, word for word, its label cut at 60", () => {
    const read = sentenceOf("every weekday at 8, summarize what merged yesterday in api", context())
    expect(read.when?.when).toEqual({
      _tag: "Days",
      days: ["mon", "tue", "wed", "thu", "fri"],
      at: ["08:00"],
    })
    expect(read.action).toBe(NEW_SESSION)
    expect(read.inputs).toEqual({ message: "summarize what merged yesterday" })
    expect(read.label).toBe("summarize what merged yesterday")
    expect(read.workspace).toBe("ws-api")

    const long =
      "Every day at 9, Read the open merge requests of the team, and tell me which ones wait for my review the longest"
    const message = sentenceOf(long, context())
    expect(message.inputs.message).toBe(
      "Read the open merge requests of the team, and tell me which ones wait for my review the longest",
    )
    // Cut at 60, without the space it may end on.
    expect(message.label).toBe("Read the open merge requests of the team, and tell me which")
    expect(message.label.length).toBeLessThanOrEqual(60)
  })

  it("keeps a workspace it does not know in the message, and takes the only one known", () => {
    const read = sentenceOf("every day at 9, tidy the notes in docs", context())
    expect(read.inputs).toEqual({ message: "tidy the notes in docs" })
    expect(read.workspace).toBeNull()
    const alone = sentenceOf("every day at 9, tidy the notes", context({ workspaces: [api] }))
    expect(alone.workspace).toBe("ws-api")
  })

  it("never takes an action it does not name exactly: an unknown name is a message", () => {
    const read = sentenceOf("every monday at 9, weekly digset in api", context())
    expect(read.action).toBe(NEW_SESSION)
    expect(read.inputs).toEqual({ message: "weekly digset" })
    // The verb stays in the message: it is what I wrote.
    expect(sentenceOf("every day at 9, run the tests", context()).inputs).toEqual({
      message: "run the tests",
    })
  })

  it("reads no moment when none is said", () => {
    const read = sentenceOf("summarize what merged yesterday", context())
    expect(read.when).toBeNull()
    expect(read.inputs).toEqual({ message: "summarize what merged yesterday" })
  })

  it("offers close actions while I type, never one it already names", () => {
    expect(nearActionsOf("every monday at 9, weekly dig", context()).map((one) => one.key)).toEqual(
      ["script:weekly-digest"],
    )
    expect(nearActionsOf("every monday at 9, weekly digest", context())).toEqual([])
    expect(nearActionsOf("every day at 9, summarize what merged yesterday", context())).toEqual([])
    expect(nearActionsOf("every day at 9, the pipeline", context()).map((one) => one.key)).toEqual([
      "agent:fix-the-pipeline",
    ])
  })
})
