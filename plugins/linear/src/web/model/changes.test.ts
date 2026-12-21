import { describe, expect, it } from "@effect/vitest"
import type { Issue, IssueState } from "../../shared/index.ts"
import { changeOf, doneChanges, gapChangeOf, inverseOf, startChangeOf } from "./changes.ts"

const TODO: IssueState = { id: "eng-todo", name: "Todo", type: "unstarted" }
const PROGRESS: IssueState = { id: "eng-progress", name: "In Progress", type: "started" }

const issue = {
  id: "i-41",
  team: { id: "eng", key: "ENG" },
  state: TODO,
  priority: 3,
  assignee: null,
  labels: [{ id: "l-bug", name: "bug" }],
} as unknown as Issue

const states = () => [TODO, PROGRESS]

describe("the changes of my gestures", () => {
  it("say what I had in front of me, and nothing when it is so already", () => {
    expect(changeOf(issue, { _tag: "State", name: "In Progress" }, states)).toEqual({
      id: "i-41",
      expect: { state: "eng-todo" },
      set: { state: "eng-progress" },
    })
    expect(changeOf(issue, { _tag: "State", name: "Todo" }, states)).toBeNull()
    expect(changeOf(issue, { _tag: "State", name: "Shipped" }, states)).toBeNull()
    expect(changeOf(issue, { _tag: "Assignee", person: "me" }, states)).toEqual({
      id: "i-41",
      expect: { assignee: null },
      set: { assignee: "me" },
    })
    expect(changeOf(issue, { _tag: "Priority", priority: 3 }, states)).toBeNull()
  })

  it("are undone by their inverse, which expects what they set", () => {
    const start = changeOf(issue, { _tag: "State", name: "In Progress" }, states)
    expect(start === null ? null : inverseOf(start)).toEqual({
      id: "i-41",
      expect: { state: "eng-progress" },
      set: { state: "eng-todo" },
    })
    const labels = changeOf(issue, { _tag: "Labels", add: ["l-api"], remove: ["l-bug"] }, states)
    expect(labels === null ? null : inverseOf(labels)).toEqual({
      id: "i-41",
      expect: { labels: ["l-api"] },
      set: { removeLabels: ["l-api"], addLabels: ["l-bug"] },
    })
  })

  it("keep the done ones for the undo", () => {
    const a = { id: "a", expect: {}, set: { priority: 1 } }
    const b = { id: "b", expect: {}, set: { priority: 1 } }
    expect(
      doneChanges(
        [a, b],
        [
          { id: "a", outcome: "moved", message: null },
          { id: "b", outcome: "done", message: null },
        ],
      ),
    ).toEqual([b])
  })
})

describe("the change a start makes", () => {
  it("sends what I had in front of me, and me only when nobody has it", () => {
    expect(startChangeOf(issue, { to: PROGRESS, assignMe: true }, "user-ada")).toEqual({
      id: "i-41",
      expect: { state: "eng-todo", assignee: null },
      set: { state: "eng-progress", assignee: "user-ada" },
    })
    expect(startChangeOf(issue, { to: PROGRESS, assignMe: false }, "user-ada")).toEqual({
      id: "i-41",
      expect: { state: "eng-todo" },
      set: { state: "eng-progress" },
    })
  })
})

describe("the change that closes a gap", () => {
  const evidence = { literal: "" }
  it("start: to the start state, as I had it, and me when nobody has it", () => {
    const gap = {
      kind: "start",
      to: PROGRESS,
      assignMe: true,
      attach: null,
      evidence,
      certain: true,
    } as const
    expect(gapChangeOf(issue, gap, "me")).toEqual({
      id: "i-41",
      expect: { state: "eng-todo", assignee: null },
      set: { state: "eng-progress", assignee: "me" },
    })
  })
  it("link: attaches the address, whatever the rest says", () => {
    const attach = { url: "https://git.example.com/acme/web/-/merge_requests/60", title: "!60" }
    const gap = {
      kind: "link",
      to: null,
      assignMe: false,
      attach,
      evidence,
      certain: true,
    } as const
    expect(gapChangeOf(issue, gap, "me")).toEqual({ id: "i-41", expect: {}, set: { attach } })
  })
})
