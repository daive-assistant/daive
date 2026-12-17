import { describe, expect, it } from "@effect/vitest"
import type { Discussion, DiscussionNote } from "../../shared/model.ts"
import { activityOf } from "./activity.ts"
import { type Baseline, type BaselineItem, changesBetween } from "./baseline.ts"

const ME = "camille"

const note = (id: number, author: string, more: Partial<DiscussionNote> = {}): DiscussionNote => ({
  id,
  author: { username: author, name: author, avatarUrl: null },
  body: "A colleague's words.",
  createdAt: "2026-12-01T10:00:00Z",
  editedAt: null,
  internal: false,
  url: null,
  cut: false,
  ...more,
})

const discussion = (
  id: string,
  notes: ReadonlyArray<DiscussionNote>,
  kind: Discussion["kind"] = "thread",
): Discussion => ({
  id,
  kind,
  resolved: false,
  resolvedBy: null,
  resolvedAt: null,
  position: null,
  outdated: false,
  notes,
})

const activity = (input: {
  readonly changed?: ReadonlyArray<{ readonly before: Discussion; readonly after: Discussion }>
  readonly added?: ReadonlyArray<Discussion>
}) =>
  activityOf({
    changed: input.changed ?? [],
    added: input.added ?? [],
    me: ME,
    serviceAccounts: ["sa_"],
  })

describe("the activity of a merge request's discussions", () => {
  it("counts the replies someone else wrote in a discussion that was there, never its words", () => {
    const before = discussion("d1", [note(1, "bob")])
    const after = discussion("d1", [note(1, "bob"), note(2, "alice"), note(3, "bob")])
    const found = activity({ changed: [{ before, after }] })
    expect(found.replies).toEqual([{ discussion: "d1", count: 2, lastNote: 3, mine: false }])
    expect(JSON.stringify(found)).not.toContain("words")
  })

  it("tells whether I opened the discussion or wrote in it", () => {
    const opened = discussion("d1", [note(1, ME)])
    const wrote = discussion("d2", [note(1, "bob"), note(2, ME)])
    const found = activity({
      changed: [
        { before: opened, after: discussion("d1", [...opened.notes, note(5, "bob")]) },
        { before: wrote, after: discussion("d2", [...wrote.notes, note(6, "bob")]) },
      ],
    })
    expect(found.replies.map((one) => [one.discussion, one.mine])).toEqual([
      ["d1", true],
      ["d2", true],
    ])
  })

  it("counts no reply of mine, of a service account, of GitLab itself, nor an edit or a resolve", () => {
    const before = discussion("d1", [note(1, "bob")])
    const after = (notes: ReadonlyArray<DiscussionNote>) =>
      discussion("d1", [note(1, "bob", { body: "Edited." }), ...notes])
    for (const added of [
      [note(2, ME)],
      [note(2, "sa_bot")],
      [note(2, "alice", { system: true })],
      [],
    ]) {
      expect(activity({ changed: [{ before, after: after(added) }] }).replies).toEqual([])
    }
    // A new discussion is a new thread, never a reply; GitLab's activity is no thread.
    expect(activity({ added: [discussion("d9", [note(9, "bob")])] }).replies).toEqual([])
    const system = discussion("s1", [note(1, "bob", { system: true })], "activity")
    expect(
      activity({
        changed: [
          {
            before: system,
            after: discussion("s1", [...system.notes, note(2, "bob")], "activity"),
          },
        ],
      }).replies,
    ).toEqual([])
  })

  it("reads who pushed, and how many commits, from GitLab's own new notes", () => {
    const push = (id: number, author: string, body: string) =>
      discussion(`s${id}`, [note(id, author, { body, system: true })], "activity")
    const found = activity({
      added: [
        push(1, "bob", "added 3 commits\n\n<ul><li>abc - Fix</li></ul>"),
        push(2, ME, "added 1 commit"),
        push(3, "sa_rebase", "added 2 commits"),
        push(4, "alice", "added label ~backend"),
        // A comment that says the same is not GitLab's.
        discussion("c5", [note(5, "alice", { body: "added 4 commits" })], "comment"),
      ],
    })
    expect(found.pushes).toEqual([
      { by: "other", commits: 3 },
      { by: "me", commits: 1 },
      { by: "service", commits: 2 },
    ])
  })
})

const item = (more: Partial<BaselineItem> = {}): BaselineItem => ({
  reference: "team/api!42",
  role: "mine",
  stages: [],
  pipeline: "success",
  pipelineUrl: null,
  hasConflicts: false,
  approved: false,
  threads: 0,
  sha: "aaaaaaaa1111",
  ...more,
})

const at = (more: Partial<BaselineItem> = {}): Baseline => ({ "1042": item(more) })

const reply = (discussion: string, count: number, lastNote: number, mine: boolean) => ({
  discussion,
  count,
  lastNote,
  mine,
})

describe("replies and pushes, by my role", () => {
  it("tells replies in any thread of mine, once per merge request, named by the newest", () => {
    const changes = changesBetween(
      at(),
      at(),
      {},
      {
        "1042": { replies: [reply("d1", 1, 11, false), reply("d2", 2, 14, true)], pushes: [] },
      },
    )
    expect(changes).toEqual([
      {
        id: "1042",
        reference: "team/api!42",
        name: "threadReplied",
        state: { discussion: "d1", threads: 2, count: 3 },
        occurrence: "14",
      },
    ])
  })

  it("tells replies on one I review only in threads I opened or wrote in", () => {
    const review = (replies: ReadonlyArray<ReturnType<typeof reply>>) =>
      changesBetween(
        at({ role: "review" }),
        at({ role: "review" }),
        {},
        {
          "1042": { replies, pushes: [] },
        },
      )
    expect(review([reply("d1", 1, 11, false)])).toEqual([])
    expect(review([reply("d1", 1, 11, false), reply("d2", 1, 12, true)])).toMatchObject([
      { name: "threadReplied", state: { discussion: "d2", threads: 1, count: 1 } },
    ])
    // Someone else's tells nothing.
    expect(
      changesBetween(
        at({ role: "other" }),
        at({ role: "other" }),
        {},
        {
          "1042": { replies: [reply("d1", 1, 11, true)], pushes: [] },
        },
      ),
    ).toEqual([])
  })

  it("tells a push to one I review, unless GitLab says it was mine or a bot's", () => {
    const pushed = (pushes: ReadonlyArray<{ by: "me" | "service" | "other"; commits: number }>) =>
      changesBetween(
        at({ role: "review" }),
        at({ role: "review", sha: "bbbbbbbb2222" }),
        {},
        {
          "1042": { replies: [], pushes },
        },
      )
    // GitLab has not said who yet: the head moved, that is enough.
    expect(pushed([])).toEqual([
      {
        id: "1042",
        reference: "team/api!42",
        name: "commitsPushed",
        state: { from: "aaaaaaaa", to: "bbbbbbbb" },
        occurrence: "aaaaaaaa1111..bbbbbbbb2222",
      },
    ])
    expect(pushed([{ by: "other", commits: 2 }])).toMatchObject([
      { state: { from: "aaaaaaaa", to: "bbbbbbbb", commits: 2 } },
    ])
    expect(pushed([{ by: "me", commits: 1 }])).toEqual([])
    expect(pushed([{ by: "service", commits: 1 }])).toEqual([])
  })

  it("tells a push to one of mine only when GitLab says someone else made it", () => {
    const pushed = (pushes: ReadonlyArray<{ by: "me" | "service" | "other"; commits: number }>) =>
      changesBetween(at(), at({ sha: "bbbbbbbb2222" }), {}, { "1042": { replies: [], pushes } })
    expect(pushed([])).toEqual([])
    expect(pushed([{ by: "me", commits: 1 }])).toEqual([])
    expect(pushed([{ by: "other", commits: 1 }]).map((change) => change.name)).toEqual([
      "commitsPushed",
    ])
  })

  it("tells no push when the head did not move or is unknown, nor for a merge request new here", () => {
    const pushes = { replies: [], pushes: [{ by: "other" as const, commits: 1 }] }
    expect(
      changesBetween(at({ role: "review" }), at({ role: "review" }), {}, { "1042": pushes }),
    ).toEqual([])
    expect(
      changesBetween(
        at({ role: "review", sha: null }),
        at({ role: "review" }),
        {},
        {
          "1042": pushes,
        },
      ),
    ).toEqual([])
    expect(
      changesBetween(
        {},
        at({ sha: "bbbbbbbb2222" }),
        {},
        {
          "1042": { replies: [reply("d1", 1, 11, true)], pushes: pushes.pushes },
        },
      ),
    ).toEqual([])
  })
})
