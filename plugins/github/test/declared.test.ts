import { assert, describe, it } from "@effect/vitest"
import { GitHubPlugin } from "../src/shared/plugin.ts"

describe("what GitHub declares in its handle", () => {
  it("tells each event with a notice of its own name, once", () => {
    // The names Settings › Notifications keeps: a muted notice is muted by it.
    assert.deepStrictEqual(
      Object.fromEntries(GitHubPlugin.declared.notices.map((one) => [one.kind, one.level])),
      {
        ready: "success",
        checksFailed: "error",
        checksPassed: "success",
        conflicts: "attention",
        toReview: "attention",
        newThreads: "attention",
        threadReplied: "attention",
        commitsPushed: "info",
        approved: "success",
        changesRequested: "attention",
        merged: "success",
        closed: "info",
        issueAssigned: "attention",
        issueCommented: "info",
        issueClosed: "info",
        issueReopened: "attention",
      },
    )
    assert.strictEqual(GitHubPlugin.events.issue.closed.notice, "issueClosed")
    assert.strictEqual(GitHubPlugin.events.pull_request.closed.notice, "closed")
  })

  it("records references and states only: no field may hold a text someone wrote", () => {
    assert.deepStrictEqual(
      GitHubPlugin.declared.events.map((one) => [
        one.name,
        one.entity,
        Object.keys(one.fields ?? {}),
      ]),
      [
        ["pull_request.ready", "pull_request", []],
        ["pull_request.checksFailed", "pull_request", ["failed"]],
        ["pull_request.checksPassed", "pull_request", []],
        ["pull_request.checksFinished", "pull_request", ["checks"]],
        ["pull_request.conflicts", "pull_request", []],
        ["pull_request.toReview", "pull_request", []],
        ["pull_request.newThreads", "pull_request", ["count"]],
        ["pull_request.threadReplied", "pull_request", ["thread", "threads", "count"]],
        ["pull_request.commitsPushed", "pull_request", ["from", "to", "commits"]],
        ["pull_request.approved", "pull_request", []],
        ["pull_request.changesRequested", "pull_request", []],
        ["pull_request.merged", "pull_request", []],
        ["pull_request.closed", "pull_request", []],
        ["issue.assigned", "issue", []],
        ["issue.commented", "issue", ["count"]],
        ["issue.closed", "issue", []],
        ["issue.reopened", "issue", []],
        ["issue.changed", "issue", []],
      ],
    )
  })
})
