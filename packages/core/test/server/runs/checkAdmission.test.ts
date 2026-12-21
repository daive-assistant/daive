import { assert, describe, it } from "@effect/vitest"
import {
  type CheckStart,
  checkAdmissionOf,
} from "../../../src/server/runs/domain/checkAdmission.ts"

const mine: CheckStart = {
  behind: "me",
  gesture: true,
  step: false,
  readOutside: false,
  auto: false,
  approved: false,
}

describe("the admission of a run's checks", () => {
  it("runs my launch and approves its commands, on my gesture alone", () => {
    assert.deepStrictEqual(checkAdmissionOf(mine), { _tag: "run", record: true })
    // A step of my run, or my run with no gesture of mine on it: it runs, approves nothing.
    assert.deepStrictEqual(checkAdmissionOf({ ...mine, step: true }), {
      _tag: "run",
      record: false,
    })
    assert.deepStrictEqual(checkAdmissionOf({ ...mine, gesture: false }), {
      _tag: "run",
      record: false,
    })
  })

  it("asks after text written by others, even me, unless a session ran in auto", () => {
    for (const behind of ["me", "rule", "nobody"] as const) {
      for (const approved of [false, true]) {
        assert.deepStrictEqual(checkAdmissionOf({ ...mine, behind, approved, readOutside: true }), {
          _tag: "ask",
          why: "outside",
        })
      }
    }
    assert.deepStrictEqual(checkAdmissionOf({ ...mine, readOutside: true, auto: true }), {
      _tag: "run",
      record: true,
    })
    assert.deepStrictEqual(
      checkAdmissionOf({ ...mine, behind: "rule", readOutside: true, auto: true }),
      { _tag: "ask", why: "unapproved" },
    )
  })

  it("runs a rule's or a plugin's checks when approved for the workspace, else asks", () => {
    for (const behind of ["rule", "nobody"] as const) {
      for (const gesture of [false, true]) {
        assert.deepStrictEqual(checkAdmissionOf({ ...mine, behind, gesture, approved: true }), {
          _tag: "run",
          record: false,
        })
        assert.deepStrictEqual(checkAdmissionOf({ ...mine, behind, gesture }), {
          _tag: "ask",
          why: "unapproved",
        })
      }
    }
  })
})
