import { describe, expect, it } from "@effect/vitest"
import type { Issue } from "../../shared/model.ts"
import {
  capped,
  changeNews,
  driftNews,
  type News,
  NOTICES_AT_MOST,
  notificationNews,
  tells,
} from "./news.ts"

const aState = (type: Issue["state"]["type"], id: string = type) => ({ id, name: id, type })

/** An issue of ENG, mine and open, which a test changes what it needs of. */
const anIssue = (change: Partial<Issue> = {}): Issue => ({
  id: "issue-eng-41",
  key: "ENG-41",
  title: "Import a folder",
  url: "https://linear.app/acme/issue/ENG-41",
  description: "Import every file of a folder.",
  team: { id: "team-eng", key: "ENG" },
  state: aState("unstarted", "todo"),
  priority: 2,
  assignee: { id: "user-ada", name: "Ada Lovelace", handle: "ada" },
  mine: true,
  labels: [],
  cycle: null,
  project: null,
  parent: null,
  estimate: null,
  dueDate: null,
  branchName: "ada/eng-41-import-a-folder",
  attachments: [],
  blockers: [],
  createdAt: "2026-12-01T09:00:00.000Z",
  updatedAt: "2026-12-20T09:00:00.000Z",
  closedAt: null,
  ...change,
})

const blocker = (stateType: Issue["state"]["type"], id = "issue-eng-40") => ({
  id,
  key: "ENG-40",
  stateType,
})

const never = () => null

const names = (news: ReadonlyArray<News>) => news.map((one) => one.name)

describe("what a change of an issue says", () => {
  it("says nothing of a change that moved none of what is told", () => {
    const before = anIssue()
    expect(changeNews(before, { ...before, title: "Import folders" }, never)).toEqual([])
  })

  it("records a state change by the types, and completed or canceled once the type is reached", () => {
    const before = anIssue({ state: aState("started", "progress") })
    const done = changeNews(
      before,
      anIssue({ state: aState("completed", "done"), updatedAt: "2026-12-21T09:00:00.000Z" }),
      never,
    )
    expect(names(done)).toEqual(["stateChanged", "completed"])
    expect(done[0]?.data).toEqual({ from: "started", to: "completed" })
    expect(done[0]?.key).toBe("issue-eng-41:done:2026-12-21T09:00:00.000Z")
    expect(done[1]?.key).toBe(done[0]?.key)
    const canceled = changeNews(before, anIssue({ state: aState("canceled", "canceled") }), never)
    expect(names(canceled)).toEqual(["stateChanged", "canceled"])
    // Another state of the same type: changed, not completed again.
    const other = changeNews(
      anIssue({ state: aState("completed", "done") }),
      anIssue({ state: aState("completed", "shipped") }),
      never,
    )
    expect(names(other)).toEqual(["stateChanged"])
  })

  it("says assigned when an issue becomes mine, never when it was mine already or is closed", () => {
    const theirs = anIssue({ mine: false, assignee: null })
    expect(names(changeNews(theirs, anIssue(), never))).toEqual(["assigned"])
    // New to the copy and mine.
    expect(names(changeNews(null, anIssue(), never))).toEqual(["assigned"])
    expect(names(changeNews(anIssue(), anIssue({ priority: 1 }), never))).toEqual([])
    expect(
      names(changeNews(theirs, anIssue({ state: aState("completed", "done") }), never)),
    ).toEqual(["stateChanged", "completed"])
    expect(
      changeNews(theirs, anIssue({ updatedAt: "2026-12-21T10:00:00.000Z" }), never)[0]?.key,
    ).toBe("issue-eng-41:assigned:2026-12-21T10:00:00.000Z")
  })

  it("says unblocked when the last open blocker of one of mine closes, by that blocker's change", () => {
    const before = anIssue({ blockers: [blocker("unstarted")] })
    const after = anIssue({ blockers: [blocker("completed")] })
    const news = changeNews(before, after, (id) =>
      id === "issue-eng-40" ? "2026-12-21T11:00:00.000Z" : null,
    )
    expect(names(news)).toEqual(["unblocked"])
    expect(news[0]?.key).toBe("issue-eng-41:unblocked:2026-12-21T11:00:00.000Z")
    // The blocker was not read in this pass: the issue's own change names it.
    expect(changeNews(before, after, never)[0]?.key).toBe(
      "issue-eng-41:unblocked:2026-12-20T09:00:00.000Z",
    )
    // One blocker is left: still blocked. Not mine: not told. Already free: nothing.
    const two = anIssue({
      blockers: [blocker("unstarted"), blocker("unstarted", "issue-eng-39")],
    })
    expect(
      changeNews(
        two,
        anIssue({ blockers: [blocker("completed"), blocker("unstarted", "issue-eng-39")] }),
        never,
      ),
    ).toEqual([])
    expect(changeNews({ ...before, mine: false }, { ...after, mine: false }, never)).toEqual([])
    expect(changeNews(anIssue(), anIssue({ blockers: [blocker("completed")] }), never)).toEqual([])
  })
})

describe("what Linear's notifications say", () => {
  const issue = anIssue()
  const SINCE = Date.parse("2026-12-21T10:00:00.000Z")
  const notification = (id: string, type: string, createdAt: string, issueId = issue.id) => ({
    id,
    type,
    createdAt,
    issue: { id: issueId },
  })

  it("keeps the mentions and the comments made since, by the notification's id", () => {
    const news = notificationNews(
      [
        notification("n1", "issueMention", "2026-12-21T10:05:00.000Z"),
        notification("n2", "issueCommentMention", "2026-12-21T10:06:00.000Z"),
        notification("n3", "issueNewComment", "2026-12-21T10:07:00.000Z"),
        notification("n4", "issueCommentReply", "2026-12-21T10:08:00.000Z"),
        // Told by the pass that read it, or not what these events say.
        notification("n5", "issueNewComment", "2026-12-21T09:00:00.000Z"),
        notification("n6", "issueAssignedToYou", "2026-12-21T10:09:00.000Z"),
        notification("n7", "issueNewComment", "2026-12-21T10:10:00.000Z", "issue-ops-3"),
        { id: "n8", type: "issueNewComment", createdAt: "2026-12-21T10:11:00.000Z" },
      ],
      SINCE,
      (id) => (id === issue.id ? issue : null),
    )
    expect(news.map((one) => [one.name, one.key])).toEqual([
      ["mentioned", "n1"],
      ["mentioned", "n2"],
      ["commented", "n3"],
      ["commented", "n4"],
    ])
  })
})

describe("what changed under an agent", () => {
  it("is one event with the fields, by the issue's change", () => {
    const news = driftNews(anIssue({ updatedAt: "2026-12-21T10:00:00.000Z" }), ["state", "title"])
    expect(news.name).toBe("changedUnderWork")
    expect(news.data).toEqual({ fields: ["state", "title"] })
    expect(news.key).toBe("issue-eng-41:drift:2026-12-21T10:00:00.000Z")
  })
})

describe("what tells me", () => {
  it("is five events; the state changes are recorded only", () => {
    expect(
      (
        [
          "assigned",
          "unblocked",
          "mentioned",
          "commented",
          "changedUnderWork",
          "stateChanged",
          "completed",
          "canceled",
        ] as const
      ).filter(tells),
    ).toEqual(["assigned", "unblocked", "mentioned", "commented", "changedUnderWork"])
  })

  const aNews = (name: News["name"], n: number): News => ({
    name,
    issue: anIssue({ id: `issue-${n}`, key: `ENG-${n}` }),
    key: `${n}:${name}`,
    data: {},
    noticeKey: `${n}:${name}`,
  })

  it("tells five at most, those of the changes under an agent first, and counts the issues left", () => {
    const many = [
      ...Array.from({ length: 8 }, (_, n) => aNews("assigned", n)),
      aNews("changedUnderWork", 20),
    ]
    const { now, more } = capped(many)
    expect(now).toHaveLength(NOTICES_AT_MOST)
    expect(now[0]?.name).toBe("changedUnderWork")
    expect(more).toBe(4)
    // An issue that two events name counts once.
    expect(capped([...many, aNews("commented", 7)]).more).toBe(4)
    expect(capped(many.slice(0, 5))).toEqual({ now: many.slice(0, 5), more: 0 })
  })
})

describe("driftNews", () => {
  it("is an event that tells", () => {
    expect(tells(driftNews(anIssue(), ["state"]).name)).toBe(true)
  })
})
