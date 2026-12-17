import { describe, expect, it } from "@effect/vitest"
import type { PipelineJob } from "../../shared/model.ts"
import {
  descriptionUpdateOf,
  isDiscussionId,
  jobOf,
  labelsInputOf,
  usernamesInputOf,
} from "./functions.ts"
import { requestOf, WRITE_ROUTES } from "./writes.ts"

const job = (id: number, name: string, status: string, stage = "deploy"): PipelineJob => ({
  id,
  name,
  stage,
  status,
  allowFailure: false,
  trigger: false,
  duration: null,
  queuedDuration: null,
  url: `https://gitlab.example.com/team/api/-/jobs/${id}`,
  failureReason: null,
})

describe("labelsInputOf: labels as what they are", () => {
  it("trims them as GitLab does, and keeps each once, in order", () => {
    expect(labelsInputOf([" backend", "docs ", "backend"])).toEqual({
      _tag: "Labels",
      labels: ["backend", "docs"],
    })
    expect(labelsInputOf(["needs review", "scope::api"])).toEqual({
      _tag: "Labels",
      labels: ["needs review", "scope::api"],
    })
  })

  it("never lets a comma or a line make two labels of one", () => {
    expect(labelsInputOf(["backend,merge-now"])).toEqual({
      _tag: "NotALabel",
      label: "backend,merge-now",
    })
    expect(labelsInputOf(["a\nb"])).toEqual({ _tag: "NotALabel", label: "a\nb" })
    expect(labelsInputOf(["a\rb"])).toEqual({ _tag: "NotALabel", label: "a\rb" })
    expect(labelsInputOf(["  "])).toEqual({ _tag: "NotALabel", label: "  " })
    expect(labelsInputOf(["x".repeat(256)])._tag).toBe("NotALabel")
  })

  it("says when there is none", () => {
    expect(labelsInputOf([])).toEqual({ _tag: "Empty" })
    expect(labelsInputOf(null)).toEqual({ _tag: "Empty" })
  })
})

describe("usernamesInputOf: user names as what they are", () => {
  it("leaves out an @ before one, and keeps each once", () => {
    expect(usernamesInputOf(["@alice", "bob", "alice", "first.last-2"])).toEqual({
      _tag: "Usernames",
      usernames: ["alice", "bob", "first.last-2"],
    })
  })

  it("refuses what cannot be a user name: a path, a query, a space, a mention of all", () => {
    for (const name of ["../admin", "a?b=c", "two words", "@", "", ".dot", "-dash", "a/b"]) {
      expect(usernamesInputOf([name]), name).toEqual({ _tag: "NotAUsername", username: name })
    }
    expect(usernamesInputOf([])).toEqual({ _tag: "Empty" })
  })
})

describe("isDiscussionId", () => {
  it("takes GitLab's ids, and nothing that could change a path", () => {
    expect(isDiscussionId("6a9c1750b37d513a43987b574953fceb50b03ce7")).toBe(true)
    expect(isDiscussionId("d7003")).toBe(true)
    for (const id of ["", "../notes", "a/b", "a%2Fb", "a b", "x".repeat(65)]) {
      expect(isDiscussionId(id), id).toBe(false)
    }
  })
})

describe("jobOf: a manual job of the head pipeline", () => {
  const jobs = [
    job(1, "build", "success", "build"),
    job(2, "smoke", "success", "test"),
    job(3, "deploy-review", "manual"),
    job(4, "smoke", "manual"),
  ]

  it("finds one by its name, or by its id", () => {
    expect(jobOf(jobs, "deploy-review")).toEqual({ _tag: "Job", job: jobs[2] })
    expect(jobOf(jobs, " 4 ")).toEqual({ _tag: "Job", job: jobs[3] })
  })

  it("refuses a name that matches several, one that is not manual, one it lacks", () => {
    expect(jobOf(jobs, "smoke")).toEqual({ _tag: "Several", jobs: [jobs[1], jobs[3]] })
    expect(jobOf(jobs, "build")).toEqual({ _tag: "NotManual", job: jobs[0] })
    expect(jobOf(jobs, "2")).toEqual({ _tag: "NotManual", job: jobs[1] })
    expect(jobOf(jobs, "release")).toEqual({ _tag: "Unknown" })
    expect(jobOf(jobs, "99")).toEqual({ _tag: "Unknown" })
    expect(jobOf([], "deploy-review")).toEqual({ _tag: "Unknown" })
  })
})

describe("descriptionUpdateOf: a description written over the one read", () => {
  it("sends nothing when nothing changed, whatever the line ends", () => {
    expect(descriptionUpdateOf("a\nb", "a\r\nb")).toEqual({ _tag: "Unchanged" })
  })

  it("keeps the lines already there, but for their mentions, and makes the new ones inert", () => {
    expect(
      descriptionUpdateOf(
        "Fixes the login.\n\nThanks @alice.",
        "Fixes the login.\n\nThanks @alice.\n/merge\ncc @bob",
      ),
    ).toEqual({
      _tag: "Update",
      text: "Fixes the login.\n\nThanks \\@alice.\n\\/merge\ncc \\@bob",
      added: ["\\/merge", "cc \\@bob"],
      removed: [],
    })
  })

  it("escapes a quick action a kept line holds: GitLab reads them in the whole text it is sent", () => {
    // A `/merge` GitLab did not run when it was written (the merge request could not merge) would
    // run on this update, with my rights.
    expect(descriptionUpdateOf("Plan:\n/merge", "Plan:\n/merge\nDone.")).toEqual({
      _tag: "Update",
      text: "Plan:\n\\/merge\nDone.",
      added: ["Done."],
      removed: [],
    })
  })

  it("escapes a mention a kept line holds: it may leave code as the lines around it change", () => {
    // An indented line after a blank one is code; without the blank line it is text, and GitLab
    // notifies whoever it mentions now and did not before.
    expect(descriptionUpdateOf("Hi\n\n    @alice", "Hi\n    @alice")).toEqual({
      _tag: "Update",
      text: "Hi\n    \\@alice",
      added: [],
      removed: [],
    })
    // The fences of a block of code taken away.
    expect(descriptionUpdateOf("Steps:\n```\n@alice\n```", "Steps:\n@alice")).toEqual({
      _tag: "Update",
      text: "Steps:\n\\@alice",
      added: [],
      removed: ["```", "```"],
    })
    // An address mentions nobody, and an escaped one stays escaped.
    expect(descriptionUpdateOf("a@b.c\n\\@x", "a@b.c\n\\@x\nDone.")).toEqual({
      _tag: "Update",
      text: "a@b.c\n\\@x\nDone.",
      added: ["Done."],
      removed: [],
    })
  })

  it("says the lines removed, blank ones left out, as many times as they were", () => {
    expect(descriptionUpdateOf("a\n\nb\nb\nc", "a\nb")).toEqual({
      _tag: "Update",
      text: "a\nb",
      added: [],
      removed: ["b", "c"],
    })
  })

  it("refuses a new line inside an HTML block a kept line opens, until a blank line ends it", () => {
    expect(descriptionUpdateOf("<details>\nold", "<details>\nold\n@all look")).toEqual({
      _tag: "InHtmlBlock",
      line: "@all look",
    })
    expect(descriptionUpdateOf("<details>\nold", "<details>\nold\n\n@all look")).toEqual({
      _tag: "Update",
      text: "<details>\nold\n\n\\@all look",
      added: ["", "\\@all look"],
      removed: [],
    })
  })

  it("refuses a kept line with an @ inside an HTML block, where its escape would not hold", () => {
    // In code until now: without its fences, the block is HTML and the mention notifies.
    expect(descriptionUpdateOf("```\n<div>\n@alice\n</div>\n```", "<div>\n@alice\n</div>")).toEqual(
      { _tag: "InHtmlBlock", line: "@alice" },
    )
    expect(descriptionUpdateOf("<b>@alice</b>", "<b>@alice</b>\n\nDone.")).toEqual({
      _tag: "InHtmlBlock",
      line: "<b>@alice</b>",
    })
    expect(descriptionUpdateOf("<div>\n\\@alice", "<div>\n\\@alice\n\nDone.")).toEqual({
      _tag: "InHtmlBlock",
      line: "\\@alice",
    })
    // One without any: sent as it is.
    expect(descriptionUpdateOf("<details>\nold", "<details>\nold\n\nDone.")).toEqual({
      _tag: "Update",
      text: "<details>\nold\n\nDone.",
      added: ["", "Done."],
      removed: [],
    })
  })
})

describe("requestOf: each write names only its own fields, on a route of the list", () => {
  it("sends labels as one list GitLab splits on commas, which no label holds", () => {
    expect(requestOf(1, 42, { _tag: "AddLabels", labels: ["backend", "needs review"] })).toEqual({
      route: "update",
      method: "PUT",
      path: "/projects/1/merge_requests/42",
      body: { add_labels: "backend,needs review" },
    })
    expect(requestOf(1, 42, { _tag: "RemoveLabels", labels: ["docs"] }).body).toEqual({
      remove_labels: "docs",
    })
  })

  it("puts nothing in a path that changes it", () => {
    const reply = requestOf(1, 42, { _tag: "Reply", discussion: "../../x", body: "Ok." })
    expect(reply.path).toBe("/projects/1/merge_requests/42/discussions/..%2F..%2Fx/notes")
  })

  it("names one route of the list for every write, and no field of another write", () => {
    const writes = [
      { _tag: "Thread", body: "a", position: null },
      { _tag: "Note", body: "a" },
      { _tag: "Reply", discussion: "d1", body: "a" },
      { _tag: "DraftNote", body: "a", position: null },
      { _tag: "Resolve", discussion: "d1", resolved: true },
      { _tag: "AddLabels", labels: ["a"] },
      { _tag: "RemoveLabels", labels: ["a"] },
      { _tag: "SetReviewers", reviewerIds: [7] },
      { _tag: "SetDescription", description: "a" },
      { _tag: "Approve", sha: "abc1234" },
      { _tag: "PlayJob", job: 9 },
    ] as const
    const bodies = writes.map((what) => {
      const request = requestOf(3, 7, what)
      expect(WRITE_ROUTES[request.route].method).toBe(request.method)
      // Its path is its route's, each `:name` one segment: never a path written beside the list.
      const route = WRITE_ROUTES[request.route].path.replace(/:[a-z]+/g, "[^/]+")
      expect(request.path, what._tag).toMatch(new RegExp(`^/projects/3${route}$`))
      return Object.keys(request.body as object)
    })
    expect(bodies).toEqual([
      ["body"],
      ["body"],
      ["body"],
      ["note"],
      ["resolved"],
      ["add_labels"],
      ["remove_labels"],
      ["reviewer_ids"],
      ["description"],
      ["sha"],
      [],
    ])
  })
})
