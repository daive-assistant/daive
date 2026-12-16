import { assert, describe, it } from "@effect/vitest"
import { claudeFolderOf } from "../../../src/server/platform/claudeFolder.ts"

describe("claudeFolderOf", () => {
  it("is $CLAUDE_CONFIG_DIR when the environment sets it, as Claude Code reads it", () => {
    assert.strictEqual(
      claudeFolderOf({ HOME: "/home/ada", CLAUDE_CONFIG_DIR: "/srv/claude" }),
      "/srv/claude",
    )
  })

  it("is $HOME/.claude otherwise, a blank config folder counting as none", () => {
    assert.strictEqual(claudeFolderOf({ HOME: "/home/ada" }), "/home/ada/.claude")
    assert.strictEqual(
      claudeFolderOf({ HOME: "/home/ada/", CLAUDE_CONFIG_DIR: " " }),
      "/home/ada/.claude",
    )
  })

  it("is null when the environment names no home", () => {
    assert.isNull(claudeFolderOf({}))
    assert.isNull(claudeFolderOf({ HOME: "" }))
    assert.isNull(claudeFolderOf({ CLAUDE_CONFIG_DIR: " ", HOME: " " }))
  })
})
