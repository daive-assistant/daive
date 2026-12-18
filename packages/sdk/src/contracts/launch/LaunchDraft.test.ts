import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import type { LaunchRequest } from "./Launch.ts"
import {
  changesOf,
  hereOf,
  LAUNCH_TARGETS_AT_MOST,
  LaunchDraft,
  requestsOf,
} from "./LaunchDraft.ts"
import { here, MR, review } from "./testFixtures.ts"

const session = { id: "s1", workspace: "api" }

const request = (id: string, inputs: LaunchRequest["inputs"] = {}): LaunchRequest => ({
  subject: here.subject,
  targets: { target: [{ kind: MR, id }] },
  inputs,
  workspace: "api",
  seen: `seen-${id}`,
  session: "s1",
})

const draft: LaunchDraft = {
  subject: here.subject,
  label: here.label,
  why: "Put the fix up for review.",
  asked: {
    inputs: { reviewer: "lea" },
    targets: [{ kind: MR, id: "42", label: "team/api!42" }],
  },
  planned: [
    {
      request: request("42", { reviewer: "lea" }),
      placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/code/api" },
    },
  ],
  outside: false,
}

describe("a launch Claude drafts", () => {
  it("makes one request per target, in the session's workspace, from the session", () => {
    const targets = [
      { kind: MR, id: "42", label: "team/api!42" },
      { kind: MR, id: "43", label: "team/api!43" },
    ]
    const requests = requestsOf(review, targets, { note: "x" }, session)
    assert.lengthOf(requests, 2)
    assert.deepStrictEqual(requests[1], {
      subject: review.subject,
      targets: { [Object.keys(requests[1]?.targets ?? {})[0] ?? ""]: [{ kind: MR, id: "43" }] },
      inputs: { note: "x" },
      workspace: "api",
      seen: "",
      session: "s1",
    })
    // No target: one request, which the plan then says needs one.
    assert.deepStrictEqual(requestsOf(review, [], {}, session)[0]?.targets, {})
  })

  it("tells nothing when I changed nothing", () => {
    assert.deepStrictEqual(changesOf(draft, [request("42", { reviewer: "lea" })]), [])
  })

  it("tells each input and the targets I changed, by their labels", () => {
    assert.deepStrictEqual(changesOf(draft, [request("43", { reviewer: "max" })]), [
      { what: "reviewer", from: "lea", to: "max" },
      { what: "targets", from: ["team/api!42"], to: [`${MR}:43`] },
    ])
    // A target I picked, named by the run that took it.
    const labels = new Map([[`${MR}:43`, "team/api!43"]])
    assert.deepStrictEqual(changesOf(draft, [request("43", { reviewer: "lea" })], { labels }), [
      { what: "targets", from: ["team/api!42"], to: ["team/api!43"] },
    ])
  })

  it("tells the workspace I picked for a draft that had none", () => {
    const none: LaunchDraft = { ...draft, planned: [] }
    assert.deepStrictEqual(changesOf(none, [request("42", { reviewer: "lea" })]), [
      { what: "workspace", from: null, to: "api" },
    ])
    // The session's own workspace, which the draft would have taken: not a change of mine.
    assert.deepStrictEqual(
      changesOf(none, [request("42", { reviewer: "lea" })], { workspace: "api" }),
      [],
    )
  })

  it("keeps Claude's words short and its targets few", () => {
    const decode = Schema.decodeUnknownExit(LaunchDraft)
    const encoded = Schema.encodeSync(LaunchDraft)(draft)
    assert.isTrue(decode({ ...encoded, why: "x".repeat(301) })._tag === "Failure")
    const many = Array.from({ length: LAUNCH_TARGETS_AT_MOST + 1 }, (_, n) => ({
      kind: MR,
      id: String(n),
      label: `!${n}`,
    }))
    assert.isTrue(
      decode({ ...encoded, asked: { ...encoded.asked, targets: many } })._tag === "Failure",
    )
    assert.isTrue(decode(encoded)._tag === "Success")
  })

  it("places `Here` in the session's worktree, else its workspace's folder", () => {
    assert.isUndefined(hereOf({ workspace: null, worktree: null }))
    assert.deepStrictEqual(hereOf({ workspace: "api", worktree: null }), {
      workspace: "api",
      checkout: { _tag: "Main" },
    })
    assert.deepStrictEqual(
      hereOf({ workspace: "api", worktree: { path: "/w", branch: "feat/a", owned: true } }),
      { workspace: "api", checkout: { _tag: "Existing", branch: "feat/a", path: "/w" } },
    )
  })
})
