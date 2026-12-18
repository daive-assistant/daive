import { ME_GRANT, type SessionSpec } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { isMine } from "../../../../src/server/sessions/domain/mine.ts"

const spec = (more: Partial<SessionSpec> = {}): SessionSpec => ({
  cwd: "/w/api",
  grant: ME_GRANT,
  ...more,
})

describe("a session I opened myself", () => {
  it("is one I open, or a New session of the launch dialog", () => {
    assert.isTrue(isMine(spec()))
    assert.isTrue(isMine(spec({ run: "run-1", action: "session:new" })))
  })

  it("is never an agent's, a script's, an Author's, a plugin's, a rule's, nor one launched from a session", () => {
    assert.isFalse(isMine(spec({ run: "run-1", action: "agent:review" })))
    assert.isFalse(isMine(spec({ run: "run-1", action: "script:summarize" })))
    assert.isFalse(isMine(spec({ run: "run-1" })))
    assert.isFalse(isMine(spec({ daiveTools: [] })))
    assert.isFalse(isMine(spec({ origin: { plugin: "agents", kind: "author" } })))
    assert.isFalse(isMine(spec({ grant: { ...ME_GRANT, behind: "rule" } })))
    assert.isFalse(
      isMine(spec({ run: "run-1", action: "session:new", grant: { ...ME_GRANT, gesture: false } })),
    )
    assert.isFalse(isMine(spec({ grant: { ...ME_GRANT, depth: 0 } })))
  })
})
