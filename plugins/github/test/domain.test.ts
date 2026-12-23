import { assert, describe, it } from "@effect/vitest"
import {
  approved,
  changesRequested,
  checksFail,
  checksPass,
  commitsPushed,
  conflicts,
  issueAssigned,
  issueClosed,
  optionalCheckFails,
  reviewRequested,
  threadsAdded,
} from "../src/sandbox/cues.ts"
import type { FakePull, FakeWorld } from "../src/sandbox/state.ts"
import { ME } from "../src/sandbox/world.ts"
import {
  type Baseline,
  baselineItemOf,
  changesBetween,
  issueChanges,
} from "../src/server/domain/baseline.ts"
import { checksByRest } from "../src/server/domain/checks.ts"
import { blocksOf, issueStageOf, stageOf, viewOf } from "../src/server/domain/stages.ts"
import { ask, issueIn, issueRowIn, NOW, pullIn, WORLD } from "./fixtures.ts"

const PR = "acme/api#42"

/** `world` with the pull request 42 changed. */
const with42 = (patch: Partial<FakePull>, world: FakeWorld = WORLD): FakeWorld => ({
  ...world,
  pulls: world.pulls.map((one) => (one.number === 42 ? { ...one, ...patch } : one)),
})

const placeOf = (world: FakeWorld, reference: string) => {
  const { pullRequest } = pullIn(world, reference)
  return [viewOf(pullRequest), stageOf(pullRequest), blocksOf(pullRequest)]
}

describe("where a pull request is", () => {
  it("is one stage of its life, with what holds it back", () => {
    assert.deepStrictEqual(
      Object.fromEntries(
        WORLD.pulls.map((one) => {
          const reference = `${one.repository}#${one.number}`
          return [reference, placeOf(WORLD, reference)]
        }),
      ),
      {
        "acme/api#42": ["mine", "awaitingReview", []],
        "acme/api#38": ["mine", "ready", []],
        "acme/api#40": ["mine", "awaitingReview", []],
        "acme/api#36": ["mine", "inReview", ["changesRequested", "threads"]],
        "acme/api#37": ["mine", "awaitingReview", ["conflicts"]],
        "acme/api#39": ["mine", "awaitingReview", ["checksFailed"]],
        "acme/web#12": ["mine", "draft", []],
        "acme/api#43": ["toReview", "toReview", []],
        // A team of mine is asked: only a search says it (`teamAsksMe`).
        "acme/api#45": [null, "awaitingReview", []],
        "acme/api#35": ["toReview", "reviewing", []],
        "acme/web#9": ["toReview", "approved", []],
        "acme/api#50": [null, "awaitingReview", []],
      },
    )
    const asked = pullIn(WORLD, "acme/api#45", { teamAsksMe: true }).pullRequest
    assert.strictEqual(viewOf(asked), "toReview")
    assert.isTrue(asked.fromFork)
  })

  it("is ready once approved with its required checks green: an optional one holds nothing back", () => {
    const green = approved(checksPass(WORLD, NOW), NOW)
    assert.deepStrictEqual(placeOf(green, PR), ["mine", "ready", []])
    const optional = approved(optionalCheckFails(WORLD, NOW), NOW)
    assert.deepStrictEqual(placeOf(optional, PR), ["mine", "ready", []])
    const { pullRequest } = pullIn(optional, PR)
    assert.strictEqual(pullRequest.checks, "success")
    assert.deepStrictEqual(placeOf(approved(checksFail(WORLD, NOW), NOW), PR), [
      "mine",
      "inReview",
      ["checksFailed"],
    ])
  })

  it("counts any failed check when the branch requires none", () => {
    const [one] = WORLD.pulls.filter((pull) => pull.number === 42)
    const none = with42({
      checks: (one?.checks ?? []).map((check) => ({
        ...check,
        required: false,
        status: check.name === "size" ? "failure" : "success",
      })),
    })
    assert.strictEqual(pullIn(none, PR).pullRequest.checks, "failed")
  })

  it("keeps what the copy knew while GitHub computes whether it merges", () => {
    const over = with42({ state: "CLOSED" })
    const before = { hasConflicts: true, mergeState: "DIRTY" }
    const read = pullIn(over, PR, { before }).pullRequest
    assert.isTrue(read.hasConflicts)
    assert.strictEqual(read.mergeState, "DIRTY")
    assert.isFalse(read.settled)
    assert.isFalse(pullIn(over, PR).pullRequest.hasConflicts)
  })

  it("reads what people said: threads, comments, verdicts; never my draft review", () => {
    const { discussions, pullRequest } = pullIn(WORLD, "acme/api#36")
    assert.deepStrictEqual(
      discussions.map((one) => [one.kind, one.resolved, one.verdict]),
      [
        ["comment", false, null],
        ["thread", true, null],
        ["review", false, "approved"],
        // Bob's three, at the same time.
        ["thread", false, null],
        ["thread", false, null],
        ["review", false, "requested_changes"],
      ],
    )
    assert.deepInclude(pullRequest, { threads: 3, unresolvedThreads: 2, othersUnresolved: 2 })
    const draft = with42({
      reviews: [{ id: 1, author: ME, state: "PENDING", body: "Not yet.", at: "" }],
      threads: [
        {
          id: "PRRT_1",
          path: "src/login.js",
          line: 2,
          resolvedBy: null,
          pending: true,
          notes: [{ id: 2, author: ME, body: "Mine alone.", at: "2026-12-21T10:00:00Z" }],
        },
      ],
    })
    const read = pullIn(draft, PR)
    assert.deepStrictEqual(read.discussions, [])
    assert.isNotNull(read.facts.draftReview)
  })
})

describe("the checks of a token that does not read them", () => {
  it("are those of GitHub Actions and the statuses, by REST, none known as required", () => {
    const pull = WORLD.pulls.find((one) => one.number === 42)
    const base = "/api/v3/repos/acme/api"
    const jobs = ask(WORLD, "GET", `${base}/actions/runs/${pull?.runId}/jobs`).body as {
      readonly jobs: Parameters<typeof checksByRest>[0][number]["jobs"]
    }
    const status = ask(WORLD, "GET", `${base}/commits/${pull?.commits[0]?.sha}/status`).body as {
      readonly statuses: Parameters<typeof checksByRest>[1]
    }
    const checks = checksByRest([{ id: 7, name: "CI", jobs: jobs.jobs }], status.statuses)
    assert.sameDeepMembers(
      checks.map((one) => [one.name, one.status, one.required]),
      [
        ["unit", "success", false],
        ["lint", "success", false],
        ["e2e", "running", false],
        ["size", "success", false],
      ],
    )
    const read = pullIn(WORLD, PR, { partial: { checks, total: 4 } })
    assert.isTrue(read.checks.partial)
  })
})

const baselineOf = (world: FakeWorld, references: ReadonlyArray<string>): Baseline =>
  Object.fromEntries(
    references.flatMap((reference) => {
      const { pullRequest } = pullIn(world, reference)
      return [[pullRequest.id, baselineItemOf(pullRequest, ME, [])]]
    }),
  )

/** The names of what is told from `before` to `after` about `reference`. */
const newsOf = (before: FakeWorld, after: FakeWorld, reference = PR) =>
  changesBetween(baselineOf(before, [reference]), baselineOf(after, [reference]), {}).map(
    (one) => one.name,
  )

describe("what a change of a pull request tells", () => {
  it("is each thing that happened, once", () => {
    const failed = checksFail(WORLD, NOW)
    assert.deepStrictEqual(newsOf(WORLD, failed), ["checksFinished", "checksFailed"])
    assert.deepStrictEqual(newsOf(failed, failed), [])
    const passed = checksPass(failed, NOW + 60_000)
    assert.deepStrictEqual(newsOf(failed, passed), ["checksFinished", "checksPassed"])
    assert.deepStrictEqual(newsOf(passed, approved(passed, NOW)), ["ready", "approved"])
    assert.deepStrictEqual(newsOf(WORLD, conflicts(WORLD, NOW)), ["conflicts"])
    assert.deepStrictEqual(newsOf(WORLD, changesRequested(WORLD, NOW)), ["changesRequested"])
    assert.deepStrictEqual(newsOf(WORLD, threadsAdded(WORLD, NOW)), ["newThreads"])
    assert.deepStrictEqual(newsOf(WORLD, commitsPushed(WORLD, NOW)), ["commitsPushed"])
  })

  it("is nothing for an optional check that fails, a push of mine, or someone else's", () => {
    const passed = checksPass(WORLD, NOW)
    assert.notInclude(newsOf(passed, optionalCheckFails(passed, NOW)), "checksFailed")
    assert.deepStrictEqual(newsOf(WORLD, commitsPushed(WORLD, NOW, { author: ME })), [])
    const other = "acme/api#50"
    assert.deepStrictEqual(newsOf(WORLD, checksFail(WORLD, NOW, { reference: other }), other), [])
  })

  it("tells a review asked of me, and what became of what left", () => {
    const after = baselineOf(reviewRequested(WORLD, NOW), ["acme/api#57"])
    assert.deepStrictEqual(
      changesBetween({}, after, {}).map((one) => [one.name, one.reference]),
      [["toReview", "acme/api#57"]],
    )
    const [id = ""] = Object.keys(after)
    assert.deepStrictEqual(
      changesBetween(after, {}, { [id]: "merged" }).map((one) => one.name),
      ["merged"],
    )
    // Out of the searches, still open: nothing happened.
    assert.deepStrictEqual(changesBetween(after, {}, { [id]: "open" }), [])
  })
})

describe("an issue", () => {
  it("is at one stage, with what it is linked to", () => {
    const stage = (reference: string) => issueStageOf(issueIn(WORLD, reference).issue)
    assert.strictEqual(stage("acme/api#44"), "blocked")
    assert.strictEqual(stage("acme/api#41"), "inProgress")
    assert.strictEqual(stage("acme/api#47"), "todo")
    assert.strictEqual(stage("acme/api#30"), "closed")
    const { issue } = issueIn(WORLD, "acme/api#31")
    assert.deepStrictEqual(issue.subIssues, { total: 3, completed: 1 })
    assert.strictEqual(issueIn(WORLD, "acme/api#44").issue.parent?.reference, "acme/api#31")
    assert.strictEqual(issue.type, "Epic")
  })

  it("tells that it is assigned to me, commented by someone, changed, and closed", () => {
    const told = (before: FakeWorld | null, after: FakeWorld, reference: string) =>
      issueChanges({
        id: "I",
        was: before === null ? null : issueRowIn(before, reference),
        now: issueRowIn(after, reference),
        serviceAccounts: [],
      }).map((one) => one.name)
    assert.deepStrictEqual(told(null, issueAssigned(WORLD, NOW), "acme/api#60"), ["assigned"])
    const closed = issueClosed(WORLD, NOW)
    assert.deepStrictEqual(told(WORLD, closed, "acme/api#47"), ["closed"])
    assert.deepStrictEqual(told(closed, WORLD, "acme/api#47"), ["reopened"])
    const said = (author: string): FakeWorld => ({
      ...WORLD,
      issues: WORLD.issues.map((one) =>
        one.number === 47
          ? {
              ...one,
              comments: [
                ...one.comments,
                { id: 1, author, body: "+1", at: "2026-12-21T11:00:00Z" },
              ],
            }
          : one,
      ),
    })
    assert.deepStrictEqual(told(WORLD, said("bob"), "acme/api#47"), ["commented"])
    assert.deepStrictEqual(told(WORLD, said(ME), "acme/api#47"), [])
    assert.deepStrictEqual(told(WORLD, said("coverage[bot]"), "acme/api#47"), [])
    const renamed: FakeWorld = {
      ...WORLD,
      issues: WORLD.issues.map((one) => (one.number === 47 ? { ...one, title: "Other" } : one)),
    }
    assert.deepStrictEqual(told(WORLD, renamed, "acme/api#47"), ["changed"])
  })
})
