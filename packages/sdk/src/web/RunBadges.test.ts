import { assert, describe, it } from "@effect/vitest"
import { type Checked, ChecksMessages } from "../contracts/index.ts"
import { checkMarkOf } from "./RunBadges.tsx"

const checked = (state: Checked["state"]): Checked => ({
  state,
  why: null,
  current: null,
  repairAsked: state === "repaired",
})

describe("checkMarkOf", () => {
  it("says what the checks found, in a word and a tone, never by color alone", () => {
    const words = (["passed", "repaired", "flaky", "unsettled", "failed"] as const).map((state) => {
      const look = checkMarkOf(checked(state))
      return [look?.word, look?.tone]
    })
    assert.deepStrictEqual(words, [
      [ChecksMessages.text("mark.passed"), "success"],
      [ChecksMessages.text("mark.repaired"), "success"],
      [ChecksMessages.text("mark.flaky"), "warning"],
      [ChecksMessages.text("mark.unsettled"), "warning"],
      [ChecksMessages.text("mark.failed"), "danger"],
    ])
  })

  it("keeps quiet while they run, once skipped, and before they started", () => {
    assert.isNull(checkMarkOf(null))
    for (const state of ["checking", "repairing", "skipped"] as const) {
      assert.isNull(checkMarkOf(checked(state)), state)
    }
  })
})
