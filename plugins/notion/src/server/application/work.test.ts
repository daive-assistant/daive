import type { RunSummary, SessionSummary } from "@daive/sdk/contracts"
import { assert, describe, it } from "@effect/vitest"
import { PAGE_KIND } from "../../shared/index.ts"
import { missingRunsOf, workIndexOf } from "./work.ts"

const PAGE_ID = "00000000-0000-4000-8000-000000000031"

/** What these rules read of a run; the rest of a summary does not matter here. */
const aRun = (id: string, change: Partial<RunSummary> = {}): RunSummary =>
  ({
    id,
    targets: { page: [{ kind: PAGE_KIND, id: PAGE_ID, label: "TASK-31" }] },
    status: "succeeded",
    waitingForMe: false,
    hold: null,
    createdAt: 1,
    startedAt: 1,
    ...change,
  }) as unknown as RunSummary

const aSession = (id: string, change: Partial<SessionSummary> = {}): SessionSummary =>
  ({
    id,
    title: "Implement",
    status: "running",
    waitingFor: null,
    run: "run-1",
    createdAt: 2,
    ...change,
  }) as unknown as SessionSummary

const working = (session: Partial<SessionSummary>): boolean =>
  workIndexOf([aRun("run-1")], [aSession("s1", session)]).working.has(PAGE_ID)

describe("the work on a page", () => {
  it("is what keeps it shown: a session of a run on it works, waits for me or sleeps", () => {
    assert.isTrue(working({ status: "running" }))
    assert.isTrue(working({ status: "waiting" }))
    assert.isTrue(
      working({
        status: "idle",
        sleep: { state: "asleep" } as unknown as NonNullable<SessionSummary["sleep"]>,
      }),
    )
  })

  it("is over between two turns, once it failed, or for a session of no run on it", () => {
    assert.isFalse(working({ status: "idle" }))
    assert.isFalse(working({ status: "failed" }))
    assert.isFalse(working({ status: "running", run: null }))
  })

  it("starts with the run, before its session opens", () => {
    assert.isTrue(workIndexOf([aRun("run-1", { status: "queued" })], []).working.has(PAGE_ID))
  })

  it("lists the sessions latest first, those between two turns still under way", () => {
    const index = workIndexOf(
      [aRun("run-1")],
      [
        aSession("s1"),
        aSession("s2", { status: "idle", createdAt: 3 }),
        aSession("s3", { status: "interrupted", createdAt: 4 }),
      ],
    )
    assert.deepStrictEqual(
      index.sessions.get(PAGE_ID)?.map((one) => one.id),
      ["s3", "s2", "s1"],
    )
    assert.deepStrictEqual([...index.underWay], ["s1", "s2"])
  })

  it("asks for the run of a session under way that left the core's last ones", () => {
    const sessions = [
      aSession("s1"),
      aSession("s2", { run: "run-old" }),
      aSession("s3", { run: "run-gone", status: "failed" }),
      aSession("s4", { run: null }),
    ]
    assert.deepStrictEqual(missingRunsOf([aRun("run-1")], sessions), ["run-old"])
  })
})
