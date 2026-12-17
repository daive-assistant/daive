import { SessionOrigin, type SessionStatus } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { draftsBeingWritten } from "./author.ts"

const session = (status: SessionStatus, label: string, plugin = "agents", kind = "author") => ({
  status,
  origin: new SessionOrigin({ plugin, kind, label }),
})

describe("draftsBeingWritten", () => {
  it("lists the drafts the author is in a turn in, never an agent nor another plugin's", () => {
    const writing = draftsBeingWritten([
      session("running", "draft:one111"),
      session("waiting", "draft:four44"),
      session("idle", "draft:two222"),
      session("running", "triage"),
      session("running", "draft:three3", "scripts"),
    ])
    assert.deepStrictEqual([...writing], ["one111", "four44"])
  })
})
