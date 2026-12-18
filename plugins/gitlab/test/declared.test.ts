import { noticeKey } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { GitLabPlugin } from "../src/shared/plugin.ts"

describe("what GitLab declares in its handle", () => {
  it("keeps the names of its notices, so that one I turned off stays off", () => {
    // The keys Settings › Notifications kept before the handle: a muted one is muted by its key.
    const muted = [
      "ready",
      "pipelineFailed",
      "pipelinePassed",
      "conflicts",
      "toReview",
      "newThreads",
      "threadReplied",
      "commitsPushed",
      "approved",
      "merged",
      "closed",
    ].map((kind) => noticeKey("gitlab", kind))
    assert.deepStrictEqual(
      GitLabPlugin.declared.notices.map((one) => noticeKey(GitLabPlugin.id, one.kind)),
      muted,
    )
    assert.deepStrictEqual(
      Object.fromEntries(GitLabPlugin.declared.notices.map((one) => [one.kind, one.level])),
      {
        ready: "success",
        pipelineFailed: "error",
        pipelinePassed: "success",
        conflicts: "attention",
        toReview: "attention",
        newThreads: "attention",
        threadReplied: "attention",
        commitsPushed: "info",
        approved: "success",
        merged: "success",
        closed: "info",
      },
    )
  })

  it("records each event about a merge request, by the name it had", () => {
    assert.deepStrictEqual(
      GitLabPlugin.declared.events.map((one) => [one.name, one.entity, one.required ?? []]),
      [
        ["merge_request.ready", "merge_request", []],
        ["merge_request.pipelineFailed", "merge_request", ["pipeline"]],
        ["merge_request.pipelinePassed", "merge_request", ["pipeline"]],
        ["merge_request.pipelineFinished", "merge_request", ["pipeline"]],
        ["merge_request.conflicts", "merge_request", []],
        ["merge_request.toReview", "merge_request", []],
        ["merge_request.newThreads", "merge_request", ["count"]],
        ["merge_request.threadReplied", "merge_request", ["discussion", "threads", "count"]],
        ["merge_request.commitsPushed", "merge_request", ["from", "to"]],
        ["merge_request.approved", "merge_request", []],
        ["merge_request.merged", "merge_request", []],
        ["merge_request.closed", "merge_request", []],
      ],
    )
  })
})
