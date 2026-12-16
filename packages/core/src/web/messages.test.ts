import { copyIssues } from "@daive/sdk/i18n"
import { assert, describe, it } from "@effect/vitest"
import { ShellMessages } from "./messages.ts"

describe("the shell's catalog", () => {
  it("follows the copy rules", () => {
    assert.deepStrictEqual(copyIssues(ShellMessages), [])
  })

  it("is in the core's namespace, which no plugin may take", () => {
    assert.isTrue(ShellMessages.namespace.startsWith("core."))
  })
})
