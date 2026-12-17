import { DraftMessages, literal, SessionOrigin, type SessionStatus } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { ScriptMessages } from "../../messages.ts"
import {
  authorWriting,
  type DraftOnDisk,
  diskOfDraft,
  draftApprovalOf,
  draftsBeingWritten,
  isAuthorOf,
  labelOfSubject,
  originOf,
  readOrigin,
  refusalOf,
} from "./author.ts"
import { emptyFile } from "./draft.ts"

const session = (status: SessionStatus, label: string, plugin = "scripts", kind = "author") => ({
  status,
  origin: new SessionOrigin({ plugin, kind, label }),
})

const draft = (others: ReadonlyArray<string> = []): DraftOnDisk => ({
  _tag: "Draft",
  id: "abc123",
  file: { ...emptyFile(), title: "Count" },
  code: "export default 1\n",
  base: "b1",
  digest: "f1",
  issues: [],
  others,
})

describe("labelOfSubject", () => {
  it("ties a draft by its label, a script by its name", () => {
    assert.strictEqual(labelOfSubject({ draft: "abc123" }), "draft:abc123")
    assert.strictEqual(labelOfSubject({ script: "count-open" }), "count-open")
  })
})

describe("isAuthorOf", () => {
  it("takes only the Author's sessions about that label", () => {
    assert.isTrue(isAuthorOf(session("idle", "count-open"), "count-open"))
    assert.isFalse(isAuthorOf(session("idle", "other"), "count-open"))
    assert.isFalse(isAuthorOf(session("idle", "count-open", "agents"), "count-open"))
    assert.isFalse(isAuthorOf(session("idle", "count-open", "scripts", "ask"), "count-open"))
    assert.isFalse(isAuthorOf({ origin: null }, "count-open"))
  })
})

describe("authorWriting", () => {
  it("is true while one of its sessions is in a turn, waiting for me included", () => {
    assert.isFalse(authorWriting([session("idle", "a")], "a"))
    assert.isTrue(authorWriting([session("idle", "a"), session("running", "a")], "a"))
    assert.isTrue(authorWriting([session("waiting", "a")], "a"))
    assert.isFalse(authorWriting([session("running", "b")], "a"))
  })
})

describe("draftsBeingWritten", () => {
  it("lists the drafts the Author is in a turn in, never a script", () => {
    const writing = draftsBeingWritten([
      session("running", "draft:one111"),
      session("idle", "draft:two222"),
      session("running", "count-open"),
      session("running", "draft:three3", "agents"),
    ])
    assert.deepStrictEqual([...writing], ["one111"])
  })
})

describe("diskOfDraft", () => {
  it("reads a draft as a script with no name, guarded by the base of its two files", () => {
    const disk = diskOfDraft(draft())
    assert.strictEqual(disk.digest, "b1")
    assert.strictEqual(disk.draft.name, "")
    assert.strictEqual(disk.draft.file.title, "Count")
    assert.strictEqual(disk.draft.code, "export default 1\n")
  })
})

describe("draftApprovalOf", () => {
  it("says every file is new to me, the helpers Claude wrote listed", () => {
    const approval = draftApprovalOf(draft(["lib/format.ts"]))
    assert.isTrue(approval.unseen)
    assert.isFalse(approval.approved)
    assert.strictEqual(approval.digest, "f1")
    assert.deepStrictEqual(approval.others, [{ path: "lib/format.ts", changed: true }])
  })
})

describe("refusalOf", () => {
  it("tells Claude's turn and a changed draft from the rest", () => {
    assert.strictEqual(refusalOf(ScriptMessages.text("refused.authorBusy")), "busy")
    assert.strictEqual(refusalOf(DraftMessages.text("authorBusy")), "busy")
    assert.strictEqual(refusalOf(ScriptMessages.text("refused.draftChanged")), "changed")
    assert.strictEqual(refusalOf(DraftMessages.text("changed")), "changed")
    assert.strictEqual(refusalOf(ScriptMessages.text("refused.nameTaken", { name: "a" })), "other")
    assert.strictEqual(refusalOf(literal("busy")), "other")
  })
})

describe("originOf and readOrigin", () => {
  it("names Claude first, then a copy, then a starter, and reads each back", () => {
    assert.strictEqual(originOf({ claude: true, from: "a", starter: "launch" }), "claude")
    assert.strictEqual(originOf({ claude: false, from: "a", starter: "launch" }), "copy:a")
    assert.strictEqual(originOf({ claude: false, from: null, starter: "launch" }), "starter:launch")
    assert.isNull(originOf({ claude: false, from: null, starter: null }))
    assert.deepStrictEqual(readOrigin("claude"), { _tag: "Claude" })
    assert.deepStrictEqual(readOrigin("copy:a"), { _tag: "Copy", name: "a" })
    assert.deepStrictEqual(readOrigin("starter:launch"), { _tag: "Starter", starter: "launch" })
    assert.isNull(readOrigin("template:x"))
  })
})
