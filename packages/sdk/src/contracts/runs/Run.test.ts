import { assert, describe, it } from "@effect/vitest"
import { Schema } from "effect"
import { ME_GRANT, NARROWEST } from "../launch/Grant.ts"
import { literal } from "../values/Text.ts"
import { runStatusWord, verdictText } from "./messages.ts"
import {
  canAbandon,
  canMove,
  canPause,
  isEnded,
  isRunUnderWay,
  isWaitForMe,
  RUN_TRANSITIONS,
  Run,
  RunStatus,
  RunSummary,
  type Wait,
} from "./Run.ts"

describe("canMove", () => {
  it("follows the status machine", () => {
    assert.isTrue(canMove("queued", "preparing"))
    assert.isTrue(canMove("running", "waiting"))
    assert.isTrue(canMove("waiting", "running"))
    assert.isTrue(canMove("failed", "running"))
    assert.isTrue(canMove("interrupted", "preparing"))
    assert.isFalse(canMove("queued", "running"))
    assert.isFalse(canMove("waiting", "succeeded"))
    assert.isFalse(canMove("interrupted", "failed"))
  })

  it("never leaves succeeded or cancelled", () => {
    for (const to of RunStatus.literals) {
      assert.isFalse(canMove("succeeded", to))
      assert.isFalse(canMove("cancelled", to))
    }
  })

  it("lists every status", () => {
    assert.deepStrictEqual(
      Object.keys(RUN_TRANSITIONS).toSorted(),
      [...RunStatus.literals].toSorted(),
    )
  })
})

describe("isEnded", () => {
  it("is true for succeeded, cancelled and failed only", () => {
    assert.deepStrictEqual(RunStatus.literals.filter(isEnded), ["succeeded", "failed", "cancelled"])
  })
})

describe("isRunUnderWay", () => {
  it("is queued, preparing, running and waiting; interrupted is neither under way nor ended", () => {
    assert.deepStrictEqual(RunStatus.literals.filter(isRunUnderWay), [
      "queued",
      "preparing",
      "running",
      "waiting",
    ])
    assert.isFalse(isRunUnderWay("interrupted") || isEnded("interrupted"))
  })
})

describe("abandon and pause", () => {
  const run = (status: RunStatus, abandoning = false) => ({ status, abandoning })

  it("abandons what runs, waits, failed or was interrupted, and what abandons already", () => {
    assert.deepStrictEqual(
      RunStatus.literals.filter((status) => canAbandon(run(status))),
      ["running", "waiting", "failed", "interrupted"],
    )
    assert.isTrue(canAbandon(run("succeeded", true)))
  })

  it("pauses what runs or waits, never during an abandon", () => {
    assert.deepStrictEqual(
      RunStatus.literals.filter((status) => canPause(run(status))),
      ["running", "waiting"],
    )
    assert.isFalse(canPause(run("running", true)))
  })
})

describe("waits", () => {
  const preview = {
    operation: "gitlab.post_review",
    label: literal("Post a review"),
    target: { kind: "gitlab.merge_request", id: "42", label: "team/api!42" },
    text: "src/a.ts:3\nRename it.",
    facts: [],
  }
  const waits: ReadonlyArray<Wait> = [
    { _tag: "Session", id: "w1", since: 0, session: "s1", request: "r1" },
    { _tag: "Reply", id: "w2", since: 0, session: "s1", reason: literal("Blocked") },
    { _tag: "Kind", id: "w3", since: 0, reason: literal("A form"), forMe: true, until: null },
    { _tag: "Kind", id: "w4", since: 0, reason: literal("A delay"), forMe: false, until: 60_000 },
    { _tag: "Child", id: "w5", since: 0, run: "r2", reason: literal("Its step waits") },
    { _tag: "Confirm", id: "w6", since: 0, preview, allow: null, deny: null },
  ]

  it("are for me, but a kind's own that says it asks nothing of me", () => {
    assert.deepStrictEqual(
      waits.filter(isWaitForMe).map((wait) => wait.id),
      ["w1", "w2", "w3", "w5", "w6"],
    )
  })
})

describe("a run's words", () => {
  it("say an abandon under way, a wait on the world, else its status", () => {
    const key = (run: Parameters<typeof runStatusWord>[0]) => runStatusWord(run)
    assert.deepStrictEqual(key({ status: "running", abandoning: true }), {
      key: "core.run.abandoning",
    })
    assert.deepStrictEqual(key({ status: "waiting", waitingForMe: false }), {
      key: "core.run.waitingWorld",
    })
    assert.deepStrictEqual(key({ status: "waiting", waitingForMe: true }), {
      key: "core.run.status.waiting",
    })
    assert.deepStrictEqual(key({ status: "failed" }), { key: "core.run.status.failed" })
    assert.deepStrictEqual(verdictText("blocked"), { key: "core.run.verdict.blocked" })
  })
})

describe("the run record", () => {
  const summary: RunSummary = {
    id: "r1",
    subject: { kind: "agent", name: "fix-ci" },
    digest: "d",
    label: literal("Fix CI"),
    targets: { target: [{ kind: "gitlab.merge_request", id: "42", label: "team/api!42" }] },
    placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/code/api" },
    launchedBy: { _tag: "Rule", rule: "core/r-1", event: "e1", depth: 1 },
    parent: null,
    sessions: ["s1"],
    status: "running",
    waits: [],
    waitingForMe: false,
    readOutside: false,
    result: null,
    produced: [],
    error: null,
    paused: false,
    abandoning: false,
    receipt: null,
    exit: null,
    limit: null,
    usage: null,
    hold: null,
    claims: { folder: null, target: null, claude: false },
    group: null,
    tell: null,
    checked: null,
    now: null,
    createdAt: 1,
    startedAt: 2,
    endedAt: null,
    updatedAt: 2,
  }
  const run: Run = {
    ...summary,
    base: null,
    changed: null,
    grant: { ...ME_GRANT, behind: "rule", maxMode: "default", gesture: false },
    request: {
      subject: summary.subject,
      targets: { target: [{ kind: "gitlab.merge_request", id: "42" }] },
      inputs: {},
      workspace: null,
      seen: "0123456789abcdef",
    },
    inputs: [{ name: "branch", value: "feat/x", source: "target", trust: "team" }],
    outputs: {},
    outputForm: null,
    declared: null,
    fromParent: null,
    page: null,
    checks: null,
  }

  it("goes to its file and back as it is", () => {
    const json = JSON.parse(JSON.stringify(Schema.encodeSync(Run)(run)))
    assert.deepStrictEqual(Schema.decodeUnknownSync(Run)(json), run)
    assert.deepStrictEqual(Schema.decodeUnknownSync(RunSummary)(json), summary)
  })

  it("keeps the line of what it does now, and reads a file kept before it as none", () => {
    const now = literal("Round 7 · 3 failed")
    const json = JSON.parse(JSON.stringify(Schema.encodeSync(Run)({ ...run, now })))
    assert.deepStrictEqual(Schema.decodeUnknownSync(Run)(json).now, now)
    assert.deepStrictEqual(Schema.decodeUnknownSync(RunSummary)(json).now, now)
    const { now: _now, ...before } = json
    assert.strictEqual(Schema.decodeUnknownSync(Run)(before).now, null)
    assert.strictEqual(Schema.decodeUnknownSync(RunSummary)(before).now, null)
  })

  it("reads a grant it cannot read, or none, as the narrowest, and the rest of it as it is", () => {
    const json = JSON.parse(JSON.stringify(Schema.encodeSync(Run)(run)))
    const decode = Schema.decodeUnknownSync(Run)
    const { grant: _grant, ...without } = json
    assert.deepStrictEqual(decode(without), { ...run, grant: NARROWEST })
    assert.deepStrictEqual(decode({ ...json, grant: { ...run.grant, more: 1 } }), {
      ...run,
      grant: NARROWEST,
    })
  })

  it("says whether I released the firing that launched it, only when I did", () => {
    const decode = Schema.decodeUnknownSync(RunSummary)
    const released = { ...summary, launchedBy: { ...summary.launchedBy, released: true } }
    assert.deepStrictEqual(decode(released).launchedBy, {
      _tag: "Rule",
      rule: "core/r-1",
      event: "e1",
      depth: 1,
      released: true,
    })
    assert.isFalse("released" in decode(summary).launchedBy)
  })

  it("is launched by me, a run, a plugin alone or a rule, and by nothing else", () => {
    const decode = Schema.decodeUnknownSync(RunSummary)
    for (const launchedBy of [
      { _tag: "Me" },
      { _tag: "Run", run: "r0", step: "agent#1" },
      { _tag: "Trigger", trigger: "gitlab/t1" },
    ] as const) {
      assert.deepStrictEqual(decode({ ...summary, launchedBy }).launchedBy, launchedBy)
    }
    assert.throws(() => decode({ ...summary, launchedBy: { _tag: "Batch", batch: "b1" } }))
  })
})
