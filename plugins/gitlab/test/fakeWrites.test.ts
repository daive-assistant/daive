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
    const status = (method: string, url: string) => {
      const written = write(world, asked(method, url, { body: "Ok." }), NOW)
      expect(written.world).toBeNull()
      expect(written.write).toBeUndefined()
      return written.answer.status
    }
    expect(status("POST", "/api/v4/projects/team%2Fapi/merge_requests/999/discussions")).toBe(404)
    expect(status("POST", "/api/v4/projects/nobody%2Fnothing/merge_requests/42/discussions")).toBe(
      404,
    )
    expect(status("POST", "/api/v4/user")).toBe(404)
    expect(status("POST", "/api/v4/projects/team%2Fapi/merge_requests/42/notes")).toBe(405)
    expect(status("POST", "/api/v4/projects/team%2Fapi/merge_requests/42/approve")).toBe(405)
    expect(status("PUT", "/api/v4/projects/team%2Fapi/merge_requests/42")).toBe(405)
    expect(status("POST", "/api/v4/projects/team%2Fapi/merge_requests")).toBe(405)
    expect(status("PUT", DISCUSSIONS)).toBe(405)
    expect(status("POST", "/api/v4/projects/team%2Fapi/pipelines/1/retry")).toBe(405)
    // A read still refuses every write.
    expect(answer(world, asked("POST", DISCUSSIONS, null)).status).toBe(405)
  })
})
