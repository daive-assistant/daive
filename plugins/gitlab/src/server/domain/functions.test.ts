import { describe, expect, it } from "@effect/vitest"
import type { PipelineJob } from "../../shared/model.ts"
import {
  descriptionUpdateOf,
  isDiscussionId,
  jobOf,
  labelsInputOf,
  PLAYABLE,
  usernamesInputOf,
} from "./functions.ts"
import { inertOf } from "./inert.ts"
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
    expect(jobOf(jobs, "deploy-review", PLAYABLE)).toEqual({ _tag: "Job", job: jobs[2] })
    expect(jobOf(jobs, " 4 ", PLAYABLE)).toEqual({ _tag: "Job", job: jobs[3] })
  })

  it("refuses a name that matches several, one that is not manual, one it lacks", () => {
    expect(jobOf(jobs, "smoke", PLAYABLE)).toEqual({ _tag: "Several", jobs: [jobs[1], jobs[3]] })
    expect(jobOf(jobs, "build", PLAYABLE)).toEqual({ _tag: "WrongStatus", job: jobs[0] })
    expect(jobOf(jobs, "2", PLAYABLE)).toEqual({ _tag: "WrongStatus", job: jobs[1] })
    expect(jobOf(jobs, "release")).toEqual({ _tag: "Unknown" })
    expect(jobOf(jobs, "99")).toEqual({ _tag: "Unknown" })
    expect(jobOf([], "deploy-review")).toEqual({ _tag: "Unknown" })
  })
})

describe("descriptionUpdateOf: a description written over the one read", () => {
  it("sends nothing when nothing changed, whatever the line ends", () => {
    expect(descriptionUpdateOf("a\nb", "a\r\nb")).toEqual({ _tag: "Unchanged" })
  })

  it("sends the lines already there as they are, and makes the new ones inert", () => {
    expect(
      descriptionUpdateOf(
        "Fixes the login.\n\nThanks @alice.",
        "Fixes the login.\n\nThanks @alice.\n/merge\ncc @bob",
      ),
    ).toEqual({
      _tag: "Update",
      text: "Fixes the login.\n\nThanks @alice.\n\\/merge\ncc \\@bob",
      added: ["\\/merge", "cc \\@bob"],
      removed: [],
    })
  })

  const sentOver = (current: string, wanted: string) => {
    const update = descriptionUpdateOf(current, wanted)
    return update._tag === "Update" ? update.text : update
  }

  it("leaves alone a mention that notified already, whatever changes around it", () => {
    const current =
      "Reviewers:\n- @alice\n- [ ] tests (@team/back-end, @bob.l)\n1. @first_last: docs"
    expect(sentOver(current, `${current}\n- [x] done`)).toBe(`${current}\n- [x] done`)
    // Even where the new lines would have put it in code.
    expect(sentOver("cc @alice", "```\ncc @alice\n```")).toBe("```\ncc @alice\n```")
    expect(sentOver("cc @alice", "See `\ncc @alice")).toBe("See `\ncc @alice")
  })

  it("leaves alone a whole block that did not change: code, links, HTML, comments", () => {
    for (const block of [
      "Run `@alice` then\n[ask @bob](https://example.com/@bob).",
      "```ts\n/** @param a */\n\n/usr/bin/env\n```",
      "- a list\n\n      @indented\n\n  ```\n  @decorated\n  ```",
      "<!-- @reviewers: fill this\n\n/label ~bug is for GitLab\n-->",
      "<details><summary>@alice wrote</summary>\n@bob\n</details>",
      "> @alice said\n> `<T>` and <https://example.com>",
    ]) {
      const current = `Before\n\n${block}\n\nAfter @zoe`
      const wanted = `New @dan\n\nBefore, changed\n\n${block}\n\nAfter @zoe\n\nMore @eve`
      const inert = block.replace("\n/label", "\n\\/label")
      expect(sentOver(current, wanted), block).toBe(
        `New \\@dan\n\nBefore, changed\n\n${inert}\n\nAfter @zoe\n\nMore \\@eve`,
      )
    }
  })

  it("keeps the lines of a closed block of code when others of it change", () => {
    expect(sentOver("```\n@Input() a\n/b\nc\n```", "```\n@Input() a\n/b\nd\n```")).toBe(
      "```\n@Input() a\n/b\nd\n```",
    )
  })

  it("escapes a mention that was not one, once what kept it quiet may be gone", () => {
    for (const [current, wanted, sent] of [
      // A fence closed sooner, opened later, or never closed.
      ["```\na\n@alice\n```", "```\na\n```\n@alice\n```", "```\na\n```\n\\@alice\n```"],
      [
        "```\n\n@alice\n\n```",
        "```\n```\n\n@alice\n\n```\n```",
        "```\n```\n\n\\@alice\n\n```\n```",
      ],
      // A code span that a new line above pairs otherwise.
      ["`@alice`", "`\n`@alice`", "`\n`\\@alice`"],
      // A link whose definition is gone.
      ["[@alice][x]\n\n[x]: https://example.com", "[@alice][x]\n\nx", "[\\@alice][x]\n\nx"],
      // A footnote nothing referred to: GitLab did not show it.
      ["a\n\n[^1]: @alice", "a[^1]\n\n[^1]: @alice", "a[^1]\n\n[^1]: ./\\@alice"],
      ["[^1]: n\n\n    x\ncc @alice", "x\ncc @alice", "x\ncc \\@alice"],
      // Front matter that is no longer closed.
      ["---\na: 1\n\n@alice\n\n---", "---\na: 1\n\n@alice", "---\na: 1\n\n\\@alice"],
      // A cell past the columns of its table is not shown.
      ["|a|\n|-|\n|b| @alice |", "|a|c|\n|-|-|\n|b| @alice |", "|a|c|\n|-|-|\n|b| \\@alice |"],
      // Math over several blocks.
      ["$$\n\n@alice\n\n$$", "\n\n@alice\n\n", "\n\n\\@alice\n\n"],
      // A name that a new line would shorten: `_a @al_` is `@al`.
      ["b @al_", "_a\nb @al_", "_a\nb \\@al_"],
    ] as const) {
      expect(sentOver(current, wanted), current).toBe(sent)
    }
  })

  it("escapes a mention below what it does not follow, though it may not have had to", () => {
    expect(sentOver("a\n\n<table>\n\n@alice", "b\n\n<table>\n\n@alice")).toBe(
      "b\n\n<table>\n\n\\@alice",
    )
    // The image of a link is no concern of it.
    const badge = '<a href="https://e.org/a?b=1&c=2"><img src="https://e.org/i.png"></a>'
    expect(sentOver(`a\n\n${badge}`, `b\n\n${badge}`)).toBe(`b\n\n${badge}`)
    // A tag closed there may now close one left open above: the address is then a name.
    expect(sentOver("> by</b>@al", "x <b>\n\n> by</b>@al")).toBe("x <b>\n\n> by</b>\\@al")
  })

  it("leaves alone what stands above all that changed, however it is read", () => {
    const table = "<table>\n<tr><td>@alice</td></tr>\n</table>\n\n- **@bob**: api\n- `x` by @carol"
    expect(sentOver(table, `${table}\n\nDone, @dan.`)).toBe(`${table}\n\nDone, \\@dan.`)
    // But not where a line below may change it: a comment closed now, math, a description's term.
    for (const [current, wanted, sent] of [
      ["<!-- a\n\n@alice", "<!-- a\n\n@alice\n\n-->\n\nb", "<!-- a\n\n@alice\n\n-->\n\nb"],
      ["x <!-- a\n\n@alice_", "x <!-- a\n\n@alice_\n\n-->", "x <!-- a\n\n\\@alice_\n\n-->"],
      ["$$\n\n@alice_", "$$\n\n@alice_\n\n$$", "$$\n\n\\@alice_\n\n$$"],
      // Left open, a tag that makes text of the code after it: the code added is inert all the same.
      ["a <select>", "a <select>\n\n`@bob`", "a \\<select>\n\n`\\@bob`"],
      // So deep that GitLab gave up, and mentioned nobody.
      [`cc @alice\n\n${"<b>".repeat(4100)}`, "cc @alice\n\nDone", "cc \\@alice\n\nDone"],
    ] as const) {
      expect(sentOver(current, wanted), current).toBe(sent)
    }
  })

  it("leaves alone a name in bold, quoted or struck in plain text", () => {
    expect(sentOver("- **@alice**: api\n- ~~@bob~~", "- **@alice**: api\n- new\n- ~~@bob~~")).toBe(
      "- **@alice**: api\n- new\n- ~~@bob~~",
    )
  })

  it("wakes no mention up through code that GitLab renders as a table", () => {
    const table = (language: string, name: string) =>
      `\`\`\`${language}\n{"markdown":true,"items":[\n{"a":"${name}"}\n]}\n\`\`\``
    // Its language is new: it says no more than the code it is.
    expect(sentOver(table("json", "@alice"), table("json:table", "@alice"))).toBe(
      table("json", "@alice"),
    )
    expect(sentOver("Fix.", `Fix.\n\n${table("json:table", "\\u0040alice")}`)).toBe(
      `Fix.\n\n${table("json", "\\u0040alice")}`,
    )
  })

  it("escapes what a block left open, or read over a blank line, kept from mentioning", () => {
    for (const current of [
      '<span class="idiff">\n\n@alice',
      "x <a>\\</a>\n\n@alice",
      "x \\<!-- <pre> -->\n\n@alice",
      "[a](b<!--) <pre> -->\n\n@alice",
      "\uFEFF\n---\n\n@alice\n\n---",
    ]) {
      expect(sentOver(current, "Fixed.\n\n@alice"), current).toBe("Fixed.\n\n\\@alice")
    }
    expect(sentOver("Term\n\n:      @alice", "# Term\n\n:      @alice")).toBe(
      "# Term\n\n:      \\@alice",
    )
  })

  it("answers at once, however long and hostile the description", () => {
    const long = 99_000
    const fill = (part: string) => part.repeat(Math.floor(long / part.length))
    for (const text of [
      `- a${"\n".repeat(40_000)}  b @alice`,
      fill("a\n\n"),
      fill("\n"),
      `${fill("\\")}@alice`,
      fill("[x]: "),
      fill("]:%"),
      fill("|%a"),
      `href=${" ".repeat(long)}`,
      `]:${" ".repeat(long)}`,
      `\`\`\`${"a".repeat(long)}`,
      fill("> "),
      fill("```\n"),
      fill("<a "),
      fill("@a "),
      fill("](\n"),
      fill("[["),
      fill("|@"),
      fill("[[a|\n"),
      `](${" ".repeat(long)}`,
      fill("- [^a]: "),
      fill("<!--\n"),
      fill("  ```\n"),
    ]) {
      const started = performance.now()
      inertOf(text)
      descriptionUpdateOf(text, `b\n${text}\nc`)
      descriptionUpdateOf("a", text)
      // Linear, it takes some tens of milliseconds; quadratic, it takes minutes.
      expect(performance.now() - started, JSON.stringify(text.slice(0, 12))).toBeLessThan(5_000)
    }
  })

  it("refuses a new line in HTML that lasts past a blank line", () => {
    expect(descriptionUpdateOf("<pre>\n\na", "<pre>\n\na\n\n@all")).toEqual({
      _tag: "InHtmlBlock",
      line: "@all",
    })
    expect(sentOver("<pre>a</pre>\nb", "<pre>a</pre>\nb\nc @all")).toBe("<pre>a</pre>\nb\nc \\@all")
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
    // The block goes on over the blank line: a new line there is refused, whatever it says.
    expect(descriptionUpdateOf("<pre>\n@alice", "<pre>\n@alice\n\nDone.")).toEqual({
      _tag: "InHtmlBlock",
      line: "Done.",
    })
    // A tag there would make text of the code below, where an escape shows and the name is live.
    expect(descriptionUpdateOf("`a`\n\n<tr><select>", "<tr><select>\n\n`@bob`")).toEqual({
      _tag: "InHtmlBlock",
      line: "<tr><select>",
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
