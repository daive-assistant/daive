import { literal, ME_GRANT, type RunSummary, Session, type Text } from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import { workOf } from "./work.ts"

const show = (text: Text): string => ("literal" in text ? text.literal : text.key)

const session = (id: string, more: Partial<Session> = {}) =>
  new Session({
    id,
    title: `Session ${id}`,
    cwd: "/work/api",
    status: "running",
    model: null,
    effort: null,
    permissionMode: "default",
    origin: null,
    run: null,
    workspace: "api",
    worktree: null,
    result: null,
    readOutside: false,
    grant: ME_GRANT,
    createdAt: 0,
    updatedAt: 10,
    started: true,
    live: true,
    pending: [],
    queued: [],
    costUsd: 0,
    lastWords: null,
    lastTool: null,
    context: null,
    receipt: null,
    ...more,
  })

const run = (id: string, more: Partial<RunSummary> = {}): RunSummary =>
  ({
    id,
    label: literal("fix-ci"),
    targets: { mr: [{ kind: "gitlab.merge_request", id: "1", label: "team/api!42" }] },
    parent: null,
    status: "running",
    waitingForMe: false,
    startedAt: 5,
    createdAt: 1,
    sessions: [],
    ...more,
  }) as unknown as RunSummary

describe("workOf", () => {
  it("gives a root run and a session each one line, the oldest first", () => {
    const work = workOf(
      [session("s", { updatedAt: 30, lastTool: { tool: "Bash", target: "pnpm test" } })],
      [run("r")],
      show,
    )
    expect(work.total).toBe(2)
    expect(work.lines.map((line) => line.id)).toEqual(["run:r", "session:s"])
    expect(work.lines[0]?.title).toBe("fix-ci on team/api!42")
    expect(work.lines[1]).toMatchObject({ detail: "Bash · pnpm test", writing: true })
  })

  it("counts a run's step and its session under the run", () => {
    const work = workOf(
      [session("s", { run: "step" })],
      [run("r"), run("step", { parent: "r" })],
      show,
    )
    expect(work.lines.map((line) => line.id)).toEqual(["run:r"])
  })

  it("leaves out what waits in Up next, what asks me, and what does not work", () => {
    const work = workOf(
      [session("idle", { status: "idle" }), session("asks", { status: "waiting" })],
      [run("queued", { status: "queued" }), run("asks", { status: "waiting", waitingForMe: true })],
      show,
    )
    expect(work.total).toBe(0)
  })

  it("does not tell a turn paused for Claude's usage limit as working", () => {
    const pause = { window: "session", model: null, since: 20, until: 90, refusals: 1 } as const
    const work = workOf([session("paused", { pause, live: false }), session("works")], [], show)
    expect(work.lines.map((line) => line.id)).toEqual(["session:works"])
  })

  it("cuts the lines shown and counts them all", () => {
    const work = workOf(
      [],
      Array.from({ length: 9 }, (_, at) => run(`r${at}`, { startedAt: at })),
      show,
      6,
    )
    expect([work.lines.length, work.total]).toEqual([6, 9])
  })
})
