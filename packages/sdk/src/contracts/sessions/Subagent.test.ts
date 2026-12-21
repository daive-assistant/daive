import { assert, describe, it } from "@effect/vitest"
import { mentionedKeysOf, subagentKeyOf } from "./Subagent.ts"

describe("subagentKeyOf", () => {
  it("is the name, unless Claude Code reserves it or it is taken", () => {
    assert.strictEqual(subagentKeyOf({ kind: "agent", name: "rebase" }, new Set()), "rebase")
    assert.strictEqual(
      subagentKeyOf({ kind: "agent", name: "general-purpose" }, new Set()),
      "agent-general-purpose",
    )
    assert.strictEqual(subagentKeyOf({ kind: "agent", name: "plan" }, new Set()), "agent-plan")
    assert.strictEqual(
      subagentKeyOf({ kind: "agent", name: "Explore" }, new Set()),
      "agent-Explore",
    )
    assert.strictEqual(
      subagentKeyOf({ kind: "agent", name: "rebase" }, new Set(["Rebase"])),
      "agent-rebase",
    )
    assert.strictEqual(
      subagentKeyOf({ kind: "agent", name: "rebase" }, new Set(["rebase", "agent-rebase"])),
      "agent-rebase-2",
    )
  })
})

describe("mentionedKeysOf", () => {
  const keys = ["rebase", "review", "agent-plan"]

  it("finds each key named as a whole word, once, in the order of the text", () => {
    assert.deepStrictEqual(
      mentionedKeysOf("@agent-review then @agent-rebase, and @agent-review again", keys),
      ["review", "rebase"],
    )
    assert.deepStrictEqual(mentionedKeysOf("(@agent-rebase).", keys), ["rebase"])
    assert.deepStrictEqual(mentionedKeysOf("@agent-agent-plan", keys), ["agent-plan"])
  })

  it("does not take a longer word, an address or a broken mention for a key", () => {
    assert.deepStrictEqual(mentionedKeysOf("@agent-rebased", keys), [])
    assert.deepStrictEqual(mentionedKeysOf("@agent-rebase-2", keys), [])
    assert.deepStrictEqual(mentionedKeysOf("me@agent-rebase", keys), [])
    assert.deepStrictEqual(mentionedKeysOf("@\u200bagent-rebase", keys), [])
    assert.deepStrictEqual(mentionedKeysOf("agent-rebase", keys), [])
  })
})
