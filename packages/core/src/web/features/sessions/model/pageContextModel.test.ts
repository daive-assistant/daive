import { assert, describe, it } from "@effect/vitest"
import { contextSideOf, sessionPartOf } from "./pageContextModel.ts"
import { request, session } from "./testing.ts"

describe("sessionPartOf", () => {
  it("says the state, the current turn and the request that waits", () => {
    const part = sessionPartOf(
      session("s1", "Fix the login", "waiting", { pending: [request("r1", "AskUserQuestion")] }),
      [
        { number: 1, firstLine: "Read the code" },
        { number: 2, firstLine: "Now fix it" },
      ],
    )
    assert.strictEqual(part.kind, "session")
    assert.deepStrictEqual(part.fields.status, { value: "waiting", sensitivity: "technical" })
    assert.deepStrictEqual(part.fields.currentTurn, { value: 2, sensitivity: "technical" })
    assert.deepStrictEqual(part.fields.currentTurnMessage, {
      value: "Now fix it",
      sensitivity: "written",
    })
    assert.deepStrictEqual(part.fields.waitingFor, { value: "question", sensitivity: "technical" })
    assert.deepStrictEqual(part.fields.title, { value: "Fix the login", sensitivity: "written" })
  })

  it("says nothing waits in a session that waits for nothing", () => {
    const part = sessionPartOf(session("s2", "api", "idle"), [])
    assert.strictEqual(part.fields.waitingFor?.value, null)
    assert.strictEqual(part.fields.currentTurn?.value, null)
    assert.strictEqual(part.fields.turns?.value, 0)
  })

  it("says which side is open and the folder it shows, by name", () => {
    const part = sessionPartOf(session("s3", "api", "idle"), [], {
      id: "vscode",
      folder: "/work/api/.worktrees/fix-login",
    })
    assert.deepStrictEqual(part.fields.side, { value: "vscode", sensitivity: "technical" })
    assert.deepStrictEqual(part.fields.sideFolder, {
      value: "fix-login",
      sensitivity: "reference",
    })
  })

  it("says which target is open beside it, by kind and reference", () => {
    const part = sessionPartOf(session("s5", "api", "idle"), [], {
      kind: "gitlab.merge_request",
      reference: "team/api!42",
    })
    assert.deepStrictEqual(part.fields.side, {
      value: "target:gitlab.merge_request",
      sensitivity: "technical",
    })
    assert.deepStrictEqual(part.fields.sideTarget, {
      value: "team/api!42",
      sensitivity: "reference",
    })
    assert.strictEqual(part.fields.sideFolder?.value, null)
  })

  it("says no side is open when none is", () => {
    const part = sessionPartOf(session("s4", "api", "idle"), [])
    assert.strictEqual(part.fields.side?.value, null)
    assert.strictEqual(part.fields.sideFolder?.value, null)
  })
})

describe("contextSideOf", () => {
  const target = { ref: { kind: "gitlab.merge_request", id: "team/api!42" } }

  it("says the target open beside the conversation, which the page used to forget", () => {
    const side = contextSideOf(null, target, "/work/api")
    assert.deepStrictEqual(side, { kind: "gitlab.merge_request", reference: "team/api!42" })
    const part = sessionPartOf(session("s6", "api", "idle"), [], side)
    assert.strictEqual(part.fields.side?.value, "target:gitlab.merge_request")
    assert.strictEqual(part.fields.sideTarget?.value, "team/api!42")
  })

  it("says a plugin's side with the folder it shows, before a target", () => {
    assert.deepStrictEqual(contextSideOf({ id: "vscode" }, target, "/work/api"), {
      id: "vscode",
      folder: "/work/api",
    })
  })

  it("says nothing when nothing is open", () => {
    assert.isNull(contextSideOf(null, null, "/work/api"))
  })
})
