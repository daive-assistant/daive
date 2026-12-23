import type { Launchable, Workspace } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import type { ProposeScheduleInput } from "../../shared/plugin.ts"
import { documentOf, proposalOf, sentenceOfProposal } from "./proposal.ts"

const ZONE = "UTC"
/** Thursday 2026-12-17, 10:00 UTC. */
const NOW = Date.UTC(2026, 11, 17, 10, 0)

const workspace = (id: string, name: string, remote: string | null = null): Workspace =>
  ({ id, name, path: `/home/${name}`, remote }) as Workspace

const launchable = (kind: string, name: string, label: string): Launchable =>
  ({
    subject: { kind, name },
    label: { literal: label },
    bindings: [],
    issues: [],
  }) as unknown as Launchable

const API = workspace("api", "api")
const DIGEST = launchable("script", "weekly-digest", "Weekly digest")
const SESSION = launchable("session", "new", "New session")

const context = (workspaces: ReadonlyArray<Workspace> = [API]) => ({
  launchables: [DIGEST, SESSION],
  workspaces,
  labelOf: (one: Launchable) => (one.label as { literal: string }).literal,
  now: NOW,
  zone: ZONE,
})

const friday: ProposeScheduleInput = {
  label: "Friday wrap-up",
  when: "every friday at 17:00",
  message: "List what I left unfinished this week.",
  workspace: "api",
}

describe("what Claude proposes, read as the page reads a sentence", () => {
  it("is a new session when no action is named, its message the task", () => {
    const proposal = proposalOf(friday, context())
    assert.deepStrictEqual(proposal.when, { _tag: "Days", days: ["fri"], at: ["17:00"] })
    assert.strictEqual(proposal.action, "session:new")
    assert.deepStrictEqual(proposal.inputs, { message: "List what I left unfinished this week." })
    assert.strictEqual(proposal.workspace?.id, "api")
    assert.deepStrictEqual(documentOf(proposal), {
      version: 1,
      label: "Friday wrap-up",
      when: { _tag: "Days", days: ["fri"], at: ["17:00"] },
      action: "session:new",
      inputs: { message: "List what I left unfinished this week." },
      workspace: { repo: null, name: "api" },
    })
  })

  it("names an action by its label, its name or its key, never a near one", () => {
    for (const named of ["Weekly digest", "weekly-digest", "script:weekly-digest"]) {
      const proposal = proposalOf(
        { ...friday, action: named, inputs: { since: "7 days" } },
        context(),
      )
      assert.strictEqual(proposal.action, "script:weekly-digest")
      assert.deepStrictEqual(proposal.inputs, { since: "7 days" })
      assert.isNull(proposal.unknownAction)
    }
    const near = proposalOf({ ...friday, action: "weekly digests" }, context())
    assert.strictEqual(near.unknownAction, "weekly digests")
    assert.isNull(documentOf(near))
  })

  it("takes the only workspace when none is named, and none of several", () => {
    const { workspace: _named, ...without } = friday
    assert.strictEqual(proposalOf(without, context()).workspace?.id, "api")
    const two = [API, workspace("web", "web")]
    assert.isNull(proposalOf(without, context(two)).workspace)
    assert.isNull(documentOf(proposalOf(without, context(two))))
    const unknown = proposalOf({ ...friday, workspace: "billing" }, context(two))
    assert.isNull(unknown.workspace)
    assert.strictEqual(unknown.unknownWorkspace, "billing")
    assert.strictEqual(
      proposalOf({ ...friday, workspace: "WEB" }, context(two)).workspace?.id,
      "web",
    )
  })

  it("needs no workspace for an action that works in none, whichever is named", () => {
    const anywhere = {
      ...DIGEST,
      bindings: [],
      placement: { _tag: "NoWorkspace" },
    } as unknown as Launchable
    const two = { ...context([API, workspace("web", "web")]), launchables: [anywhere, SESSION] }
    for (const named of [undefined, "api", "billing"]) {
      const { workspace: _, ...rest } = { ...friday, action: "weekly-digest" }
      const proposal = proposalOf(named === undefined ? rest : { ...rest, workspace: named }, two)
      assert.isNull(proposal.workspace)
      assert.isNull(proposal.unknownWorkspace)
      const document = documentOf(proposal)
      assert.isNotNull(document)
      assert.notProperty(document, "workspace")
    }
  })

  it("reads no moment from words that say none, and makes no file of it", () => {
    const proposal = proposalOf({ ...friday, when: "whenever it suits me" }, context())
    assert.isNull(proposal.when)
    assert.isNull(documentOf(proposal))
  })

  it("makes no file of a single time: that is a launch", () => {
    const proposal = proposalOf({ ...friday, when: "tomorrow at 14:00" }, context())
    assert.strictEqual(proposal.when?._tag, "Once")
    assert.isNull(documentOf(proposal))
  })

  it("makes no file of a new session without a task", () => {
    const { message: _task, ...without } = friday
    assert.isNull(documentOf(proposalOf(without, context())))
  })

  it("waits for the catalog before judging an action", () => {
    const proposal = proposalOf(
      { ...friday, action: "weekly-digest" },
      { ...context(), launchables: null },
    )
    assert.isUndefined(proposal.launchable)
    assert.isNull(proposal.unknownAction)
  })

  it("says itself back as a sentence the page reads", () => {
    const proposal = proposalOf(friday, context())
    const labelOf = context().labelOf
    assert.strictEqual(
      sentenceOfProposal(friday, proposal, labelOf),
      "every friday at 17:00, List what I left unfinished this week. in api",
    )
    const digest = { ...friday, action: "weekly-digest" }
    assert.strictEqual(
      sentenceOfProposal(digest, proposalOf(digest, context()), labelOf),
      "every friday at 17:00, Weekly digest in api",
    )
  })
})
