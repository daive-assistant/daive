import { describe, expect, it } from "vitest"
import { WorkflowsMessages } from "../messages.ts"
import { adviceOf, issuesOf } from "./check.ts"
import { printDocument, type WorkflowDocument } from "./document.ts"
import { catalog } from "./testFixtures.ts"
import { approvedWrites, documentDigest, needsApproval, withWrite, writesOf } from "./writes.ts"

const POST = "gitlab.post_review"

const DOCUMENT: WorkflowDocument = {
  version: 1,
  label: "Post",
  bindings: [{ kind: "gitlab.merge_request" }],
  steps: [
    { id: "ci", kind: "function", function: "gitlab.get_pipeline" },
    { id: "sure", kind: "ask", question: "Post?" },
    { id: "post", kind: "function", function: POST, inputs: { comments: [] } },
    { id: "again", kind: "function", function: POST, inputs: { comments: [] } },
  ],
}
const ALLOWED = withWrite(DOCUMENT, POST, true)

describe("the writes of a workflow", () => {
  it("lists each write once, never a read, and one still allowed that no step makes", () => {
    const shown = (document: WorkflowDocument) =>
      writesOf(document, catalog).map((one) => [one.id, one.allowed])
    expect(shown(DOCUMENT)).toEqual([[POST, false]])
    expect(shown(ALLOWED)).toEqual([[POST, true]])
    expect(shown({ ...ALLOWED, steps: [] })).toEqual([[POST, true]])
  })

  it("leaves the document as it was once a write asks again", () => {
    expect(ALLOWED.writes).toEqual([POST])
    expect(printDocument(withWrite(ALLOWED, POST, false))).toBe(printDocument(DOCUMENT))
  })

  it("lets a write leave only from the very document I approved, under its name", () => {
    const approvals = { post: documentDigest(ALLOWED) }
    expect([...approvedWrites(ALLOWED, "post", approvals)]).toEqual([POST])
    expect(approvedWrites(ALLOWED, "other", approvals).size).toBe(0)
    expect(approvedWrites(ALLOWED, "constructor", {}).size).toBe(0)
    expect(approvedWrites({ ...ALLOWED, label: "Changed" }, "post", approvals).size).toBe(0)
    expect(needsApproval(DOCUMENT, "post", {})).toBe(false)
  })

  it("refuses to allow what is not a write, and no longer says that it asks twice", () => {
    expect(issuesOf("post", ALLOWED, catalog)).toEqual([])
    const wrong = issuesOf("post", { ...DOCUMENT, writes: ["gitlab.get_pipeline"] }, catalog)
    expect(wrong.map((one) => one.at)).toEqual(["writes.0"])
    const askedTwice = WorkflowsMessages.text("advice.askedTwice")
    expect(adviceOf(DOCUMENT, catalog).map((one) => one.text)).toContainEqual(askedTwice)
    expect(adviceOf(ALLOWED, catalog)).toEqual([])
  })
})
