import {
  type FieldType,
  literal,
  ME_GRANT,
  Refused,
  type Run,
  type RunSummary,
  t,
} from "@daive/sdk/contracts"
import { describe, expect, it } from "vitest"
import {
  actionFilterOf,
  actionLabelOf,
  againOf,
  asksMe,
  badgeOf,
  declaredInputOf,
  durationOf,
  filterOf,
  isUnknownRun,
  kindCounts,
  logPartsOf,
  movesOf,
  printedOf,
  progressOf,
  queryOf,
  ranHereRows,
  recentRunsOf,
  runOfHref,
  runRoute,
  runsShown,
  stageOf,
  stageToneOf,
  tabCounts,
  targetSideIdOf,
  valueText,
} from "./runsModel.ts"

const summary = (id: string, more: Partial<RunSummary> = {}): RunSummary => ({
  id,
  subject: { kind: "agent", name: "fix-ci" },
  digest: "d",
  label: literal("Fix CI"),
  targets: { target: [{ kind: "gitlab.merge_request", id: "team/api!42", label: "api!42" }] },
  placement: { workspace: "api", checkout: { _tag: "Main" }, path: "/tmp/api" },
  launchedBy: { _tag: "Me" },
  parent: null,
  paused: false,
  abandoning: false,
  receipt: null,
  sessions: [],
  status: "succeeded",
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
  tell: null,
  checked: null,
  now: null,
  createdAt: 1,
  startedAt: 1,
  endedAt: 2,
  updatedAt: 2,
  ...more,
})

const session = (id: string, more: Partial<RunSummary> = {}) =>
  summary(id, { subject: { kind: "session", name: "new" }, ...more })

const labelOf = (run: RunSummary) => ("literal" in run.label ? run.label.literal : "")

describe("the runs list", () => {
  it("lists the last top runs of one kind, newest first", () => {
    const runs = [1, 3, 2].map((createdAt) => summary(String(createdAt), { createdAt }))
    const other = session("s", { createdAt: 9 })
    const step = summary("step", { createdAt: 10, parent: "1" })
    expect(recentRunsOf([...runs, other, step], "agent", 2).map((one) => one.id)).toEqual([
      "3",
      "2",
    ])
    expect(recentRunsOf([...runs, other], "session", 5).map((one) => one.id)).toEqual(["s"])
  })

  it("reads and writes the filters of the URL", () => {
    expect(filterOf(new URLSearchParams(""))).toEqual({ tab: "all", kind: null })
    expect(filterOf(new URLSearchParams("status=failed&kind=agent&q=fix"))).toEqual({
      tab: "failed",
      kind: "agent",
      q: "fix",
    })
    expect(filterOf(new URLSearchParams("status=nope"))).toEqual({ tab: "all", kind: null })
    expect(queryOf({ tab: "all", kind: null })).toBe("")
    expect(queryOf({ tab: "running", kind: "agent", q: "deploy" })).toBe(
      "?status=running&kind=agent&q=deploy",
    )
    expect(queryOf({ tab: "all", kind: null, q: "  " })).toBe("")
  })

  it("hides plain sessions and steps by default, and puts what waits for me first", () => {
    const runs = [
      summary("a", { createdAt: 3 }),
      summary("b", { createdAt: 1, status: "failed", waitingForMe: true }),
      session("c", { createdAt: 5 }),
      summary("d", { createdAt: 9, parent: "a" }),
    ]
    expect(runsShown(runs, { tab: "all", kind: null }).map((run) => run.id)).toEqual(["b", "a"])
    expect(runsShown(runs, { tab: "all", kind: "session" }).map((run) => run.id)).toEqual(["c"])
    expect(runsShown(runs, { tab: "failed", kind: null }).map((run) => run.id)).toEqual(["b"])
    expect(tabCounts(runs, { kind: null })).toEqual({
      all: 2,
      waiting: 1,
      running: 0,
      ended: 1,
      failed: 1,
      interrupted: 0,
    })
  })

  it("counts a run that waits on the world as running, not as waiting for me", () => {
    const runs = [
      summary("a", { status: "waiting", waitingForMe: false }),
      summary("b", { status: "waiting", waitingForMe: true }),
    ]
    const counts = tabCounts(runs, { kind: null })
    expect([counts.running, counts.waiting]).toEqual([1, 1])
  })

  it("counts the kinds in the catalog's order, and finds runs by their words", () => {
    const runs = [
      summary("a", { createdAt: 3 }),
      summary("b", {
        subject: { kind: "review", name: "deep" },
        label: literal("Deep review"),
        createdAt: 2,
        placement: {
          workspace: "web",
          checkout: { _tag: "Existing", branch: "fix/login", path: "/tmp/web-login" },
          path: "/tmp/web",
        },
      }),
      session("c"),
      summary("d", { parent: "a" }),
    ]
    expect(kindCounts(runs, ["session", "agent"])).toEqual([
      { kind: "session", count: 1 },
      { kind: "agent", count: 1 },
      { kind: "review", count: 1 },
    ])
    expect(
      runsShown(runs, { tab: "all", kind: null, q: "deep" }, labelOf).map((run) => run.id),
    ).toEqual(["b"])
    // Both run on api!42: a target's label is searched too, case aside.
    expect(
      runsShown(runs, { tab: "all", kind: null, q: "API!42" }, labelOf).map((run) => run.id),
    ).toEqual(["a", "b"])
    // The branch and the workspace are words of the run.
    expect(tabCounts(runs, { kind: null, q: "web login" }, labelOf).all).toBe(1)
    // Accents aside.
    expect(
      runsShown(runs, { tab: "all", kind: null, q: "DÉEP" }, labelOf).map((run) => run.id),
    ).toEqual(["b"])
  })

  it("keeps the runs of one action, plain sessions included when asked by action", () => {
    const fixCi = { kind: "agent", name: "fix-ci" }
    const runs = [
      summary("a", { subject: fixCi, createdAt: 3 }),
      summary("b", {
        subject: { ...fixCi, name: "review" },
        label: literal("Review"),
        createdAt: 2,
      }),
      session("d"),
    ]
    const filter = filterOf(new URLSearchParams("action=agent:fix-ci&status=ended"))
    expect(filter.action).toEqual(fixCi)
    expect(queryOf(filter)).toBe("?status=ended&action=agent:fix-ci")
    expect(runsShown(runs, { ...filter, tab: "all" }).map((run) => run.id)).toEqual(["a"])
    expect(actionLabelOf(runs, { kind: "agent", name: "review" })).toEqual(literal("Review"))
    expect(actionFilterOf("agent")).toBeNull()
    expect(actionFilterOf("agent:fix-ci:x")).toBeNull()
    expect(
      runsShown(runs, {
        tab: "all",
        kind: null,
        action: { kind: "session", name: "new" },
      }).map((run) => run.id),
    ).toEqual(["d"])
  })

  it("badges the top runs under way, in the waiting tone while one waits for me", () => {
    expect(badgeOf([summary("a")])).toBeNull()
    expect(
      badgeOf([
        summary("a", { status: "running" }),
        summary("s", { parent: "a", status: "running" }),
      ]),
    ).toEqual({
      count: 1,
      waiting: false,
    })
    expect(
      badgeOf([
        summary("a", { status: "running" }),
        summary("b", { status: "failed", waitingForMe: true }),
      ]),
    ).toEqual({ count: 2, waiting: true })
  })
})

describe("a run", () => {
  it("names its inputs as its action declares them, and falls back to the name", () => {
    const subject = { kind: "agent", name: "fix-ci" }
    const draft = { kind: "agent", name: "draft" }
    const catalog = {
      launchables: [
        {
          subject,
          inputs: [{ name: "failed_jobs", label: literal("Failed jobs"), type: "text" as const }],
        },
      ],
      unlisted: [
        {
          subject: draft,
          inputs: [{ name: "branch", label: literal("Branch"), type: "branch" as const }],
        },
      ],
    }
    expect(declaredInputOf(catalog, subject, "failed_jobs")?.label).toEqual(literal("Failed jobs"))
    expect(declaredInputOf(catalog, subject, "branch")).toBeNull()
    expect(declaredInputOf(catalog, draft, "branch")?.label).toEqual(literal("Branch"))
    expect(declaredInputOf(null, subject, "failed_jobs")).toBeNull()
  })

  it("offers what each status allows", () => {
    expect(movesOf(summary("a", { status: "running" }))).toEqual({
      stop: true,
      pause: false,
      abandon: false,
      resume: false,
      again: false,
      dismiss: false,
      checkAgain: false,
    })
    expect(movesOf(summary("a", { status: "interrupted", waitingForMe: true }))).toEqual({
      stop: true,
      pause: false,
      abandon: false,
      resume: true,
      again: true,
      dismiss: true,
      checkAgain: false,
    })
    expect(movesOf(summary("a"))).toEqual({
      stop: false,
      pause: false,
      abandon: false,
      resume: false,
      again: true,
      dismiss: false,
      checkAgain: false,
    })
  })

  it("checks again a run its checks failed, and no other failed run", () => {
    const checked = (state: "failed" | "skipped") => ({
      state,
      why: null,
      current: null,
      repairAsked: false,
    })
    expect(movesOf(summary("a", { status: "failed", checked: checked("failed") })).checkAgain).toBe(
      true,
    )
    expect(movesOf(summary("a", { status: "failed", checked: null })).checkAgain).toBe(false)
    expect(
      movesOf(summary("a", { status: "succeeded", checked: checked("skipped") })).checkAgain,
    ).toBe(false)
  })

  it("pauses a run whose kind resumes, abandons through its kind's path", () => {
    const both = { resumes: true, cancels: true }
    const moves = (more: Partial<RunSummary>) => {
      const found = movesOf(summary("a", more), both)
      return [found.pause, found.abandon, found.stop]
    }
    expect(moves({ status: "running" })).toEqual([true, true, false])
    expect(moves({ status: "failed" })).toEqual([false, true, false])
    expect(moves({ status: "queued" })).toEqual([false, false, true])
    expect(moves({ status: "waiting", abandoning: true })).toEqual([false, false, true])
    // A kind without an abandon path: Stop does it; a failed run, which Stop refuses, abandons.
    const plain = movesOf(summary("a", { status: "failed" }))
    expect([plain.abandon, plain.stop]).toEqual([true, false])
    expect(movesOf(summary("a", { status: "running" })).abandon).toBe(false)
  })

  it("runs again with what was confirmed", () => {
    const request = {
      subject: { kind: "agent", name: "fix-ci" },
      targets: { target: [{ kind: "gitlab.merge_request", id: "team/api!42" }] },
      inputs: { note: "x" },
      workspace: null,
      seen: "s",
    }
    const run: Run = {
      ...summary("a"),
      grant: ME_GRANT,
      request,
      inputs: [],
      outputs: {},
      fromParent: null,
      page: null,
      checks: null,
      outputForm: null,
      declared: null,
      base: null,
      changed: null,
    }
    expect(againOf(run)).toEqual({
      targets: [{ kind: "gitlab.merge_request", id: "team/api!42" }],
      subject: request.subject,
      prefill: request,
    })
  })

  it("runs a dry run again for real: its prefill is not a dry run", () => {
    const request = {
      subject: { kind: "agent", name: "review" },
      targets: { target: [{ kind: "gitlab.merge_request", id: "1" }] },
      inputs: {},
      workspace: null,
      seen: "s",
      shadow: true as const,
    }
    const again = againOf({ request })
    expect(again.prefill).not.toHaveProperty("shadow")
    expect(again.prefill.subject).toEqual(request.subject)
  })

  it("asks me something when it waits for me, or when a step's own wait does", () => {
    const confirm = {
      _tag: "Confirm" as const,
      id: "w",
      since: 1,
      preview: { operation: "x.y", label: literal("Post"), target: null, text: null, facts: [] },
      allow: null,
      deny: null,
    }
    const world = {
      _tag: "Kind" as const,
      id: "k",
      since: 1,
      reason: literal("A delay"),
      forMe: false,
      until: 5,
    }
    expect(asksMe(summary("a", { waitingForMe: true }))).toBe(true)
    expect(asksMe(summary("a", { status: "waiting", waits: [world] }))).toBe(false)
    expect(asksMe(summary("a", { parent: "p", status: "waiting", waits: [confirm] }))).toBe(true)
    expect(asksMe(summary("a", { parent: "p", status: "waiting", waits: [world] }))).toBe(false)
  })

  it("counts its time until it ends, and stops counting when it is cut", () => {
    expect(durationOf(summary("a", { startedAt: null }), 100)).toBeNull()
    expect(durationOf(summary("a", { status: "running", endedAt: null }), 100)).toBe(99)
    expect(
      durationOf(summary("a", { status: "interrupted", endedAt: null, updatedAt: 10 }), 100),
    ).toBe(9)
  })

  it("shows values as words", () => {
    expect(valueText("fix")).toBe("fix")
    expect(valueText("")).toBe("—")
    expect(valueText(null)).toBe("—")
    expect(valueText([1, "b"])).toBe("1, b")
    expect(valueText([])).toBe("—")
    expect(valueText({ kind: "k", id: "1", label: "api!1" })).toBe("api!1")
    expect(valueText({ name: "a.txt", mediaType: "text/plain", base64: "" })).toBe("a.txt")
    expect(valueText({ a: 1 })).toBe('{"a":1}')
    const made = { kind: "bug", id: "7", label: "Crash" }
    const type: FieldType = { record: { kind: "string", id: "string", label: "string" } }
    expect(valueText(made, type)).toBe(JSON.stringify(made))
    expect(valueText([made], { list: type })).toBe(JSON.stringify(made))
  })

  it("knows a run the server does not keep", () => {
    expect(isUnknownRun(new Refused({ message: t("core.run.unknown", { id: "x" }) }))).toBe(true)
    expect(isUnknownRun(new Refused({ message: literal("no") }))).toBe(false)
    expect(isUnknownRun(undefined)).toBe(false)
  })

  it("leads to its page, and is found from where a notice leads", () => {
    expect(runRoute("r 1")).toBe("/runs/r%201")
    expect(runOfHref("/runs/r%201")).toBe("r%201")
    expect(runOfHref("/sessions/s")).toBeNull()
    expect(runOfHref("/runs/a/b")).toBeNull()
    expect(runOfHref(null)).toBeNull()
  })
})

describe("trees of runs", () => {
  it("nests what ran on a target under its run, newest first", () => {
    const rows = ranHereRows([
      summary("a", { createdAt: 1 }),
      summary("b", { createdAt: 5 }),
      summary("a1", { createdAt: 2, parent: "a" }),
      summary("x1", { createdAt: 3, parent: "x" }),
    ])
    expect(rows.map(({ run, depth }) => `${run.id}:${depth}`)).toEqual([
      "b:0",
      "x1:0",
      "a:0",
      "a1:1",
    ])
  })
})

describe("how far a run went", () => {
  it("counts what it started directly: ended, waiting, and in all; nothing for none", () => {
    expect(
      progressOf([
        { state: "done" },
        { state: "failed" },
        { state: "working" },
        { state: "needsMe" },
        { state: "waiting" },
        undefined,
      ]),
    ).toEqual({ done: 2, total: 5, waiting: 2 })
    expect(progressOf([])).toBeNull()
    expect(progressOf([undefined])).toBeNull()
  })
})

describe("a run's log", () => {
  it("shows a line naming one of the run's sessions as that session", () => {
    expect(logPartsOf("start\nsession s-1\nread the jobs\n", ["s-1"])).toEqual([
      { _tag: "Text", text: "start\n" },
      { _tag: "Session", session: "s-1" },
      { _tag: "Text", text: "read the jobs\n" },
    ])
    expect(printedOf("start\nsession s-1\nend", ["s-1"])).toBe("start\nend")
  })

  it("leaves any other line as written", () => {
    expect(logPartsOf("session other\nend", ["s-1"])).toEqual([
      { _tag: "Text", text: "session other\nend" },
    ])
    expect(logPartsOf("", ["s-1"])).toEqual([])
  })
})

describe("what other pages mount", () => {
  it("names a session's side of a target as the session page keeps it", () => {
    expect(targetSideIdOf({ kind: "gitlab.merge_request", id: "team/api!42" })).toBe(
      "target:gitlab.merge_request:team/api!42",
    )
  })

  it("finds a target's first stage and its tone", () => {
    const stages = [
      { id: "review", tone: "warn" as const },
      { id: "merged", tone: "ok" as const },
    ]
    expect(stageOf(["merged", "review"], stages)).toEqual({ id: "merged", tone: "ok" })
    expect(stageOf([], stages)).toBeNull()
    expect(stageOf(["gone"], stages)).toBeNull()
    expect(stageOf(["review"], undefined)).toBeNull()
    expect(stageToneOf("ok")).toBe("success")
    expect(stageToneOf("warn")).toBe("waiting")
    expect(stageToneOf("danger")).toBe("danger")
  })
})
