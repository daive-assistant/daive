import { describe, expect, it } from "@effect/vitest"
import type { Discussion } from "../../shared/model.ts"
import { inertOf, nameableInText, textAboutFile } from "./inert.ts"
import { diffRefsOf } from "./rest.ts"
import { positionOf, reviewPlanOf, reviewPreviewTextOf } from "./review.ts"
import { diffRefsValueOf, threadValuesOf } from "./values.ts"
import { requestOf } from "./writes.ts"

describe("inertOf: what Daive posts acts with nobody's rights", () => {
  it("escapes quick actions, mentions and HTML blocks, and nothing else", () => {
    expect(inertOf("/approve")).toBe("\\/approve")
    expect(inertOf("Done.\n  /merge\nok")).toBe("Done.\n  \\/merge\nok")
    expect(inertOf("Thanks @ana, and @team/backend (@bob.l).")).toBe(
      "Thanks \\@ana, and \\@team/backend (\\@bob.l).",
    )
    expect(inertOf("@all")).toBe("\\@all")
    expect(inertOf("cc @.dotted, _@ana_")).toBe("cc \\@.dotted, _\\@ana_")
    expect(inertOf("&#64;all ping, &#064;ana, &#x40;ana, &#X040;bob, &commat;ana")).toBe(
      "\\@all ping, \\@ana, \\@ana, \\@bob, \\@ana",
    )
    expect(inertOf("@&#97;ll ping, &#64;&#97;ll, @\\.dotted, @ alone")).toBe(
      "\\@&#97;ll ping, \\@&#97;ll, \\@\\.dotted, \\@ alone",
    )
    expect(inertOf("me@example.com, me&#64;example.com, \\@ana, a / b, &amp;#64;ana")).toBe(
      "me@example.com, me@example.com, \\@ana, a / b, &amp;#64;ana",
    )
    expect(inertOf("<details>\n@all\n</details>\n> <div>\n- <!-- x -->\n 1. <p>\na <b>")).toBe(
      "\\<details>\n\\@all\n\\</details>\n> \\<div>\n- \\<!-- x -->\n 1. \\<p>\na <b>",
    )
    // Where a link goes, a backslash is lost: it goes to no name.
    expect(inertOf("[x](@ana) [x](<%40ana>) [x](\n&#64ana)")).toBe(
      "[x](./\\@ana) [x](<./%40ana>) [x](\n./\\@ana)",
    )
    expect(inertOf("[x]: @ana\n[[@ana]] [[x|@ana]] [[ %40ana]]")).toBe(
      "[x]: ./\\@ana\n\\[[\\@ana]] \\[[x|\\@ana]] \\[[ %40ana]]",
    )
    expect(inertOf("a [[1, 2], [3]] [[page]] | [x](https://e.org/%40ana) |")).toBe(
      "a [[1, 2], [3]] [[page]] | [x](https://e.org/%40ana) |",
    )
    // Split over lines, in a quote too, or written for GitLab to read it a second time.
    expect(inertOf("> [x](\n> @ana)\n\n[x](< %40ana>) [x]\\(%40ana) [x]&#40;%40ana)")).toBe(
      "> [x](\n> ./\\@ana)\n\n[x](< ./%40ana>) [x]\\(./%40ana) [x]&#40;./%40ana)",
    )
    // Tags that make text of the code after them, or code, or a link, of what they say.
    expect(
      inertOf('a <select> `@ana`\na <a href="%40ana">x</a> <pre lang="json:table"> <b>x</b> <kbd>'),
    ).toBe(
      'a \\<select> `\\@ana`\na \\<a href="%40ana">x</a> \\<pre lang="json:table"> <b>x</b> <kbd>',
    )
    expect(inertOf("`Map<string, Title>` \\<select> \\\\<select>")).toBe(
      "`Map<string, Title>` \\<select> \\\\\\<select>",
    )
    // The title of an alert loses it too, and code rendered as a table may write it otherwise.
    expect(inertOf("> [!NOTE] cc @ana\n> [!TIP]\n> ok")).toBe(
      "> \\[!NOTE] cc \\@ana\n> [!TIP]\n> ok",
    )
    expect(inertOf("```json:table\n{}\n```")).toBe("```json\n{}\n```")
    // A block of HTML in a note, a description or a drawn table.
    expect(inertOf("[^1]: <div>\n: <div>\n+---+\n| <div> |")).toBe(
      "[^1]: ./\\<div>\n: \\<div>\n\\+---+\n| <div> |",
    )
    expect(inertOf("\\\\@ana")).toBe("\\\\\\@ana")
    expect(inertOf("```suggestion\n/** @param retries */\n```")).toBe(
      "```suggestion\n\\/** \\@param retries */\n```",
    )
  })

  it("names a file in code only when no backtick or line break can break out of it", () => {
    expect(nameableInText("src/a.ts")).toBe(true)
    expect(nameableInText("src/a`b.ts")).toBe(false)
    expect(nameableInText("src/a\n/approve")).toBe(false)
    expect(nameableInText("src/a\r.ts")).toBe(false)
    expect(textAboutFile("src/a.ts", "Rename it?")).toBe("`src/a.ts`\n\nRename it?")
  })
})

describe("the plan of gitlab.post_review", () => {
  const comments = [
    { id: "1", body: "  This retry loops forever, @ana.  ", file: "src/retry.ts", line: 12 },
    {
      id: "2",
      body: "Posted already.",
      url: "https://gitlab.example.com/team/api/-/merge_requests/42#note_1",
    },
    { id: "3", body: "Rename this file?", file: "src/old.ts", line: null, url: "" },
    { id: "4", body: "/approve" },
  ]

  it("posts what has no url yet, each as GitLab gets it, and counts what it skips", () => {
    const plan = reviewPlanOf(comments)
    expect(plan).toEqual({
      _tag: "Plan",
      alreadyPosted: 1,
      comments: [
        {
          id: "1",
          text: "This retry loops forever, \\@ana.",
          position: { file: "src/retry.ts", line: 12 },
        },
        { id: "3", text: "`src/old.ts`\n\nRename this file?", position: null },
        { id: "4", text: "\\/approve", position: null },
      ],
    })
    if (plan._tag !== "Plan") return
    // The preview is the text that leaves, each line comment under its place.
    expect(reviewPreviewTextOf(plan.comments)).toBe(
      [
        "`src/retry.ts:12`\n\nThis retry loops forever, \\@ana.",
        "`src/old.ts`\n\nRename this file?",
        "\\/approve",
      ].join("\n\n---\n\n"),
    )
    expect(reviewPreviewTextOf([])).toBeNull()
  })

  it("sends exactly what the preview shows", () => {
    const plan = reviewPlanOf(comments)
    if (plan._tag !== "Plan") throw new Error("a plan")
    const refs = { baseSha: "b", startSha: "s", headSha: "h" }
    const sent = plan.comments.map((comment) =>
      String(
        requestOf(1, 42, {
          _tag: "Thread",
          body: comment.text,
          position: positionOf(comment, refs),
        }).body.body,
      ),
    )
    const preview = reviewPreviewTextOf(plan.comments) ?? ""
    for (const body of sent) expect(preview).toContain(body)
    // A mention or a quick action never leaves as one.
    expect(sent.some((body) => /(^|[^\\])@ana/.test(body))).toBe(false)
    expect(sent.some((body) => /^\//m.test(body))).toBe(false)
  })

  it("leaves nothing to post once every item has its url", () => {
    expect(reviewPlanOf([{ id: "1", body: "Ok.", url: "https://x.example/1" }])).toEqual({
      _tag: "Plan",
      comments: [],
      alreadyPosted: 1,
    })
    expect(reviewPlanOf([])).toEqual({ _tag: "Plan", comments: [], alreadyPosted: 0 })
    expect(reviewPlanOf(null)).toEqual({ _tag: "Plan", comments: [], alreadyPosted: 0 })
  })

  it("refuses, before anything leaves, an item it cannot post as it is", () => {
    const reason = (items: unknown) => {
      const plan = reviewPlanOf(items as never)
      return plan._tag === "Invalid" ? plan.reason : null
    }
    expect(reason([{ id: "1", body: "   " }])).toBe("Comment 1 has no text.")
    expect(reason([{ body: "" }])).toBe("Item 0 has no text.")
    expect(reason(["text"])).toBe("Item 0 is not an object.")
    expect(reason([{ id: "1", body: "Ok.", line: 3 }])).toContain("no file")
    expect(reason([{ id: "1", body: "Ok.", file: "a.ts", line: 0 }])).toContain("not a line number")
    expect(reason([{ id: "1", body: "Ok.", file: "a.ts", line: 2.5 }])).toContain(
      "not a line number",
    )
    expect(reason([{ id: "1", body: "Ok.", file: "a`b.ts" }])).toContain("cannot name its file")
    // One bad item stops the whole review: nothing of it leaves.
    expect(
      reason([
        { id: "1", body: "Ok." },
        { id: "2", body: "" },
      ]),
    ).toBe("Comment 2 has no text.")
  })

  it("positions a line comment against the diff refs, the others on the merge request", () => {
    const refs = { baseSha: "b", startSha: "s", headSha: "h" }
    expect(positionOf({ id: "1", text: "Ok.", position: { file: "a.ts", line: 3 } }, refs)).toEqual(
      {
        position_type: "text",
        base_sha: "b",
        start_sha: "s",
        head_sha: "h",
        old_path: "a.ts",
        new_path: "a.ts",
        new_line: 3,
      },
    )
    expect(positionOf({ id: "2", text: "Ok.", position: null }, refs)).toBeNull()
    expect(
      positionOf({ id: "3", text: "Ok.", position: { file: "a.ts", line: 3 } }, null),
    ).toBeNull()
  })
})

const person = (username: string) => ({ username, name: username, avatarUrl: null })
const note = (id: number, author: string, body: string, more = {}) => ({
  id,
  author: person(author),
  body,
  createdAt: "2026-12-01T10:00:00Z",
  editedAt: null,
  internal: false,
  url: `https://gitlab.example.com/team/api/-/merge_requests/42#note_${id}`,
  cut: false,
  ...more,
})
const discussion = (patch: Partial<Discussion>): Discussion => ({
  id: "d1",
  kind: "thread",
  resolved: false,
  resolvedBy: null,
  resolvedAt: null,
  position: null,
  outdated: false,
  notes: [],
  ...patch,
})

describe("the typed read of a merge request", () => {
  it("gives threads and comments by their first note, GitLab's activity left out", () => {
    expect(
      threadValuesOf([
        discussion({
          position: { path: "src/a.ts", line: 27, removed: false },
          notes: [note(1, "bob", "Why?"), note(2, "camille", "Fixed.")],
        }),
        discussion({ id: "c2", kind: "comment", notes: [note(3, "ana", "Good catch.")] }),
        discussion({ id: "s3", kind: "activity", notes: [note(4, "camille", "added 1 commit")] }),
      ]),
    ).toEqual([
      {
        id: "d1",
        body: "Why?",
        author: "bob",
        file: "src/a.ts",
        line: 27,
        resolved: false,
        replies: ["@camille: Fixed."],
        url: "https://gitlab.example.com/team/api/-/merge_requests/42#note_1",
      },
      {
        id: "c2",
        body: "Good catch.",
        author: "ana",
        file: null,
        line: null,
        resolved: false,
        replies: [],
        url: "https://gitlab.example.com/team/api/-/merge_requests/42#note_3",
      },
    ])
  })

  it("reads the diff refs only once GitLab computed them all", () => {
    const raw = (diff_refs: unknown) => ({ diff_refs }) as never
    expect(diffRefsOf(raw({ base_sha: "b", start_sha: "s", head_sha: "h" }))).toEqual({
      baseSha: "b",
      startSha: "s",
      headSha: "h",
    })
    expect(diffRefsOf(raw({ base_sha: null, start_sha: "s", head_sha: "h" }))).toBeNull()
    expect(diffRefsOf(raw(null))).toBeNull()
    expect(diffRefsOf({} as never)).toBeNull()
    expect(diffRefsValueOf({ baseSha: "b", startSha: "s", headSha: "h" })).toEqual({
      base_sha: "b",
      start_sha: "s",
      head_sha: "h",
    })
    expect(diffRefsValueOf(null)).toBeNull()
  })
})
