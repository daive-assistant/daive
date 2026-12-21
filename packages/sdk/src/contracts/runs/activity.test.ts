import { assert, describe, it } from "@effect/vitest"
import { literal } from "../values/Text.ts"
import { activityOf } from "./activity.ts"
import type { RunStatus, RunSummary } from "./Run.ts"

const mr = (id: string) => ({ kind: "gitlab.merge_request", id, label: `team/api!${id}` })

const run = (
  id: string,
  status: RunStatus,
  targets: RunSummary["targets"],
  options: { readonly waitingForMe?: boolean; readonly createdAt?: number } = {},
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
  hold: null,
  claims: { folder: null, target: null, claude: false },
  group: null,
  tell: null,
  checked: null,
  createdAt: options.createdAt ?? 0,
  startedAt: null,
  endedAt: null,
  updatedAt: 0,
})

describe("activityOf", () => {
  it("marks the targets of busy runs as running", () => {
    const map = activityOf([
      run("r1", "running", { target: [mr("1")] }, { createdAt: 5 }),
      run("r2", "queued", { target: [mr("1"), mr("2")] }, { createdAt: 9 }),
    ])
    assert.deepStrictEqual(map.get("gitlab.merge_request:1"), {
      target: { kind: "gitlab.merge_request", id: "1" },
      activity: "running",
      runs: ["r2", "r1"],
      since: 5,
    })
    assert.strictEqual(map.get("gitlab.merge_request:2")?.activity, "running")
  })

  it("lets waiting win over running", () => {
    const map = activityOf([
      run("r1", "running", { target: [mr("1")] }, { createdAt: 1 }),
      run("r2", "failed", { target: [mr("1")] }, { waitingForMe: true, createdAt: 2 }),
      run("r3", "running", { target: [mr("1")] }, { createdAt: 3 }),
    ])
    assert.strictEqual(map.get("gitlab.merge_request:1")?.activity, "waiting")
    assert.deepStrictEqual(map.get("gitlab.merge_request:1")?.runs, ["r2"])
  })

  it("counts a run that waits on nothing of mine as running", () => {
    const map = activityOf([
      run("r1", "waiting", { target: [mr("1")] }, { waitingForMe: false }),
      run("r2", "waiting", { target: [mr("2")] }, { waitingForMe: true }),
    ])
    assert.strictEqual(map.get("gitlab.merge_request:1")?.activity, "running")
    assert.strictEqual(map.get("gitlab.merge_request:2")?.activity, "waiting")
  })

  it("leaves out targets of runs that ended", () => {
    const map = activityOf([
      run("r1", "succeeded", { target: [mr("1")] }),
      run("r2", "failed", { target: [mr("2")] }),
    ])
    assert.strictEqual(map.size, 0)
  })

  it("counts every role, a target once per run", () => {
    const map = activityOf([run("r1", "preparing", { a: [mr("1")], b: [mr("1"), mr("3")] })])
    assert.deepStrictEqual(map.get("gitlab.merge_request:1")?.runs, ["r1"])
    assert.isTrue(map.has("gitlab.merge_request:3"))
  })
})
