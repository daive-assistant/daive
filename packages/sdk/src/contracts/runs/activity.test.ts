import { assert, describe, it } from "@effect/vitest"
import type { HoldReason } from "../queue/Queue.ts"
import type { SessionStatus } from "../sessions/Session.ts"
import { literal } from "../values/Text.ts"
import { type ActivitySession, activityOf } from "./activity.ts"
import type { Hold, RunStatus, RunSummary } from "./Run.ts"

const mr = (id: string) => ({ kind: "gitlab.merge_request", id, label: `team/api!${id}` })

const run = (
  id: string,
  status: RunStatus,
  targets: RunSummary["targets"],
  options: {
    readonly waitingForMe?: boolean
    readonly createdAt?: number
    readonly hold?: Hold
  } = {},
): RunSummary => ({
  id,
  subject: { kind: "agent", name: "fix-ci" },
  digest: "d",
  label: literal("Fix CI"),
  targets,
  placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/api" },
  launchedBy: { _tag: "Me" },
  parent: null,
  paused: false,
  abandoning: false,
  receipt: null,
  sessions: [],
  status,
  waits: [],
  waitingForMe: options.waitingForMe ?? false,
  readOutside: false,
  result: null,
  produced: [],
  error: null,
  exit: null,
  limit: null,
  usage: null,
  hold: options.hold ?? null,
  claims: { folder: null, target: null, claude: false },
  group: null,
  tell: null,
  checked: null,
  now: null,
  createdAt: options.createdAt ?? 0,
  startedAt: null,
  endedAt: null,
  updatedAt: 0,
})

const session = (
  id: string,
  runId: string | null,
  status: SessionStatus,
  options: {
    readonly waitingFor?: ActivitySession["waitingFor"]
    readonly confirm?: boolean
    readonly createdAt?: number
  } = {},
): ActivitySession => ({
  id,
  run: runId,
  status,
  waitingFor: options.waitingFor ?? null,
  createdAt: options.createdAt ?? 0,
  ...(options.confirm === undefined ? {} : { confirm: options.confirm }),
})

const hold = (approval: boolean): Hold => ({
  since: 0,
  rank: 0,
  notBefore: null,
  approval,
  tries: 0,
  note: null,
  changes: [],
})

const KEY = "gitlab.merge_request:1"

/** The run of a `session` action: it ended once its first message left. */
const ended = run("r1", "succeeded", { target: [mr("1")] }, { createdAt: 1 })

describe("activityOf", () => {
  it("marks the targets of busy runs as running", () => {
    const map = activityOf(
      [
        run("r1", "running", { target: [mr("1")] }, { createdAt: 5 }),
        run("r2", "queued", { target: [mr("1"), mr("2")] }, { createdAt: 9 }),
      ],
      [],
    )
    assert.deepStrictEqual(map.get(KEY), {
      target: { kind: "gitlab.merge_request", id: "1" },
      activity: "running",
      runs: ["r2", "r1"],
      sessions: [],
      waitingFor: null,
      reason: null,
      since: 5,
    })
    assert.strictEqual(map.get("gitlab.merge_request:2")?.activity, "running")
  })

  it("lets waiting win over running", () => {
    const map = activityOf(
      [
        run("r1", "running", { target: [mr("1")] }, { createdAt: 1 }),
        run("r2", "failed", { target: [mr("1")] }, { waitingForMe: true, createdAt: 2 }),
        run("r3", "running", { target: [mr("1")] }, { createdAt: 3 }),
      ],
      [],
    )
    assert.strictEqual(map.get(KEY)?.activity, "waiting")
    assert.deepStrictEqual(map.get(KEY)?.runs, ["r2"])
  })

  it("counts a run that waits on nothing of mine as running", () => {
    const map = activityOf(
      [
        run("r1", "waiting", { target: [mr("1")] }, { waitingForMe: false }),
        run("r2", "waiting", { target: [mr("2")] }, { waitingForMe: true }),
      ],
      [],
    )
    assert.strictEqual(map.get(KEY)?.activity, "running")
    assert.strictEqual(map.get("gitlab.merge_request:2")?.activity, "waiting")
  })

  it("leaves out targets of runs that ended", () => {
    const map = activityOf(
      [run("r1", "succeeded", { target: [mr("1")] }), run("r2", "failed", { target: [mr("2")] })],
      [],
    )
    assert.strictEqual(map.size, 0)
  })

  it("counts every role, a target once per run", () => {
    const map = activityOf([run("r1", "preparing", { a: [mr("1")], b: [mr("1"), mr("3")] })], [])
    assert.deepStrictEqual(map.get(KEY)?.runs, ["r1"])
    assert.isTrue(map.has("gitlab.merge_request:3"))
  })

  describe("a session a run opened", () => {
    for (const [wait, expected] of [
      [{ _tag: "question" }, "question"],
      [{ _tag: "permission", tool: "Bash" }, "permission"],
      [{ _tag: "plan" }, "plan"],
    ] as const) {
      it(`makes its run's targets wait on a ${expected}`, () => {
        const map = activityOf([ended], [session("s1", "r1", "waiting", { waitingFor: wait })])
        assert.deepStrictEqual(map.get(KEY), {
          target: { kind: "gitlab.merge_request", id: "1" },
          activity: "waiting",
          runs: ["r1"],
          sessions: ["s1"],
          waitingFor: expected,
          reason: null,
          since: 0,
        })
      })
    }

    it("waits on my yes to a write it shows (confirm)", () => {
      const map = activityOf(
        [ended],
        [
          session("s1", "r1", "waiting", {
            waitingFor: { _tag: "permission", tool: "mcp__daive__gitlab_post_review" },
            confirm: true,
          }),
        ],
      )
      assert.strictEqual(map.get(KEY)?.waitingFor, "confirm")
    })

    it("keeps the target running while it works, though its run ended", () => {
      const map = activityOf([ended], [session("s1", "r1", "running")])
      assert.strictEqual(map.get(KEY)?.activity, "running")
      assert.deepStrictEqual(map.get(KEY)?.sessions, ["s1"])
      assert.deepStrictEqual(map.get(KEY)?.runs, ["r1"])
      assert.isNull(map.get(KEY)?.waitingFor)
    })

    it("counts for nothing once idle, or when its run is unknown", () => {
      const map = activityOf(
        [ended],
        [
          session("s1", "r1", "idle"),
          session("s2", "gone", "running"),
          session("s3", null, "waiting", { waitingFor: { _tag: "question" } }),
        ],
      )
      assert.strictEqual(map.size, 0)
    })

    it("wins with its wait over a run that works, the most recent wait first", () => {
      const map = activityOf(
        [ended, run("r2", "running", { target: [mr("1")] }, { createdAt: 2 })],
        [
          session("s1", "r1", "waiting", { waitingFor: { _tag: "plan" }, createdAt: 3 }),
          session("s2", "r1", "waiting", { waitingFor: { _tag: "question" }, createdAt: 4 }),
          session("s3", "r2", "running", { createdAt: 5 }),
        ],
      )
      const activity = map.get(KEY)
      assert.strictEqual(activity?.activity, "waiting")
      assert.deepStrictEqual(activity?.sessions, ["s2", "s1"])
      assert.strictEqual(activity?.waitingFor, "question")
    })
  })

  describe("a run held in the queue", () => {
    const approval: HoldReason = { _tag: "Approval", note: null }
    const slot: HoldReason = { _tag: "Slot", working: 2, atOnce: 2, alone: false }

    it("waits for me when held for my go-ahead", () => {
      const queued = run("r1", "queued", { target: [mr("1")] })
      const told = activityOf([queued], [], new Map([["r1", [slot, approval]]]))
      assert.strictEqual(told.get(KEY)?.activity, "waiting")
      assert.deepStrictEqual(told.get(KEY)?.reason, approval)
      // Without the gate's reasons, its hold says it.
      const own = run("r1", "queued", { target: [mr("1")] }, { hold: hold(true) })
      assert.strictEqual(activityOf([own], []).get(KEY)?.activity, "waiting")
    })

    it("is held, with its reason, for any other reason", () => {
      const queued = run("r1", "queued", { target: [mr("1")] }, { hold: hold(false) })
      const map = activityOf([queued], [], new Map([["r1", [slot]]]))
      assert.strictEqual(map.get(KEY)?.activity, "held")
      assert.deepStrictEqual(map.get(KEY)?.reason, slot)
      // Not held by the gate: about to start, it counts as running.
      assert.strictEqual(activityOf([queued], [], new Map()).get(KEY)?.activity, "running")
    })

    it("lets a run that works or a session that waits win over a held one", () => {
      const queued = run("r1", "queued", { target: [mr("1")] })
      const held = new Map([["r1", [slot]]])
      const working = run("r2", "running", { target: [mr("1")] })
      assert.strictEqual(activityOf([queued, working], [], held).get(KEY)?.activity, "running")
      const asks = session("s1", "r3", "waiting", { waitingFor: { _tag: "question" } })
      const map = activityOf([queued, run("r3", "succeeded", { target: [mr("1")] })], [asks], held)
      assert.strictEqual(map.get(KEY)?.activity, "waiting")
      assert.isNull(map.get(KEY)?.reason)
    })
  })
})
