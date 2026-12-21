import type { RunSummary, SessionSummary } from "@daive/sdk/contracts"
import { describe, expect, it } from "@effect/vitest"
import { agentSessionsOf, missingRunsOf, workIndexOf, workOf } from "./work.ts"

/** What these rules read of a run; the rest of a summary does not matter here. */
const aRun = (id: string, change: Partial<RunSummary> = {}): RunSummary =>
  ({
    id,
    targets: { issue: [{ kind: "linear.issue", id: "issue-eng-31", label: "ENG-31" }] },
    placement: {
      workspace: "app",
      checkout: { _tag: "Isolated", name: "eng-31", branch: "ada/eng-31-export", base: null },
    },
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
    title: "Export as CSV",
    status: "running",
    waitingFor: null,
    workspace: "app",
    worktree: null,
    cwd: "/tmp/app",
    run: "run-1",
    origin: null,
    createdAt: 2,
    ...change,
  }) as unknown as SessionSummary

const ENG_31 = { id: "issue-eng-31", key: "ENG-31", branchName: "ada/eng-31-export" }

describe("the work on an issue", () => {
  it("a session a run on it opened, asking a question: waiting, its session and branch", () => {
    const index = workIndexOf(
      [aRun("run-1")],
      [aSession("s1", { status: "waiting", waitingFor: { _tag: "question" } as never })],
    )
    const work = workOf(ENG_31, index, [])
    expect(work.activity?.activity).toBe("waiting")
    expect(work.activity?.waitingFor).toBe("question")
    expect(work.sessions).toEqual([{ id: "s1", title: "Export as CSV", status: "waiting" }])
    expect(work.branch).toBe("ada/eng-31-export")
    expect(agentSessionsOf("issue-eng-31", index)).toEqual(["s1"])
  })

  it("a run still queued, nothing of mine asked: held, its reason unknown", () => {
    const index = workIndexOf([aRun("run-1", { status: "queued" })], [])
    expect(workOf(ENG_31, index, []).activity).toMatchObject({ activity: "held", reason: null })
  })

  it("a session I opened by hand in a worktree of its branch: started, not worked on", () => {
    const index = workIndexOf(
      [],
      [
        aSession("s2", {
          run: null,
          worktree: { path: "/tmp/w", branch: "eng-31-export", owned: true },
        }),
      ],
    )
    const work = workOf({ ...ENG_31, branchName: "" }, index, [])
    expect(work.activity).toBeNull()
    expect(work.branch).toBe("eng-31-export")
    expect(agentSessionsOf("issue-eng-31", index)).toEqual([])
  })

  it("a stopped session is no agent at work", () => {
    const index = workIndexOf([aRun("run-1")], [aSession("s1", { status: "interrupted" })])
    expect(agentSessionsOf("issue-eng-31", index)).toEqual([])
  })

  it("names the runs of live sessions that left the last runs, once each", () => {
    expect(
      missingRunsOf(
        [aRun("run-1")],
        [
          aSession("a", { run: "run-1" }),
          aSession("b", { run: "run-0" }),
          aSession("c", { run: "run-0" }),
          aSession("d", { run: "run-9", status: "failed" }),
        ],
      ),
    ).toEqual(["run-0"])
  })
})
