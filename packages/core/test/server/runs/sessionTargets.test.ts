import type { Link, LinkCertainty, TargetRef } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { firstTargetsOf, sessionTargetsOf } from "../../../src/server/runs/domain/sessionTargets.ts"

const MR = { kind: "forge.merge_request", id: "42" }
const ISSUE = { kind: "tracker.issue", id: "ENG-7" }
const PARENT = { kind: "tracker.issue", id: "ENG-1" }
const WORKSPACE = { kind: "workspace", id: "api" }
const WORKTREE = { kind: "worktree", id: "api:fix" }

const link = (
  from: TargetRef,
  to: TargetRef,
  certainty: LinkCertainty = "certain",
  relation = "x",
): Link => ({ from, to, relation, certainty, source: "test" })

describe("sessionTargetsOf", () => {
  it("takes its run's targets, then what its worktree is linked to, core kinds left out", () => {
    const first = firstTargetsOf([WORKSPACE, ISSUE], WORKTREE, [
      link(WORKTREE, WORKSPACE, "certain", "in"),
      link(WORKTREE, MR, "certain", "checksOut"),
      link(WORKTREE, ISSUE, "certain", "checksOut"),
    ])
    assert.deepStrictEqual(first, [
      { ref: ISSUE, certainty: "certain" },
      { ref: MR, certainty: "certain" },
    ])
  })

  it("adds the targets of another kind linked to them, once, as sure as both steps", () => {
    const first = firstTargetsOf([], WORKTREE, [link(WORKTREE, MR, "certain", "checksOut")])
    const linksOf = new Map([
      [
        "forge.merge_request:42",
        [link(ISSUE, MR, "certain"), link(MR, WORKSPACE, "certain", "in")],
      ],
    ])
    assert.deepStrictEqual(sessionTargetsOf(first, linksOf), [
      { ref: MR, certainty: "certain" },
      { ref: ISSUE, certainty: "certain" },
    ])
    const guessed = new Map([["forge.merge_request:42", [link(MR, ISSUE, "guessed")]]])
    assert.deepStrictEqual(sessionTargetsOf(first, guessed)[1], {
      ref: ISSUE,
      certainty: "guessed",
    })
  })

  it("never follows a link to the same kind (an issue's parent)", () => {
    const first = firstTargetsOf([ISSUE], null, [])
    const linksOf = new Map([["tracker.issue:ENG-7", [link(ISSUE, PARENT)]]])
    assert.deepStrictEqual(sessionTargetsOf(first, linksOf), [{ ref: ISSUE, certainty: "certain" }])
  })

  it("keeps a target found as a guess and for certain as certain, in its first place", () => {
    const first = firstTargetsOf([MR], WORKTREE, [link(WORKTREE, ISSUE, "guessed")])
    const linksOf = new Map([["forge.merge_request:42", [link(ISSUE, MR, "certain")]]])
    assert.deepStrictEqual(sessionTargetsOf(first, linksOf), [
      { ref: MR, certainty: "certain" },
      { ref: ISSUE, certainty: "certain" },
    ])
  })
})
