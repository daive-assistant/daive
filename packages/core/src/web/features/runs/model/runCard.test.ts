import { literal, type RunSummary } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  CARD_SHOWN_AT_MOST,
  cardCountsOf,
  cardRunsOf,
  cardShownOf,
  nextMessageRunsOf,
  runsKeepingGoingOf,
  tellOf,
} from "./runCard.ts"

const run = (id: string, more: Partial<RunSummary> = {}): RunSummary => ({
  id,
  subject: { kind: "script", name: "ready-for-review" },
  digest: "d",
  label: literal("Ready for review"),
  targets: { target: [{ kind: "gitlab.merge_request", id: "team/api!43", label: "api!43" }] },
  placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/tmp/api" },
  launchedBy: { _tag: "Session", session: "s1", toolUse: "card-1", by: "claude" },
  parent: null,
  paused: false,
  abandoning: false,
  receipt: null,
  sessions: [],
  status: "running",
  waits: [],
  waitingForMe: false,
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
  tell: "wake",
  checked: null,
  now: null,
  createdAt: 1,
  startedAt: 1,
  endedAt: null,
  updatedAt: 1,
  ...more,
})

describe("cardRunsOf", () => {
  it("keeps the runs of the card, in the order they were made", () => {
    const runs = [
      run("b", { createdAt: 2 }),
      run("a", { createdAt: 1 }),
      run("other-card", {
        launchedBy: { _tag: "Session", session: "s1", toolUse: "card-2", by: "claude" },
      }),
      run("other-session", {
        launchedBy: { _tag: "Session", session: "s2", toolUse: "card-1", by: "claude" },
      }),
      run("mine", { launchedBy: { _tag: "Session", session: "s1", toolUse: null, by: "me" } }),
      run("dialog", { launchedBy: { _tag: "Me" } }),
    ]
    expect(cardRunsOf(runs, "s1", "card-1").map((one) => one.id)).toEqual(["a", "b"])
  })
})

describe("cardCountsOf", () => {
  it("counts each state once, what needs me first", () => {
    const runs = [
      run("a", { status: "succeeded" }),
      run("b", { status: "succeeded" }),
      run("c", { status: "running" }),
      run("d", { status: "waiting", waitingForMe: true }),
    ]
    expect(cardCountsOf(runs)).toEqual([
      { state: "needsMe", count: 1 },
      { state: "working", count: 1 },
      { state: "done", count: 2 },
    ])
  })
})

describe("cardShownOf", () => {
  it("shows every run up to the limit", () => {
    const runs = Array.from({ length: CARD_SHOWN_AT_MOST }, (_, n) =>
      run(`r${n}`, { status: "succeeded" }),
    )
    expect(cardShownOf(runs)).toEqual({ shown: runs, folded: 0 })
  })

  it("folds what is done past the limit, never what failed or needs me", () => {
    const done = Array.from({ length: 7 }, (_, n) => run(`d${n}`, { status: "succeeded" }))
    const failed = run("f", { status: "failed" })
    const asks = run("w", { status: "waiting", waitingForMe: true })
    const working = run("r", { status: "running" })
    const { shown, folded } = cardShownOf([...done, failed, asks, working])
    expect(folded).toBe(7)
    expect(shown.map((one) => one.id)).toEqual(["f", "w", "r"])
  })
})

describe("tellOf", () => {
  it("says what Claude read and what it will read", () => {
    expect(tellOf({ tell: "told", status: "succeeded" })).toBe("told")
    expect(tellOf({ tell: "wake", status: "succeeded" })).toBe("owed")
    expect(tellOf({ tell: "next", status: "failed" })).toBe("owed")
    expect(tellOf({ tell: "wake", status: "running" })).toBeNull()
    // Interrupted is not an end: nothing is owed until it is resumed and ends.
    expect(tellOf({ tell: "wake", status: "interrupted" })).toBeNull()
    expect(tellOf({ tell: null, status: "succeeded" })).toBeNull()
  })
})

describe("nextMessageRunsOf", () => {
  const ended = (id: string, tell: RunSummary["tell"], endedAt: number) =>
    run(id, { status: "succeeded", tell, endedAt })

  it("keeps the ends owed with my next message, the oldest first", () => {
    const runs = [ended("b", "next", 5), ended("a", "next", 2), ended("c", "told", 1), run("d")]
    expect(nextMessageRunsOf(runs, false).map((one) => one.id)).toEqual(["a", "b"])
  })

  it("keeps an end that would wake Claude only while the session holds its letters", () => {
    const runs = [ended("a", "wake", 1)]
    expect(nextMessageRunsOf(runs, false)).toEqual([])
    expect(nextMessageRunsOf(runs, true).map((one) => one.id)).toEqual(["a"])
  })
})

describe("runsKeepingGoingOf", () => {
  it("keeps the runs under way, never the ended or the interrupted", () => {
    const runs = [
      run("queued", { status: "queued" }),
      run("running"),
      run("waiting", { status: "waiting" }),
      run("done", { status: "succeeded" }),
      run("failed", { status: "failed" }),
      run("stopped", { status: "cancelled" }),
      run("broken", { status: "interrupted" }),
    ]
    expect(runsKeepingGoingOf(runs).map((one) => one.id)).toEqual(["queued", "running", "waiting"])
  })
})
