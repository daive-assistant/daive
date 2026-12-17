import { describe, expect, it } from "@effect/vitest"
import { answer, write } from "../src/sandbox/fake.ts"
import { FAKE_TOKEN, initialWorld } from "../src/sandbox/world.ts"

const world = initialWorld(Date.parse("2026-12-11T10:00:00Z"))
const NOW = "2026-12-11T12:00:00.000Z"
const DISCUSSIONS = "/api/v4/projects/team%2Fapi/merge_requests/42/discussions"

const asked = (method: string, url: string, body: unknown, token: string | null = FAKE_TOKEN) => ({
  method,
  url,
  token,
  host: "127.0.0.1:9",
  body,
})

/** `team/api!42` as the fake holds it in `on`. */
const mr42 = (on = world) => on.mergeRequests.find((one) => one.iid === 42 && one.projectId === 1)

/** The diff refs of `team/api!42`, as the plugin reads them before a comment on a line. */
const refsOf42 = () => {
  const body = answer(world, asked("GET", "/api/v4/projects/team%2Fapi/merge_requests/42", null))
    .body as { readonly diff_refs: Record<string, string> }
  return body.diff_refs
}

const post = (body: unknown, on = world) => write(on, asked("POST", DISCUSSIONS, body), NOW)

describe("the fake GitLab's threads (gitlab.post_review)", () => {
  it("starts a thread on the merge request, and one on a line of its diff", () => {
    const general = post({ body: "Thanks \\@ana." })
    expect(general.answer.status).toBe(201)
    expect(general.write?.kind).toBe("merge_request.discussion")
    expect(general.write?.body).toEqual({ body: "Thanks \\@ana." })
    expect(general.write?.mr.iid).toBe(42)
    const first = general.answer.body as {
      readonly id: string
      readonly notes: ReadonlyArray<{ readonly id: number; readonly body: string }>
    }
    expect(first.id).toMatch(/^[0-9a-f]{40}$/)
    expect(first.notes[0]?.id).toBe(world.nextId)
    expect(first.notes[0]?.body).toBe("Thanks \\@ana.")

    const onLine = post(
      {
        body: "This retry loops.",
        position: {
          position_type: "text",
          ...refsOf42(),
          old_path: "src/file-1.js",
          new_path: "src/file-1.js",
          new_line: 2,
        },
      },
      general.world ?? world,
    )
    expect(onLine.answer.status).toBe(201)
    expect(onLine.world?.nextId).toBe(world.nextId + 2)
    const mr = mr42(onLine.world ?? world)
    expect(mr?.updatedAt).toBe(NOW)
    expect(
      mr?.discussions.slice(-2).map((one) => [one.notes[0]?.path, one.notes[0]?.line]),
    ).toEqual([
      [null, null],
      ["src/file-1.js", 2],
    ])
    // Mine, unresolved, resolvable: a thread.
    expect(mr?.discussions.at(-1)?.notes[0]).toMatchObject({
      author: world.me,
      resolvable: true,
      resolved: false,
    })
    // What the plugin reads back: my notes, the second a DiffNote on its line.
    const read = answer(onLine.world ?? world, asked("GET", `${DISCUSSIONS}?per_page=100`, null))
      .body as ReadonlyArray<{ readonly notes: ReadonlyArray<Record<string, unknown>> }>
    const last = read.at(-1)?.notes[0]
    expect(last?.type).toBe("DiffNote")
    expect(last?.position).toMatchObject({ new_path: "src/file-1.js", new_line: 2 })
    // The other merge requests are as they were.
    expect(onLine.world?.mergeRequests.filter((one) => one !== mr)).toEqual(
      world.mergeRequests.filter((one) => one !== mr42()),
    )
  })

  it("refuses a position it cannot place, an empty text, and stale diff refs", () => {
    const refs = refsOf42()
    const at = (patch: Record<string, unknown>) =>
      post({
        body: "Ok.",
        position: { ...refs, new_path: "src/file-1.js", new_line: 2, ...patch },
      })
    expect(at({ new_path: "src/nope.js", old_path: "src/nope.js" }).answer.status).toBe(400)
    expect(at({ head_sha: "0".repeat(40) }).answer.status).toBe(400)
    expect(at({ new_line: 0 }).answer.status).toBe(400)
    expect(at({ new_line: null }).answer.status).toBe(400)
    expect(at({}).answer.status).toBe(201)
    for (const body of [{ body: "  " }, {}, null, "text"]) {
      const refused = post(body)
      expect(refused.answer.status).toBe(400)
      expect(refused.world).toBeNull()
      expect(refused.write).toBeUndefined()
    }
  })

  it("refuses a wrong token, a read-only one, and while it is down, recording nothing", () => {
    const status = (token: string | null, on = world) => {
      const written = write(on, asked("POST", DISCUSSIONS, { body: "Ok." }, token), NOW)
      expect(written.world).toBeNull()
      expect(written.write).toBeUndefined()
      return written.answer.status
    }
    expect(status("nope")).toBe(401)
    expect(status(null)).toBe(401)
    expect(status(FAKE_TOKEN, { ...world, scopes: ["read_api"] })).toBe(403)
    expect(status(FAKE_TOKEN, { ...world, down: true })).toBe(503)
  })

  it("takes no other write: a missing merge request, another route, another method", () => {
    const status = (method: string, url: string, body: unknown = { body: "Ok." }) => {
      const written = write(world, asked(method, url, body), NOW)
      expect(written.world).toBeNull()
      expect(written.write).toBeUndefined()
      return written.answer.status
    }
    expect(status("POST", "/api/v4/projects/team%2Fapi/merge_requests/999/discussions")).toBe(404)
    expect(status("POST", "/api/v4/projects/nobody%2Fnothing/merge_requests/42/discussions")).toBe(
      404,
    )
    expect(status("POST", "/api/v4/user")).toBe(404)
    expect(status("PUT", `${MR}/merge`)).toBe(405)
    expect(status("POST", `${MR}/unapprove`)).toBe(405)
    expect(status("POST", "/api/v4/projects/team%2Fapi/merge_requests")).toBe(405)
    expect(status("PUT", DISCUSSIONS)).toBe(405)
    expect(status("POST", "/api/v4/projects/team%2Fapi/pipelines/1/retry")).toBe(405)
    // A field of the merge request the plugin never changes, or two at once: refused.
    expect(status("PUT", MR, { state_event: "close" })).toBe(400)
    expect(status("PUT", MR, { title: "Mine now" })).toBe(400)
    expect(status("PUT", MR, { add_labels: "docs", description: "x" })).toBe(400)
    // A read still refuses every write.
    expect(answer(world, asked("POST", DISCUSSIONS, null)).status).toBe(405)
  })
})

const MR = "/api/v4/projects/team%2Fapi/merge_requests/42"
const MR41 = "/api/v4/projects/team%2Fapi/merge_requests/41"

/** `write` on the initial world, which must take it: its new world and what it recorded. */
const take = (method: string, url: string, body: unknown, on = world) => {
  const written = write(on, asked(method, url, body), NOW)
  expect(written.answer.status, JSON.stringify(written.answer.body)).toBeLessThan(300)
  if (written.world === null || written.write === undefined) throw new Error("not taken")
  return { world: written.world, write: written.write, body: written.answer.body }
}

/** `write` on the initial world, which must refuse it with `status`, changing nothing. */
const refuse = (status: number, method: string, url: string, body: unknown, on = world) => {
  const written = write(on, asked(method, url, body), NOW)
  expect(written.answer.status).toBe(status)
  expect(written.world).toBeNull()
  expect(written.write).toBeUndefined()
}

const mrOf = (on: typeof world, iid: number) =>
  on.mergeRequests.find((one) => one.iid === iid && one.projectId === 1)

/** What the plugin reads back of a merge request of `on`. */
const readBack = (on: typeof world, url: string) =>
  answer(on, asked("GET", url, null)).body as Record<string, unknown>

describe("the fake GitLab's other writes (the functions of the code I write)", () => {
  it("adds and removes labels it has, and shows them afterwards; refuses one it lacks", () => {
    const added = take("PUT", MR, { add_labels: "backend,docs" })
    expect(added.write.kind).toBe("merge_request.update")
    expect(readBack(added.world, MR).labels).toEqual(["backend", "docs"])
    expect(mrOf(added.world, 42)?.updatedAt).toBe(NOW)
    const removed = take("PUT", MR, { remove_labels: "docs" }, added.world)
    expect(readBack(removed.world, MR).labels).toEqual(["backend"])
    refuse(400, "PUT", MR, { add_labels: "nope" })
  })

  it("finds its labels and its users by name, as the plugin checks them", () => {
    const labels = answer(
      world,
      asked("GET", "/api/v4/projects/1/labels?search=back&include_ancestor_groups=true", null),
    ).body as ReadonlyArray<{ readonly name: string }>
    expect(labels.map((one) => one.name)).toEqual(["backend"])
    const users = answer(world, asked("GET", "/api/v4/users?username=Bob", null))
      .body as ReadonlyArray<{ readonly username: string }>
    expect(users.map((one) => one.username)).toEqual(["bob"])
    expect(answer(world, asked("GET", "/api/v4/users?username=zed", null)).body).toEqual([])
  })

  it("sets reviewers by id, keeps one on a single-reviewer world, refuses an unknown id", () => {
    const ids = (names: ReadonlyArray<string>) =>
      names.map((name) => {
        const [found] = answer(world, asked("GET", `/api/v4/users?username=${name}`, null))
          .body as ReadonlyArray<{ readonly id: number }>
        return found?.id
      })
    const both = take("PUT", MR, { reviewer_ids: ids(["alice", "bob"]) })
    expect(readBack(both.world, MR).reviewers).toMatchObject([
      { username: "alice" },
      { username: "bob" },
    ])
    const one = take(
      "PUT",
      MR,
      { reviewer_ids: ids(["alice", "bob"]) },
      {
        ...world,
        singleReviewer: true,
      },
    )
    expect(mrOf(one.world, 42)?.reviewers).toEqual(["alice"])
    refuse(400, "PUT", MR, { reviewer_ids: [123_456_789] })
  })

  it("comments, replies in a thread of the merge request, and refuses one of another", () => {
    const note = take("POST", `${MR}/notes`, { body: "Ok." })
    expect(note.write.kind).toBe("merge_request.note")
    expect(mrOf(note.world, 42)?.discussions.at(-1)?.notes[0]).toMatchObject({
      body: "Ok.",
      resolvable: false,
      author: world.me,
    })
    const reply = take("POST", `${MR41}/discussions/d7003/notes`, { body: "Done." })
    expect(reply.write.kind).toBe("merge_request.reply")
    const thread = mrOf(reply.world, 41)?.discussions.find((one) => one.id === "d7003")
    expect(thread?.notes.at(-1)).toMatchObject({ body: "Done.", resolvable: true })
    // A thread of !38 is not one of !41.
    refuse(404, "POST", `${MR41}/discussions/d7001/notes`, { body: "Done." })
    expect(answer(world, asked("GET", `${MR41}/discussions/d7001`, null)).status).toBe(404)
    expect(answer(world, asked("GET", `${MR41}/discussions/d7003`, null)).status).toBe(200)
  })

  it("keeps draft notes apart from the discussions, and gives them back", () => {
    const draft = take("POST", `${MR}/draft_notes`, { note: "Later." })
    expect(draft.write.kind).toBe("merge_request.draft_note")
    expect(mrOf(draft.world, 42)?.discussions).toEqual(mrOf(world, 42)?.discussions)
    const drafts = answer(draft.world, asked("GET", `${MR}/draft_notes`, null)).body
    expect(drafts).toMatchObject([{ note: "Later." }])
    refuse(400, "POST", `${MR}/draft_notes`, { note: " " })
  })

  it("resolves and reopens a thread; refuses a comment, which cannot be", () => {
    const resolved = take("PUT", `${MR41}/discussions/d7003`, { resolved: true })
    expect(resolved.write.kind).toBe("merge_request.discussion_resolved")
    const thread = (on: typeof world) => mrOf(on, 41)?.discussions.find((one) => one.id === "d7003")
    expect(thread(resolved.world)?.notes.every((one) => one.resolved)).toBe(true)
    const reopened = take("PUT", `${MR41}/discussions/d7003`, { resolved: false }, resolved.world)
    expect(thread(reopened.world)?.notes.some((one) => one.resolved)).toBe(false)
    refuse(400, "PUT", `${MR41}/discussions/c7010`, { resolved: true })
  })

  it("changes the description", () => {
    const changed = take("PUT", MR, { description: "New." })
    expect(readBack(changed.world, MR).description).toBe("New.")
  })

  it("approves at its head commit; refuses a stale one, and a second approval", () => {
    const sha = readBack(world, MR41.replace("41", "43")).sha as string
    const approved = take("POST", `${MR41.replace("41", "43")}/approve`, { sha })
    expect(approved.write.kind).toBe("merge_request.approve")
    expect(mrOf(approved.world, 43)?.approvedBy).toContain(world.me)
    refuse(409, "POST", `${MR41.replace("41", "43")}/approve`, { sha: "0".repeat(40) })
    refuse(401, "POST", `${MR41.replace("41", "43")}/approve`, { sha }, approved.world)
  })

  it("plays a manual job; refuses one that is not manual, and one it does not have", () => {
    const played = take("POST", "/api/v4/projects/1/jobs/6203/play", {})
    expect(played.write.kind).toBe("job.play")
    expect(played.write.mr.iid).toBe(38)
    expect(played.body).toMatchObject({ id: 6203, status: "pending" })
    expect(mrOf(played.world, 38)?.jobs.find((one) => one.id === 6203)?.status).toBe("pending")
    refuse(400, "POST", "/api/v4/projects/1/jobs/6201/play", {})
    refuse(404, "POST", "/api/v4/projects/1/jobs/1/play", {})
  })
})
